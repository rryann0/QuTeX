// The files a document brings in with \input and \include, shown in its page
// (docs/SPEC.md, "Files a document brings in"; v0.5 step 7).
//
// The document and its files go between the disk and the window as one text
// (`pack`), so saving, recovery copies and noticing another app's change work
// on all of them at once; a document that brings in none is its own text.
// A file whose \input stands on a line of its own, outside any environment,
// is read into blocks between two edges (model.ts, FileEdge); `writeAll`
// takes them apart again, so each file is written byte for byte where it
// wasn't edited.

import type { Block, TexDocument } from './model.ts';
import { newId } from './model.ts';
import { INPUT_LINE, readDocument } from './read.ts';
import { emptyLayout, typesLetters, writeDocument } from './write.ts';
import type { Layout } from './write.ts';

export interface FileText {
  path: string; // from the document's folder: sections/intro.tex
  text: string;
}
export interface Pack {
  main: string;
  files: FileText[];
}

export const pack = ({ main, files }: Pack): string =>
  files.length ? `\0${JSON.stringify([main, ...[...files].sort((a, b) => (a.path < b.path ? -1 : 1)).map((f) => [f.path, f.text])])}` : main;

export function unpack(text: string): Pack {
  if (!text.startsWith('\0[')) return { main: text, files: [] };
  try {
    const [main, ...files] = JSON.parse(text.slice(1)) as [string, ...[string, string][]];
    return { main, files: files.map(([path, t]) => ({ path, text: t })) };
  } catch {
    return { main: text, files: [] };
  }
}

// The document's own text.
export const mainText = (text: string) => unpack(text).main;

// The files that differ between two packed texts, the document's own as null.
export function changedFiles(before: string, after: string): (string | null)[] {
  const a = unpack(before);
  const b = unpack(after);
  const texts = new Map(a.files.map((f) => [f.path, f.text]));
  const changed = b.files.filter((f) => texts.get(f.path) !== f.text).map((f) => f.path);
  const gone = a.files.filter((f) => !b.files.some((x) => x.path === f.path)).map((f) => f.path);
  return [...(a.main === b.main ? [] : [null]), ...changed, ...gone];
}

// The file a name in \input means, from the document's folder, or null for
// one the app leaves alone: outside that folder, or not a .tex (a .bbl, a
// .tikz). TeX looks from the document's folder whichever file says \input.
export function inputPath(name: string): string | null {
  const n = name.trim().replace(/^(?:\.\/+)+/, '');
  if (!n || /^\/|["\\#%~$]|(?:^|\/)\.\.?(?:\/|$)|\/\/|\/$/.test(n)) return null;
  if (n.endsWith('.tex')) return n;
  return /\.[A-Za-z][A-Za-z0-9]{0,4}$/.test(n) ? null : `${n}.tex`;
}

const COMMENT_OR = String.raw`(?<!\\)(?:\\\\)*%.*|`;
const INPUTS = new RegExp(`${COMMENT_OR}\\\\(?:input|include)\\s*\\{([^{}]*)\\}`, 'g');
const PACKAGES = new RegExp(`${COMMENT_OR}\\\\(?:usepackage|RequirePackage)\\s*(?:\\[[^\\]]*\\])?\\s*\\{([^{}]*)\\}`, 'g');

const stys = (names: string) =>
  names
    .split(',')
    .map((n) => n.trim())
    .filter((n) => /^[\w-]+(?:\/[\w-]+)*$/.test(n))
    .map((n) => `${n}.sty`);

// The files `text` may bring in: .tex files, and a .sty beside the document.
export const inputsOf = (text: string): string[] => [...new Set([...text.matchAll(INPUTS)].flatMap((m) => (m[1] === undefined ? [] : (inputPath(m[1]) ?? []))))];
export const packagesOf = (text: string): string[] => [...new Set([...text.matchAll(PACKAGES)].flatMap((m) => stys(m[1] ?? '')))];

// The preamble with the text of its own files in it, for what they define:
// theorem kinds and the paper's commands. Never written.
export function wholePreamble(preamble: string | null, files: FileText[] = []): string | null {
  if (preamble === null || !files.length) return preamble;
  const left = new Map(files.map((f) => [f.path, f.text]));
  const take = (path: string | null): string | null => {
    const text = path === null ? undefined : left.get(path);
    if (text === undefined) return null;
    left.delete(path!);
    return expand(text);
  };
  const expand = (s: string): string =>
    s
      .replace(INPUTS, (all, name?: string) => (name === undefined ? all : (take(inputPath(name)) ?? all)))
      .replace(PACKAGES, (all, names?: string) => [all, ...stys(names ?? '').flatMap((p) => take(p) ?? [])].join('\n'));
  return expand(preamble);
}

const beginDocument = /^[^%\n]*\\begin\{document\}/m;

// Reads a packed text into one document, each file's blocks in its place.
export function readAll(text: string): TexDocument {
  const { main, files } = unpack(text);
  if (!files.length) return readDocument(main);
  const begin = beginDocument.exec(main);
  const whole = begin ? wholePreamble(main.slice(0, begin.index), files)! : undefined;
  const known = new Map<string, NonNullable<TexDocument['files']>[number]>(files.map((f) => [f.path, { ...f }]));
  const spread = (blocks: Block[]): Block[] =>
    blocks.flatMap((b) => {
      const name = b.kind === 'raw' ? INPUT_LINE.exec(b.latex)?.[1] : undefined;
      const path = name === undefined ? null : inputPath(name);
      const file = path === null ? undefined : known.get(path);
      // One brought in twice is shown the first time only: an edit in one
      // place would have to change the other.
      if (b.kind !== 'raw' || !file || file.shown) return b;
      const doc = readDocument(file.text, whole);
      if (doc.preamble !== null || !doc.blocks.length) return b;
      file.shown = { ...doc, blocks: [] };
      const edge = { kind: 'file', path: file.path } as const;
      return [{ ...b, ...edge, edge: 'start' }, ...spread(doc.blocks), { id: newId(), before: 'join', ...edge, edge: 'end', latex: '' }] as Block[];
    });
  const doc = readDocument(main, whole);
  return { ...doc, blocks: spread(doc.blocks), files: [...known.values()] };
}

interface Cut {
  path: string;
  end: string; // the end edge's id
  blocks: Block[];
}

// The blocks of one file, those of the files it brings in taken out into
// `cuts` by their start edge's id. An edge without its other half (the
// editor doesn't make one) keeps the blocks where they are.
function cutFiles(blocks: Block[], cuts: Map<string, Cut>): Block[] {
  const out: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.kind !== 'file') {
      out.push(b);
      continue;
    }
    if (b.edge === 'end') continue;
    out.push(b);
    const end = blocks.findIndex((x, j) => j > i && x.kind === 'file' && x.edge === 'end' && x.path === b.path);
    if (end < 0) continue;
    cuts.set(b.id, { path: b.path, end: blocks[end].id, blocks: cutFiles(blocks.slice(i + 1, end), cuts) });
    i = end;
  }
  return out;
}

