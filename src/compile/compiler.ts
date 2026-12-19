// When the document is compiled, and what the window shows about it
// (docs/SPEC.md, "Compiling"):
//
// - when it opens, a moment after typing stops, and at once on ⌘↩ or Compile;
// - one compile at a time: one asked for during a compile starts when it ends;
// - TeX's errors are put on their blocks, and the last PDF made without
//   errors stays in view;
// - that PDF is copied next to the .tex once the text it was made from is
//   saved there (at once with autosave; with autosave off, at ⌘S);
// - with QuTeX's own TeX (Tectonic, v0.4 step 2), while it gets TeX files
//   the toolbar says so, and the first time a note says why.
//
// The compiler knows nothing of the editor or of Tauri. The window gives it
// a function that returns the text as it would be saved now and where each
// block sits in it; the app gives it the builder (backend.ts) and the file.

import { fileName } from '../file/backend.ts';
import type { MainFile } from '../file/backend.ts';
import { unpack } from '../latex/inputs.ts';
import type { Layout } from '../latex/write.ts';
import { NO_TEX_INFO } from './backend.ts';
import type { Builder, TexInfo } from './backend.ts';
import { readLog } from './log.ts';
import { notFetchedLine, readTectonic } from './tectonic.ts';
import { placeErrors } from './place.ts';
import type { PlacedError } from './place.ts';

export const COMPILE_DELAY = 1000;

export interface Snapshot {
  text: string; // with the files it brings in (src/latex/inputs.ts)
  layout: Layout;
  doc?: unknown; // the editor's document it was written from
}

// What the compiler needs to know about the file (src/file/session.ts).
export interface DocumentFile {
  subscribe(listener: () => void): () => void;
  getStatus(): { path: string | null; name: string };
  onDisk(text: string): boolean; // is this text what the file holds now?
}

export interface ShownPdf {
  path: string;
  serial: number; // a new number for every new PDF
  // For going between the PDF and the blocks (v0.5 step 3): the build
  // copy's path, as SyncTeX names the file TeX read, and where each block
  // sat in it.
  source?: string;
  layout?: Layout;
  // What it was made from, for raw LaTeX and headings shown as printed:
  // the text, and the editor's document the text was written from.
  text?: string;
  doc?: unknown;
}

export interface CompileStatus {
  tex: TexInfo | null; // null until known
  running: boolean;
  upToDate: boolean; // the PDF and the errors are from the text shown now
  errors: PlacedError[]; // from the last compile
  failure: string | null; // the last compile didn't run, or was stopped: why
  pdf: ShownPdf | null; // the last PDF made without errors
  seconds: number | null; // how long the last compile took
  placeProblem: string | null; // the PDF couldn't be put next to the .tex: why
  bbl: string | null; // what BibTeX wrote in the last compile, for the cites' numbers
  // While a compile with Tectonic gets TeX files: how many so far (0 as
  // its first compile starts, before it has said). Null otherwise.
  fetching: number | null;
  firstFetch: boolean; // that compile is Tectonic's first: it has no TeX files yet
  notFetched: string[] | null; // the last compile couldn't get these TeX files ([]: none at all)
}

let serial = 0;
const infos = new WeakMap<Builder, Promise<TexInfo>>();

export function texInfo(builder: Builder, again = false): Promise<TexInfo> {
  let info = infos.get(builder);
  if (!info || again) {
    info = builder.info().catch(() => NO_TEX_INFO);
    infos.set(builder, info);
  }
  return info;
}

// The file that holds the main document's preamble while a chapter opened by
// itself is compiled.
const PREAMBLE = 'qutex-preamble.tex';

const folderOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))) || '/';

// The last thing latexmk said that isn't blank, for a compile that failed
// without errors in TeX's log.
function lastWords(output: string): string {
  const lines = output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines[lines.length - 1] ?? 'latexmk stopped without saying why.';
}

