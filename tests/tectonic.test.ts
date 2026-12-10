// QuTeX's own TeX, Tectonic (v0.4 step 2; docs/SPEC.md, "Compiling"):
// reading what it says went wrong into errors on their blocks, as for
// pdfLaTeX, and the compiler's states while it gets TeX files.
//
// The logs in tests/fixtures/logs/*-tectonic.* are real: Tectonic 0.17.0 run
// as the app runs it on the .tex files the pdfLaTeX logs came from (errors
// on tests/fixtures/errors.tex). The .err files are its error: and warning:
// lines, which the back end passes on; the build copy's path was /build.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDocument } from '../src/latex/read.ts';
import { emptyLayout, writeDocument } from '../src/latex/write.ts';
import { culprit } from '../src/compile/log.ts';
import { placeErrors } from '../src/compile/place.ts';
import { notFetchedLine, readTectonic } from '../src/compile/tectonic.ts';
import { Compiler } from '../src/compile/compiler.ts';
import type { DocumentFile } from '../src/compile/compiler.ts';
import type { Builder, Compiled, TexInfo } from '../src/compile/backend.ts';
import { FIRST_FETCH, compileState, texLine } from '../src/compile/status.ts';

const fixture = (f: string) => readFileSync(new URL(`fixtures/${f}`, import.meta.url), 'utf8');
const tectonic = (name: string) => readTectonic(fixture(`logs/${name}-tectonic.log`), fixture(`logs/${name}-tectonic.err`), `/build/${name}.tex`);

function placed(tex: string, name: string) {
  const doc = readDocument(tex);
  const layout = emptyLayout();
  expect(writeDocument(doc, layout)).toBe(tex);
  const kinds = new Map(doc.blocks.map((b) => [b.id, b.kind]));
  return placeErrors(tectonic(name), `/build/${name}.tex`, layout).map((e) => ({
    line: e.line,
    message: e.message,
    on: e.where.kind === 'block' ? kinds.get(e.where.id) : e.where.kind === 'file' ? `file ${e.where.name}` : e.where.kind,
  }));
}

describe("Tectonic's errors", () => {
  it('finds each error once, its line and the command TeX did not know, as from pdfLaTeX', () => {
    const errors = tectonic('errors');
    expect(errors.map((e) => [e.line, e.message])).toEqual([
      [19, 'Undefined control sequence.'],
      [23, 'Undefined control sequence.'],
      [30, 'Undefined control sequence.'],
      [34, 'Extra alignment tab has been changed to \\cr.'],
    ]);
    expect(errors.every((e) => e.file === '/build/errors.tex')).toBe(true);
    expect(errors.map(culprit)).toEqual(['\\Oracle', '\\sqrtt', '\\Id', null]);
  });

  it('puts each error on the block it is in', () => {
    expect(placed(fixture('errors.tex'), 'errors').map((e) => e.on)).toEqual(['paragraph', 'equation', 'list', 'raw']);
  });

  it('keeps an error in a file read with \\input off the blocks, naming the file', () => {
    expect(placed(fixture('logs/input.tex'), 'input')).toEqual([{ line: 2, message: 'Undefined control sequence.', on: 'file part.tex' }]);
  });

  it('stops at a missing package, as pdfLaTeX does, leaving out the hundred errors after it', () => {
    expect(fixture('logs/preamble-tectonic.err').split('\n').filter((l) => l.startsWith('error:')).length).toBe(100);
    expect(placed(fixture('logs/preamble.tex'), 'preamble')).toEqual([{ line: 3, message: "LaTeX Error: File `nosuchpackage.sty' not found.", on: 'preamble' }]);
  });

  it('reads its error lines alone when there is no log', () => {
    expect(readTectonic('', 'error: paper.tex:4: Undefined control sequence\nerror: paper.tex:4: Undefined control sequence\nerror: something bad happened inside XeTeX; its output follows:\n', '/b/paper.tex')).toEqual([
      { file: '/b/paper.tex', line: 4, message: 'Undefined control sequence.' },
    ]);
  });

  it('says what it could not fetch', () => {
    expect(notFetchedLine([])).toMatch(/^QuTeX’s own TeX needs the internet once, to get its TeX files \(about 23 MB\)/);
    expect(notFetchedLine(['siunitx.sty'])).toMatch(/^QuTeX couldn’t get the TeX file siunitx\.sty\. It gets a package from the internet the first time a document uses it\./);
    expect(notFetchedLine(['a.sty', 'b.sty'])).toMatch(/the TeX files a\.sty, b\.sty\./);
  });
});