// The document and its files as one packed text. A file whose edges are gone
// from the page is left out, so nothing is written to it. Given `layout`,
// also where each block is.
export function writeAll(doc: TexDocument, layout?: Layout): string {
  if (!doc.files?.length) return writeDocument(doc, layout);
  const cuts = new Map<string, Cut>();
  const blocks = cutFiles(doc.blocks, cuts);
  const texts = doc.files.filter((f) => !f.shown).map(({ path, text }) => ({ path, text }));
  const letters = typesLetters(doc);
  const runs: NonNullable<Layout['runs']> = [];
  // Writes one file; `start` is the count of lines above it. Returns its text,
  // and how many lines it takes with the files in it.
  const write = (part: TexDocument, file: string | undefined, start: number): { text: string; lines: number } => {
    const own = layout && emptyLayout();
    const text = writeDocument(part, own);
    const where = file === undefined ? {} : { file };
    let add = start;
    let from = 1;
    part.blocks.forEach((b, i) => {
      const at = own?.blocks[i].line ?? 0;
      if (layout && own) {
        layout.blocks.push({ ...own.blocks[i], ...where, line: at + add });
        for (const x of own.inner!) if (x.parent === b.id) layout.inner!.push({ ...x, line: x.line + add });
      }
      const cut = cuts.get(b.id);
      const shown = cut && doc.files!.find((f) => f.path === cut.path)?.shown;
      if (!cut || !shown) return;
      runs.push({ ...where, from, to: at, add });
      const done = write({ ...shown, letters: letters || shown.letters, blocks: cut.blocks }, cut.path, at + add);
      texts.push({ path: cut.path, text: done.text });
      // Its last line, then one for its end edge.
      add += done.lines + 1;
      from = at + 1;
      layout?.blocks.push({ id: cut.end, line: at + add, ...where });
    });
    runs.push({ ...where, from, to: Number.MAX_SAFE_INTEGER, add });
    const last = own?.endLine ?? 0;
    if (layout && own && file === undefined) Object.assign(layout, { preambleEnd: own.preambleEnd, endLine: last + add, runs });
    return { text, lines: last - 1 + add - start };
  };
  if (layout) Object.assign(layout, emptyLayout());
  return pack({ main: write({ ...doc, blocks }, undefined, 0).text, files: texts });
}

// A line of the document's own text, or of one of its files', in the count a
// layout uses (write.ts, Layout.runs); null for a file not shown in the page.
export function lineIn(layout: Layout, line: number, file?: string): number | null {
  const run = layout.runs?.find((r) => r.file === file && line >= r.from && line <= r.to);
  return run ? line + run.add : file === undefined ? line : null;
}
