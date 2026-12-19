// What compiling needs from outside the page. The app passes the Tauri
// version (src-tauri/src/compile.rs); the checks in scripts/, which run in a
// plain browser, pass one that asks the Vite server to run the same latexmk
// or Tectonic (scripts/dev-compile.ts).

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { listenHere } from '../file/windows.ts';
import type { FileText } from '../latex/inputs.ts';

// Which TeX compiles (v0.4 step 2): the installed one (latexmk and
// pdfLaTeX) or the Tectonic inside the app (XeLaTeX).
export type TexEngine = 'pdflatex' | 'tectonic';

// Settings' "TeX": the installed TeX when there is one, else QuTeX's own
// ('auto'); always the installed one; always QuTeX's own.
export type TexChoice = 'auto' | 'installed' | 'tectonic';

export interface TexInfo {
  found: boolean; // there is a TeX to compile with
  distribution: string | null; // the one that compiles: "TeX Live 2026", "Tectonic 0.17.0"
  engine?: TexEngine | null;
  ready?: boolean; // Tectonic has its TeX files; always true for the installed TeX
  installed?: string | null; // the installed TeX, whichever compiles: "TeX Live 2026"
  choice?: TexChoice;
  own?: boolean; // this copy of QuTeX has its own TeX (the smaller download doesn't)
}

export const NO_TEX_INFO: TexInfo = { found: false, distribution: null, engine: null, ready: false, installed: null, choice: 'auto', own: true };

export interface CompileRequest {
  key: string; // names the build folder: the file's path, or "sample"
  name: string; // the file's name, "paper.tex"
  folder: string | null; // the document's folder, where TeX looks for the files it reads
  text: string;
  files?: FileText[]; // the .tex files it brings in, as the window has them
}

export interface Compiled {
  exit: number | null; // 0: no errors; 12: TeX reported errors; null: stopped
  timed_out: boolean;
  log: string;
  output: string; // the end of what latexmk printed
  pdf: string | null; // the PDF to show, when made without errors
  source: string; // the build copy's path, as TeX names the main file
  seconds: number;
  bbl: string | null; // what BibTeX wrote, for a document with a .bib
  engine?: TexEngine; // how to read the log (pdflatex when absent)
  diagnostics?: string; // Tectonic's error: and warning: lines
  not_fetched?: string[] | null; // Tectonic couldn't fetch these TeX files ([]: none at all)
  fetched?: number; // how many TeX files Tectonic fetched
}

export interface Builder {
  info(): Promise<TexInfo>;
  compile(request: CompileRequest): Promise<Compiled>;
  readPdf(path: string): Promise<Uint8Array>;
  readSynctex(pdf: string): Promise<Uint8Array>; // the shown PDF's SyncTeX record, gzipped (v0.5 step 3)
  // A circuit's picture: `text` is the circuit on a page of its own. Throws
  // with TeX's reason when it can't be drawn.
  circuitPdf(text: string): Promise<Uint8Array>;
  placePdf(pdf: string, tex: string): Promise<void>; // next to the .tex, named after it
  openMacTeXPage(): Promise<void>;
  // While a compile runs, how many TeX files Tectonic has fetched so far.
  onFetching?(listener: (files: number) => void): () => void;
  // Settings' TeX choice changed.
  onTexChanged?(listener: () => void): () => void;
}

// Stops listening once listening has started; one that couldn't start (no
// Tauri behind the page, as in the CSP check's first load) is let go.
function unlistenLater(started: Promise<() => void>): () => void {
  const stop = started.catch(() => null);
  return () => void stop.then((unlisten) => unlisten?.());
}

export const tauriBuilder: Builder = {
  info: () => invoke<TexInfo>('tex_info'),
  compile: (request) => invoke<Compiled>('compile', { ...request }),
  readPdf: async (path) => new Uint8Array(await invoke<ArrayBuffer>('read_pdf', { path })),
  readSynctex: async (pdf) => new Uint8Array(await invoke<ArrayBuffer>('read_synctex', { pdf })),
  circuitPdf: async (text) => {
    try {
      return new Uint8Array(await invoke<ArrayBuffer>('compile_circuit', { text }));
    } catch (e) {
      // Tauri rejects with the command's message as a plain string.
      throw new Error(String(e), { cause: e });
    }
  },
  placePdf: (pdf, tex) => invoke('place_pdf', { pdf, tex }),
  openMacTeXPage: () => invoke('open_mactex_page'),
  // Sent to the window whose compile it is (v0.4 step 4: a window for each document).
  onFetching: (listener) => unlistenLater(listenHere<{ key: string; files: number }>('tex-fetching', (e) => listener(e.payload.files))),
  onTexChanged: (listener) => unlistenLater(listen('tex-changed', () => listener())),
};

// In a plain browser Settings keeps the TeX choice in localStorage
// (src/settings.ts), and the dev server is told it with each request.
export const TEX_CHOICE_KEY = 'qutex-tex';
const devChoice = () => (typeof localStorage === 'undefined' ? null : localStorage.getItem(TEX_CHOICE_KEY)) ?? 'auto';

async function answer<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()) as T;
}

// The Vite server's stand-in, for the checks. `placed` records each PDF put
// next to a document, as the in-memory disk has nowhere to put it.
export function devBuilder(placed: { pdf: string; tex: string }[]): Builder {
  const post = (url: string, body: unknown) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const fetchingListeners = new Set<(files: number) => void>();
  return {
    info: async () => answer<TexInfo>(await fetch(`/__qutex/info?choice=${devChoice()}`)),
    // While it runs, the dev server is asked how many files Tectonic has
    // fetched, as the app hears it from the back end.
    compile: async (request) => {
      let last = 0;
      const timer = setInterval(() => {
        void fetch(`/__qutex/fetching?key=${encodeURIComponent(request.key)}`)
          .then((r) => r.json() as Promise<number>)
          .then((files) => {
            if (files > last) for (const l of fetchingListeners) l((last = files));
          })
          .catch(() => {});
      }, 200);
      try {
        return await answer<Compiled>(await post('/__qutex/compile', { ...request, choice: devChoice() }));
      } finally {
        clearInterval(timer);
      }
    },
    readPdf: async (path) => {
      const res = await fetch(`/__qutex/pdf?path=${encodeURIComponent(path)}`);
      if (!res.ok) throw new Error(await res.text());
      return new Uint8Array(await res.arrayBuffer());
    },
    readSynctex: async (pdf) => {
      const res = await fetch(`/__qutex/synctex?pdf=${encodeURIComponent(pdf)}`);
      if (!res.ok) throw new Error(await res.text());
      return new Uint8Array(await res.arrayBuffer());
    },
    circuitPdf: async (text) => {
      const res = await post('/__qutex/circuit', { text, choice: devChoice() });
      if (!res.ok) throw new Error(await res.text());
      return new Uint8Array(await res.arrayBuffer());
    },
    placePdf: async (pdf, tex) => void placed.push({ pdf, tex }),
    openMacTeXPage: async () => {},
    onFetching: (listener) => {
      fetchingListeners.add(listener);
      return () => void fetchingListeners.delete(listener);
    },
    onTexChanged: (listener) => {
      const changed = (e: StorageEvent) => {
        if (e.key === TEX_CHOICE_KEY) listener();
      };
      addEventListener('storage', changed);
      return () => removeEventListener('storage', changed);
    },
  };
}