export class Compiler {
  private snapshot: (() => Snapshot) | null = null;
  private tex: TexInfo | null = null;
  private running = false;
  private starting = false; // looking for TeX before a compile
  private again = false; // a compile was asked for while one was running
  private editedSince = false; // edited since the running or last compile took its text
  private compiledText: string | null = null;
  private filesNew = false; // a figure's file written since the last compile began
  private errors: PlacedError[] = [];
  private failure: string | null = null;
  private pdf: ShownPdf | null = null;
  private seconds: number | null = null;
  private good: { text: string; placed: boolean } | null = null; // the text the PDF shown was made from
  private placeProblem: string | null = null;
  private bbl: string | null = null;
  private fetching: number | null = null;
  private firstFetch = false;
  private notFetched: string[] | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private status: CompileStatus;
  private listeners = new Set<() => void>();
  private stopWatching: () => void;
  private main: MainFile | null;
  private readonly builder: Builder;
  private readonly file: DocumentFile;
  private readonly after: Promise<unknown>;

  // `after`: no compile starts before it settles (the sample shown while
  // the app decides, at start, whether to open a file instead).
  // `main`: the document a chapter opened by itself is part of. Its PDF is
  // then the chapter's own pages, made with that document's preamble in its
  // folder; it isn't put next to the chapter's .tex. A subfile is compiled
  // as it is: TeX reads its main document's preamble itself.
  constructor(builder: Builder, file: DocumentFile, after: Promise<unknown> = Promise.resolve(), main: MainFile | null = null) {
    this.main = main?.subfile ? null : main;
    this.builder = builder;
    this.file = file;
    this.after = after;
    this.status = this.snapshotStatus();
    // A save may be what lets the PDF go next to the .tex.
    const stops = [file.subscribe(() => void this.place())];
    if (builder.onFetching)
      stops.push(
        builder.onFetching((files) => {
          if (!this.running) return;
          this.fetching = Math.max(this.fetching ?? 0, files);
          this.update();
        }),
      );
    if (builder.onTexChanged) stops.push(builder.onTexChanged(() => void this.texChanged()));
    this.stopWatching = () => stops.forEach((stop) => stop());
    void texInfo(builder).then((tex) => {
      this.tex = tex;
      this.update();
    });
  }

  // ---- For React ------------------------------------------------------------

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getStatus = () => this.status;

  // ---- From the window ------------------------------------------------------

  // The text to compile. Compiles at once: the document has just opened,
  // or been reloaded.
  attach(snapshot: () => Snapshot): () => void {
    this.snapshot = snapshot;
    this.editedSince = true;
    void this.run();
    return () => {
      if (this.snapshot === snapshot) this.snapshot = null;
    };
  }

