// Compiling (docs/SPEC.md, "Compiling"): reading TeX's log, putting each
// error on its block, where blocks sit in the written file, and the rules
// for when to compile (src/compile/compiler.ts), with a builder held in
// memory and a clock the tests move by hand.
//
// The logs in tests/fixtures/logs/ are real: pdfLaTeX (TeX Live 2026) run by
// latexmk as the app runs it, on the .tex beside each (errors.log on
// tests/fixtures/errors.tex), with the build folder's path replaced by /build.

import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDocument } from '../src/latex/read.ts';
import { emptyLayout, writeDocument } from '../src/latex/write.ts';
import { culprit, readLog } from '../src/compile/log.ts';
import { placeErrors } from '../src/compile/place.ts';
import { COMPILE_DELAY, Compiler } from '../src/compile/compiler.ts';
import type { DocumentFile, Snapshot } from '../src/compile/compiler.ts';
import type { Builder, CompileRequest, Compiled } from '../src/compile/backend.ts';
import { compileState, seconds } from '../src/compile/status.ts';

const fixture = (f: string) => readFileSync(new URL(`fixtures/${f}`, import.meta.url), 'utf8');

// The blocks of `tex`, where they sit, and the kind of block each error is on.
function placed(tex: string, log: string, source: string) {
  const doc = readDocument(tex);
  const layout = emptyLayout();
  expect(writeDocument(doc, layout)).toBe(tex);
  const kinds = new Map(doc.blocks.map((b) => [b.id, b.kind]));
  return placeErrors(readLog(log), source, layout).map((e) => ({
    line: e.line,
    message: e.message,
    on: e.where.kind === 'block' ? kinds.get(e.where.id) : e.where.kind === 'file' ? `file ${e.where.name}` : e.where.kind,
  }));
}

describe("TeX's log", () => {
  it('finds each error, its line and the command TeX did not know', () => {
    const errors = readLog(fixture('logs/errors.log'));
    expect(errors.map((e) => [e.line, e.message])).toEqual([
      [19, 'Undefined control sequence.'],
      [23, 'Undefined control sequence.'],
      [30, 'Undefined control sequence.'],
      [34, 'Extra alignment tab has been changed to \\cr.'],
    ]);
    expect(errors.every((e) => e.file === '/build/errors.tex')).toBe(true);
    // Shown on the line under the message: "<recently read> \Oracle",
    // "<argument> \sqrtt", "l.30 …- \Id".
    expect(errors.map(culprit)).toEqual(['\\Oracle', '\\sqrtt', '\\Id', null]);
  });

  it('puts each error on the block it is in', () => {
    expect(placed(fixture('errors.tex'), fixture('logs/errors.log'), '/build/errors.tex').map((e) => e.on)).toEqual([
      'paragraph',
      'equation',
      'list',
      'raw',
    ]);
  });

  it('gives a missing package the place of the stop that follows it: the preamble', () => {
    const errors = placed(fixture('logs/preamble.tex'), fixture('logs/preamble.log'), '/build/preamble.tex');
    expect(errors).toEqual([{ line: 3, message: "LaTeX Error: File `nosuchpackage.sty' not found.", on: 'preamble' }]);
  });

  it('keeps an error in a file read with \\input off the blocks, naming the file', () => {
    const errors = placed(fixture('logs/input.tex'), fixture('logs/input.log'), '/build/input.tex');
    expect(errors).toEqual([{ line: 2, message: 'Undefined control sequence.', on: 'file part.tex' }]);
  });

  it('keeps an error with no line off the blocks, and drops the stops that follow it', () => {
    const errors = placed(fixture('logs/runaway.tex'), fixture('logs/runaway.log'), '/build/runaway.tex');
    expect(errors).toEqual([{ line: null, message: 'File ended while scanning use of \\frac .', on: 'none' }]);
  });

  it('reads a log with no errors as none', () => {
    expect(readLog('This is pdfTeX\n(./a.tex\nOutput written on a.pdf (1 page).\n')).toEqual([]);
  });
});

