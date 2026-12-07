// What compiling needs from outside the page. The app passes the Tauri
// version (src-tauri/src/compile.rs); the checks in scripts/, which run in a
// plain browser, pass one that asks the Vite server to run the same latexmk
// (scripts/dev-compile.ts).

import { invoke } from '@tauri-apps/api/core';

export interface TexInfo {
  found: boolean; // latexmk and pdflatex are installed
  distribution: string | null; // "TeX Live 2026"
}

export interface CompileRequest {
  key: string; // names the build folder: the file's path, or "sample"
  name: string; // the file's name, "paper.tex"
  folder: string | null; // the document's folder, where TeX looks for the files it reads
  text: string;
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
}

export interface Builder {
  info(): Promise<TexInfo>;
  compile(request: CompileRequest): Promise<Compiled>;
  readPdf(path: string): Promise<Uint8Array>;
  // A circuit's picture: `text` is the circuit on a page of its own. Throws
  // with TeX's reason when it can't be drawn.
  circuitPdf(text: string): Promise<Uint8Array>;
  placePdf(pdf: string, tex: string): Promise<void>; // next to the .tex, named after it
  openMacTeXPage(): Promise<void>;
}

export const tauriBuilder: Builder = {
  info: () => invoke<TexInfo>('tex_info'),
  compile: (request) => invoke<Compiled>('compile', { ...request }),
  readPdf: async (path) => new Uint8Array(await invoke<ArrayBuffer>('read_pdf', { path })),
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
};

async function answer<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()) as T;
}

// The Vite server's stand-in, for the checks. `placed` records each PDF put
// next to a document, as the in-memory disk has nowhere to put it.
export function devBuilder(placed: { pdf: string; tex: string }[]): Builder {
  const post = (url: string, body: unknown) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return {
    info: async () => answer<TexInfo>(await fetch('/__qutex/info')),
    compile: async (request) => answer<Compiled>(await post('/__qutex/compile', request)),
    readPdf: async (path) => {
      const res = await fetch(`/__qutex/pdf?path=${encodeURIComponent(path)}`);
      if (!res.ok) throw new Error(await res.text());
      return new Uint8Array(await res.arrayBuffer());
    },
    circuitPdf: async (text) => {
      const res = await post('/__qutex/circuit', { text });
      if (!res.ok) throw new Error(await res.text());
      return new Uint8Array(await res.arrayBuffer());
    },
    placePdf: async (pdf, tex) => void placed.push({ pdf, tex }),
    openMacTeXPage: async () => {},
  };
}