  // Called on every change to the document.
  edited() {
    if (this.closed) return;
    this.editedSince = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), COMPILE_DELAY);
    this.update();
  }

  // A file the document includes was written beside it (a Bloch sphere
  // drawn into figures/, v0.3 step 4): the same text now makes a different
  // PDF, so it compiles again, at once (there is no typing to wait out), and
  // a figure missing when TeX ran last is in the PDF moments later.
  filesChanged() {
    if (this.closed) return;
    this.filesNew = true;
    this.editedSince = true;
    clearTimeout(this.timer);
    void this.run();
  }

  // The main document's preamble changed (App.tsx): it compiles with that.
  setMain(main: MainFile) {
    this.main = main.subfile ? null : main;
    this.filesChanged();
  }

  // ⌘↩ or Compile.
  compileNow() {
    clearTimeout(this.timer);
    void this.run(true);
  }

  // Settings picked another TeX: look again, and compile with it.
  async texChanged() {
    if (this.closed) return;
    this.tex = await texInfo(this.builder, true);
    this.update();
    clearTimeout(this.timer);
    void this.run(true);
  }

  dispose() {
    this.closed = true;
    clearTimeout(this.timer);
    this.stopWatching();
  }

  // ---- Inside ---------------------------------------------------------------

  private async run(asked = false): Promise<void> {
    if (this.closed || !this.snapshot) return;
    if (this.running || this.starting) {
      this.again = true;
      return;
    }
    // Taken before the first wait, so a second call meanwhile waits its turn.
    this.starting = true;
    try {
      await this.after;
      if (!this.tex?.found) {
        // Asked for, look again: TeX may have been installed since.
        this.tex = await texInfo(this.builder, asked);
        this.update();
      }
    } finally {
      this.starting = false;
    }
    if (!this.tex.found || this.closed || !this.snapshot) return;
    const snap = this.snapshot();
    this.editedSince = false;
    const files = this.filesNew;
    this.filesNew = false;
    if (snap.text === this.compiledText && !asked && !files) return this.update();
    const { path, name } = this.file.getStatus();
    this.running = true;
    // Tectonic's first compile gets all its TeX files: the toolbar says so
    // from the start. Later ones say so if they fetch one.
    this.firstFetch = this.tex.engine === 'tectonic' && !this.tex.ready;
    this.fetching = this.firstFetch ? 0 : null;
    this.update();
    const { main, files: brought } = unpack(snap.text);
    const inputs = brought.filter((f) => f.path.endsWith('.tex'));
    if (this.main) inputs.push({ path: PREAMBLE, text: this.main.preamble });
    try {
      const done = await this.builder.compile({
        key: path ?? 'sample',
        name: path ? fileName(path) : name,
        folder: path ? folderOf(this.main?.path ?? path) : null,
        // Before the chapter's first line, on it, so every line keeps its number.
        text: this.main ? `\\input{${PREAMBLE}}\\begin{document}${main.replace(/^\uFEFF/, '')}\n\\end{document}\n` : main,
        ...(inputs.length > 0 && { files: inputs }),
      });
      if (this.closed) return;
      this.compiledText = snap.text;
      this.seconds = done.seconds;
      this.bbl = done.bbl ?? null;
      this.notFetched = done.not_fetched ?? null;
      const read = done.engine === 'tectonic' ? readTectonic(done.log, done.diagnostics ?? '', done.source) : readLog(done.log);
      // Without the TeX files, TeX's errors are only what they left undefined.
      this.errors = this.notFetched ? [] : placeErrors(read, done.source, snap.layout);
      this.failure = done.timed_out
        ? 'TeX ran for two minutes without finishing, so it was stopped.'
        : this.notFetched
          ? notFetchedLine(this.notFetched)
          : done.exit !== 0 && this.errors.length === 0
            ? lastWords(done.output)
            : null;
      if (done.exit === 0 && done.pdf) {
        this.pdf = { path: done.pdf, serial: ++serial, source: done.source, layout: snap.layout, text: snap.text, doc: snap.doc };
        this.good = { text: snap.text, placed: false };
      }
    } catch (e) {
      this.compiledText = snap.text;
      this.errors = [];
      this.failure = String(e);
    } finally {
      this.running = false;
      this.fetching = null;
    }
    // Tectonic has its files now, unless it couldn't get them.
    if (this.firstFetch) {
      this.firstFetch = false;
      this.tex = await texInfo(this.builder, true);
    }
    this.update();
    await this.place();
    if (this.again) {
      this.again = false;
      return this.run();
    }
  }

  private async place() {
    const good = this.good;
    const pdf = this.pdf;
    const { path } = this.file.getStatus();
    if (this.closed || !good || !pdf || good.placed || path === null || this.main || !this.file.onDisk(good.text)) return;
    good.placed = true;
    try {
      await this.builder.placePdf(pdf.path, path);
      this.placeProblem = null;
    } catch (e) {
      this.placeProblem = String(e);
    }
    this.update();
  }

  private snapshotStatus(): CompileStatus {
    return {
      tex: this.tex,
      running: this.running,
      upToDate: !this.running && !this.editedSince && this.compiledText !== null,
      errors: this.errors,
      failure: this.failure,
      pdf: this.pdf,
      seconds: this.seconds,
      placeProblem: this.placeProblem,
      bbl: this.bbl,
      fetching: this.fetching,
      firstFetch: this.firstFetch,
      notFetched: this.notFetched,
    };
  }

  private update() {
    const next = this.snapshotStatus();
    const now = this.status;
    if ((Object.keys(next) as (keyof CompileStatus)[]).every((k) => next[k] === now[k])) return;
    this.status = next;
    for (const l of this.listeners) l();
  }
}