describe('where blocks sit in the written file', () => {
  // For every fixture: each block's first line is where its text starts, and
  // the preamble ends on the line of \begin{document}.
  for (const file of readdirSync(new URL('fixtures/', import.meta.url)).filter((f) => f.endsWith('.tex'))) {
    it(file, () => {
      const text = fixture(file);
      const doc = readDocument(text);
      const layout = emptyLayout();
      expect(writeDocument(doc, layout)).toBe(text);
      const lines = text.split('\n');
      doc.blocks.forEach((b, i) => {
        const first = (b.source ?? '').split('\n')[0].replace(/\r$/, '');
        expect(lines[layout.blocks[i].line - 1].replace(/^\uFEFF/, ''), `${file}, block ${i}`).toContain(first);
      });
      if (doc.preamble) expect(lines[layout.preambleEnd - 1]).toContain('\\begin{document}');
      else expect(layout.preambleEnd).toBe(0);
      if (doc.end) expect(lines[layout.endLine - 1]).toContain('\\end{document}');
      else expect(layout.endLine).toBe(lines.length + 1);
    });
  }

  it('an error on the blank line after a paragraph belongs to that paragraph', () => {
    const tex = '\\documentclass{article}\n\\begin{document}\n\nOne $x^2$ two.\n\nThree.\n\n\\end{document}\n';
    const log = '/build/a.tex:5: Missing $ inserted.\n<inserted text>\n';
    expect(placed(tex, log, '/build/a.tex').map((e) => e.on)).toEqual(['paragraph']);
    const doc = readDocument(tex);
    const layout = emptyLayout();
    writeDocument(doc, layout);
    const [error] = placeErrors(readLog(log), '/build/a.tex', layout);
    expect(error.where).toEqual({ kind: 'block', id: doc.blocks[0].id });
  });
});

// ---- When to compile ----------------------------------------------------------

const OK_LOG = 'Output written on paper.pdf (1 page).\n';
const ERROR_LOG = '/build/paper.tex:3: Undefined control sequence.\nl.3 \\foo\n';

interface Call {
  request: CompileRequest;
  finish: (done: Partial<Compiled>) => void;
}

// A builder whose compiles finish when the test says so.
function fakeBuilder(o: { found?: boolean } = {}) {
  const calls: Call[] = [];
  const placedPdfs: { pdf: string; tex: string }[] = [];
  let running = 0;
  let most = 0;
  let infoAsked = 0;
  const builder: Builder = {
    circuitPdf: async () => new Uint8Array(),
    info: async () => {
      infoAsked++;
      return { found: o.found ?? true, distribution: 'TeX Live 2026' };
    },
    compile: (request) =>
      new Promise((resolve) => {
        running++;
        most = Math.max(most, running);
        calls.push({
          request,
          finish: (done) => {
            running--;
            resolve({ exit: 0, timed_out: false, log: OK_LOG, output: '', pdf: `/cache/view-${calls.length}.pdf`, source: '/build/paper.tex', seconds: 0.5, bbl: null, ...done });
          },
        });
      }),
    readPdf: async () => new Uint8Array(),
    readSynctex: async () => new Uint8Array(),
    placePdf: async (pdf, tex) => void placedPdfs.push({ pdf, tex }),
    openMacTeXPage: async () => {},
  };
  return { builder, calls, placedPdfs, most: () => most, infoAsked: () => infoAsked };
}

// The file the document is in: `disk` is its text; saving changes it.
function fakeFile(path: string | null = '/papers/paper.tex') {
  const listeners = new Set<() => void>();
  const file: DocumentFile & { disk: string; save(t: string): void } = {
    disk: 'One.\n',
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    getStatus: () => ({ path, name: 'paper.tex' }),
    onDisk: (text: string) => text === file.disk,
    save(text: string) {
      file.disk = text;
      listeners.forEach((l) => l());
    },
  };
  return file;
}

const flush = () => vi.advanceTimersByTimeAsync(0);

function setup(o: { found?: boolean; path?: string | null } = {}) {
  const b = fakeBuilder(o);
  const file = fakeFile(o.path);
  const compiler = new Compiler(b.builder, file);
  let text = 'One.\n';
  const snapshot = (): Snapshot => ({ text, layout: { preambleEnd: 0, blocks: [{ id: 'b1', line: 1 }], endLine: 9 } });
  return {
    ...b,
    file,
    compiler,
    attach: () => compiler.attach(snapshot),
    type(next: string) {
      text = next;
      compiler.edited();
    },
    get text() {
      return text;
    },
    status: () => compiler.getStatus(),
  };
}