// A builder whose compiles finish when the test says so, with QuTeX's own
// TeX and fetches it reports by hand.
function fakeTectonic(firstReady = false) {
  let ready = firstReady;
  let infoAsked = 0;
  const finishes: ((done: Partial<Compiled>) => void)[] = [];
  const fetchers = new Set<(files: number) => void>();
  const changes = new Set<() => void>();
  const builder: Builder = {
    circuitPdf: async () => new Uint8Array(),
    info: async (): Promise<TexInfo> => {
      infoAsked++;
      return { found: true, distribution: 'Tectonic 0.17.0', engine: 'tectonic', ready, installed: null, choice: 'auto' };
    },
    compile: () =>
      new Promise((resolve) =>
        finishes.push((done) =>
          resolve({ exit: 0, timed_out: false, log: '', output: '', pdf: '/cache/view.pdf', source: '/build/paper.tex', seconds: 1, bbl: null, engine: 'tectonic', diagnostics: '', not_fetched: null, fetched: 0, ...done }),
        ),
      ),
    readPdf: async () => new Uint8Array(),
    readSynctex: async () => new Uint8Array(),
    placePdf: async () => {},
    openMacTeXPage: async () => {},
    onFetching: (l) => (fetchers.add(l), () => void fetchers.delete(l)),
    onTexChanged: (l) => (changes.add(l), () => void changes.delete(l)),
  };
  return {
    builder,
    infoAsked: () => infoAsked,
    finish: (done: Partial<Compiled> = {}) => finishes.shift()!(done),
    running: () => finishes.length,
    fetch: (files: number) => fetchers.forEach((l) => l(files)),
    gotFiles: () => void (ready = true),
    changeTex: () => changes.forEach((l) => l()),
  };
}

const file: DocumentFile = { subscribe: () => () => {}, getStatus: () => ({ path: '/p/paper.tex', name: 'paper.tex' }), onDisk: () => true };
const snapshot = () => ({ text: 'One.\n', layout: { preambleEnd: 0, blocks: [{ id: 'b1', line: 1 }], endLine: 9 } });
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('the compiler with QuTeX’s own TeX', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('says it is getting TeX files through its first compile, with the note, then compiles without', async () => {
    const t = fakeTectonic();
    const compiler = new Compiler(t.builder, file);
    compiler.attach(snapshot);
    await flush();
    expect(compiler.getStatus().firstFetch).toBe(true);
    expect(compileState(compiler.getStatus()).text).toBe('Downloading…');
    t.fetch(64);
    expect(compiler.getStatus().fetching).toBe(64);
    t.gotFiles();
    const asked = t.infoAsked();
    t.finish();
    await flush();
    // It looks again, and has its files now.
    expect(t.infoAsked()).toBe(asked + 1);
    expect(compiler.getStatus().firstFetch).toBe(false);
    expect(compiler.getStatus().fetching).toBe(null);
    expect(compileState(compiler.getStatus()).text).toBe('PDF up to date');
    expect(texLine(compiler.getStatus())).toBe('XeLaTeX, Tectonic 0.17.0');
    expect(FIRST_FETCH).toMatch(/about 23 MB, once/);
    // The next compile says "Compiling…", and "Downloading…" only
    // once it fetches one.
    compiler.compileNow();
    await flush();
    expect(compileState(compiler.getStatus()).text).toBe('Compiling…');
    expect(compiler.getStatus().firstFetch).toBe(false);
    t.fetch(1);
    expect(compileState(compiler.getStatus()).text).toBe('Downloading…');
    t.finish({ fetched: 1 });
    await flush();
    expect(compileState(compiler.getStatus()).text).toBe('PDF up to date');
    // A fetch heard when nothing runs changes nothing.
    t.fetch(5);
    expect(compiler.getStatus().fetching).toBe(null);
  });

  it('says it could not get TeX files, naming them, without the errors they left', async () => {
    const t = fakeTectonic(true);
    const compiler = new Compiler(t.builder, file);
    compiler.attach(snapshot);
    await flush();
    t.finish({ exit: 1, pdf: null, not_fetched: ['siunitx.sty'], diagnostics: 'error: paper.tex:3: Undefined control sequence\n' });
    await flush();
    const s = compiler.getStatus();
    expect(s.errors).toEqual([]);
    expect(compileState(s)).toEqual({ kind: 'failed', text: 'Couldn’t get TeX files' });
    expect(s.failure).toBe(notFetchedLine(['siunitx.sty']));
    expect(s.pdf).toBe(null);
  });

  it('puts Tectonic’s errors on their blocks', async () => {
    const t = fakeTectonic(true);
    const compiler = new Compiler(t.builder, file);
    compiler.attach(snapshot);
    await flush();
    t.finish({ exit: 12, pdf: null, log: '! Undefined control sequence.\nl.1 \\foo\n', diagnostics: 'error: paper.tex:1: Undefined control sequence\n' });
    await flush();
    expect(compiler.getStatus().errors).toMatchObject([{ line: 1, message: 'Undefined control sequence.', where: { kind: 'block', id: 'b1' }, context: '\\foo' }]);
  });

  it('looks again and compiles when Settings picks another TeX', async () => {
    const t = fakeTectonic(true);
    const compiler = new Compiler(t.builder, file);
    compiler.attach(snapshot);
    await flush();
    t.finish();
    await flush();
    const asked = t.infoAsked();
    t.changeTex();
    await flush();
    expect(t.infoAsked()).toBe(asked + 1);
    expect(t.running()).toBe(1);
  });
});