describe('when to compile', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('compiles when the document opens, in its folder, and says the PDF is up to date', async () => {
    const t = setup();
    t.attach();
    await flush();
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].request).toEqual({ key: '/papers/paper.tex', name: 'paper.tex', folder: '/papers', text: 'One.\n' });
    expect(compileState(t.status()).text).toBe('Compiling…');
    t.calls[0].finish({});
    await flush();
    expect(compileState(t.status()).text).toBe('PDF up to date');
    expect(t.status().pdf?.path).toBe('/cache/view-1.pdf');
    expect(seconds(t.status().seconds!)).toBe('0.5 s');
  });

  it('compiles the sample, which has no file, in its own build folder', async () => {
    const t = setup({ path: null });
    t.attach();
    await flush();
    expect(t.calls[0].request).toMatchObject({ key: 'sample', name: 'paper.tex', folder: null });
  });

  it('compiles a chapter with its document’s preamble, in its folder, every line keeping its number', async () => {
    const b = fakeBuilder();
    const file = fakeFile('/papers/sections/one.tex');
    const main = { path: '/papers/paper.tex', preamble: '\\documentclass{article}\n\\input{commands}\n', whole: '', subfile: false, from: new Map() };
    const compiler = new Compiler(b.builder, file, undefined, main);
    compiler.attach(() => ({ text: 'One.\n', layout: { preambleEnd: 0, blocks: [{ id: 'b1', line: 1 }], endLine: 9 } }));
    await flush();
    expect(b.calls[0].request).toEqual({
      key: '/papers/sections/one.tex',
      name: 'one.tex',
      folder: '/papers',
      text: '\\input{qutex-preamble.tex}\\begin{document}One.\n\n\\end{document}\n',
      files: [{ path: 'qutex-preamble.tex', text: main.preamble }],
    });
    b.calls[0].finish({});
    await flush();
    expect(compiler.getStatus().pdf).not.toBeNull();
    expect(b.placedPdfs).toEqual([]); // not put next to the chapter
  });

  it('waits, at start, until the app has decided what to show, and never compiles a document it closed meanwhile', async () => {
    const snapshot = (): Snapshot => ({ text: 'One.\n', layout: { preambleEnd: 0, blocks: [{ id: 'b1', line: 1 }], endLine: 9 } });
    let decide = () => {};
    const decided = new Promise<void>((resolve) => (decide = resolve));
    const shown = fakeBuilder();
    const sample = new Compiler(shown.builder, fakeFile(null), decided);
    sample.attach(snapshot);
    await flush();
    expect(shown.calls).toHaveLength(0);
    decide();
    await flush();
    expect(shown.calls).toHaveLength(1);

    // A file opened in its place before the app decided.
    let decide2 = () => {};
    const decided2 = new Promise<void>((resolve) => (decide2 = resolve));
    const replaced = fakeBuilder();
    const closed = new Compiler(replaced.builder, fakeFile(null), decided2);
    closed.attach(snapshot);
    closed.dispose();
    decide2();
    await flush();
    expect(replaced.calls).toHaveLength(0);
  });

  it('compiles a moment after typing stops, not while typing', async () => {
    const t = setup();
    t.attach();
    await flush();
    t.calls[0].finish({});
    await flush();
    t.type('One. Two.\n');
    expect(compileState(t.status()).text).toBe('PDF out of date');
    await vi.advanceTimersByTimeAsync(COMPILE_DELAY - 100);
    t.type('One. Two. Three.\n');
    await vi.advanceTimersByTimeAsync(COMPILE_DELAY - 100);
    expect(t.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1].request.text).toBe('One. Two. Three.\n');
  });

  it('compiles at once on ⌘↩, and again even when nothing changed', async () => {
    const t = setup();
    t.attach();
    await flush();
    t.calls[0].finish({});
    await flush();
    t.compiler.compileNow();
    await flush();
    expect(t.calls).toHaveLength(2);
  });

  it('compiles the same text again, at once, when a file it includes is written (a Bloch sphere drawn)', async () => {
    const t = setup();
    t.attach();
    await flush();
    t.calls[0].finish({});
    await flush();
    t.compiler.edited();
    await vi.advanceTimersByTimeAsync(COMPILE_DELAY);
    expect(t.calls).toHaveLength(1);
    t.compiler.filesChanged();
    await flush();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1].request.text).toBe('One.\n');
    expect(compileState(t.status()).text).toBe('Compiling…');
    // One written while it runs compiles again after it.
    t.compiler.filesChanged();
    await flush();
    expect(t.calls).toHaveLength(2);
    t.calls[1].finish({});
    await flush();
    expect(t.calls).toHaveLength(3);
  });

  it('runs one compile at a time; one asked for meanwhile starts when it ends', async () => {
    const t = setup();
    // React's development double effect attaches twice at once.
    t.attach();
    t.attach();
    await flush();
    expect(t.calls).toHaveLength(1);
    t.type('Two.\n');
    await vi.advanceTimersByTimeAsync(COMPILE_DELAY);
    t.compiler.compileNow();
    await flush();
    expect(t.calls).toHaveLength(1);
    t.calls[0].finish({});
    await flush();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1].request.text).toBe('Two.\n');
    t.calls[1].finish({});
    await flush();
    expect(t.calls).toHaveLength(2);
    expect(t.most()).toBe(1);
    expect(compileState(t.status()).text).toBe('PDF up to date');
  });

  it('puts errors on their blocks and keeps the last good PDF', async () => {
    const t = setup();
    t.attach();
    await flush();
    t.calls[0].finish({});
    await flush();
    t.type('One \\foo.\n');
    await vi.advanceTimersByTimeAsync(COMPILE_DELAY);
    t.calls[1].finish({ exit: 12, log: ERROR_LOG, pdf: null });
    await flush();
    const s = t.status();
    expect(compileState(s).text).toBe('1 error');
    expect(s.errors[0].where).toEqual({ kind: 'block', id: 'b1' });
    expect(s.pdf?.path).toBe('/cache/view-1.pdf');
    expect(s.failure).toBeNull();
  });

  it('says why when latexmk fails without errors in the log, or TeX is stopped', async () => {
    const t = setup();
    t.attach();
    await flush();
    t.calls[0].finish({ exit: 1, log: '', pdf: null, output: 'Latexmk: Run number 1\n\nLatexmk: Could not find file paper.tex\n' });
    await flush();
    expect(compileState(t.status()).text).toBe('Couldn’t compile');
    expect(t.status().failure).toBe('Latexmk: Could not find file paper.tex');
    t.compiler.compileNow();
    await flush();
    t.calls[1].finish({ exit: null, timed_out: true, log: '', pdf: null });
    await flush();
    expect(t.status().failure).toBe('TeX ran for two minutes without finishing, so it was stopped.');
  });

  it('puts the PDF next to the .tex only once its text is saved there', async () => {
    const t = setup();
    t.attach();
    await flush();
    t.calls[0].finish({});
    await flush();
    // Opened and compiled unchanged: the file holds that text.
    expect(t.placedPdfs).toEqual([{ pdf: '/cache/view-1.pdf', tex: '/papers/paper.tex' }]);
    t.type('Two.\n');
    await vi.advanceTimersByTimeAsync(COMPILE_DELAY);
    t.calls[1].finish({});
    await flush();
    // Not saved yet (autosave off, say).
    expect(t.placedPdfs).toHaveLength(1);
    t.file.save('Two.\n');
    await flush();
    expect(t.placedPdfs).toEqual([
      { pdf: '/cache/view-1.pdf', tex: '/papers/paper.tex' },
      { pdf: '/cache/view-2.pdf', tex: '/papers/paper.tex' },
    ]);
    t.file.save('Two.\n');
    await flush();
    expect(t.placedPdfs).toHaveLength(2);
  });

  it('with no TeX, compiles nothing and says so; Compile looks again', async () => {
    const t = setup({ found: false });
    t.attach();
    await flush();
    expect(t.calls).toHaveLength(0);
    expect(compileState(t.status()).text).toBe('No TeX found');
    const asked = t.infoAsked();
    t.compiler.compileNow();
    await flush();
    expect(t.infoAsked()).toBe(asked + 1);
  });

  it('stops when the document closes', async () => {
    const t = setup();
    t.attach();
    await flush();
    t.compiler.dispose();
    t.calls[0].finish({});
    await flush();
    t.type('Two.\n');
    await vi.advanceTimersByTimeAsync(COMPILE_DELAY * 2);
    expect(t.calls).toHaveLength(1);
    expect(t.placedPdfs).toHaveLength(0);
  });
});
