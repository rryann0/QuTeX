// The files a document brings in with \input and \include, shown in its page
// (docs/SPEC.md, "Files a document brings in"; v0.5 step 7).
//
// The document and its files go between the disk and the window as one text
// (`pack`), so saving, recovery copies and noticing another app's change work
// on all of them at once; a document that brings in none is its own text.
// A file whose \input stands on a line of its own, outside any environment,
// is read into blocks between two edges (model.ts, FileEdge), as is a chapter
// of the subfiles package (\subfile), its own preamble and end kept as they
// are; a table's tabular in a file of its own is read into its table.
// `writeAll` takes them apart again, so each file is written byte for byte
// where it wasn't edited.

import type { Block, TexDocument } from './model.ts';
import { newId } from './model.ts';
import { INPUT_LINE, readDocument } from './read.ts';
import { emptyLayout, filePart, preambleOf, typesLetters, writeDocument } from './write.ts';
import type { Layout } from './write.ts';
import { FILE_IN } from './table.ts';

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

// `mine` and `theirs`, both changed since `base`, as one: each file as the side
// that changed it has it. null when a file was changed on both.
export function bothChanged(base: string, mine: string, theirs: string): string | null {
  const texts = (packed: string) => {
    const { main, files } = unpack(packed);
    return new Map([['', main], ...files.map((f) => [f.path, f.text] as const)]);
  };
  const [was, here, there] = [texts(base), texts(mine), texts(theirs)];
  const out = new Map(there);
  for (const [path, text] of here) {
    if (text === was.get(path) || text === there.get(path)) continue;
    if (there.get(path) !== was.get(path)) return null;
    out.set(path, text);
  }
  const main = out.get('')!;
  out.delete('');
  return pack({ main, files: [...out].map(([path, text]) => ({ path, text })) });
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

// Does the page hold nothing the disk doesn't? Files it no longer shows
// aren't a change of their own: the line that brought one in says that.
export function saved(page: string, disk: string | null): boolean {
  if (page === disk || disk === null) return page === disk;
  const [a, b] = [unpack(page), unpack(disk)];
  return a.main === b.main && a.files.every((f) => b.files.some((x) => x.path === f.path && x.text === f.text));
}

const COMMENT_OR = String.raw`(?<!\\)(?:\\\\)*%.*|`;
const INPUTS = new RegExp(`${COMMENT_OR}\\\\(?:input|include|subfile|subfileinclude)\\s*\\{([^{}]*)\\}`, 'g');
const PACKAGES = new RegExp(`${COMMENT_OR}\\\\(?:usepackage|RequirePackage)\\s*(?:\\[[^\\]]*\\])?\\s*\\{([^{}]*)\\}`, 'g');

const stys = (names: string) =>
  names
    .split(',')
    .map((n) => n.trim())
    .filter((n) => /^[\w-]+(?:\/[\w-]+)*$/.test(n))
    .map((n) => `${n}.sty`);

// The files `text` may bring in: .tex files, and a .sty beside the document.
// `folder`: where TeX looks first, before the document's own (folderFor).
export const inputsOf = (text: string, folder = ''): string[] => {
  const names = [...text.matchAll(INPUTS)].flatMap((m) => (m[1] === undefined ? [] : (inputPath(m[1]) ?? [])));
  return [...new Set(names.flatMap((p) => (folder ? [folder + p, p] : [p])))];
};
// A chapter of the subfiles package has the files and pictures it names in
// its own folder, and so have the files it brings in.
export const folderFor = (path: string, text: string, within = ''): string => (isSubfile(text) ? path.slice(0, path.lastIndexOf('/') + 1) : within);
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

// All that counts as a document's preamble: for a chapter opened by itself
// its main document's, and for one of the subfiles package both.
export function definedBy(doc: Pick<TexDocument, 'within' | 'files'>, preamble: string | null): string | null {
  const own = wholePreamble(preamble, doc.files);
  return doc.within === undefined ? own : own === null ? doc.within : `${doc.within}\n${own}`;
}

const beginDocument = /^[^%\n]*\\begin\{document\}/m;

// A whole document's preamble; null for a chapter.
export function preambleIn(text: string): string | null {
  const begin = beginDocument.exec(text);
  return begin && text.slice(0, begin.index);
}

// The main file a document of the subfiles package names:
// \documentclass[../main.tex]{subfiles}.
const subfileOf = (text: string) => /^[^%\n]*\\documentclass\s*\[([^\]]*)\]\s*\{subfiles\}/m.exec(text)?.[1].trim() || null;
export const isSubfile = (text: string): boolean => subfileOf(text) !== null;

// The file a chapter at `path` names as its main one: by its class, or as
// TeXShop and others read it, a comment "% !TEX root = ../main.tex" in its
// first lines.
export function rootNamed(path: string, text: string): string | null {
  const name = subfileOf(text)?.replace(/(?<!\.tex)$/, '.tex') ?? /^[ \t]*%+[ \t]*![ \t]*T[eE]X[ \t]+root[ \t]*=[ \t]*(.+?)[ \t]*$/m.exec(text.split('\n', 20).join('\n').replaceAll('\r', ''))?.[1];
  if (!name) return null;
  const at = name.startsWith('/') ? [] : path.split('/').slice(0, -1);
  for (const part of name.split('/')) {
    if (part === '..') at.pop();
    else if (part !== '.') at.push(part);
  }
  return at.join('/');
}

type Known = Map<string, NonNullable<TexDocument['files']>[number]>;

const named = (name: string, known: Known, folder: string) => {
  const path = inputPath(name);
  return path === null ? undefined : ((folder ? known.get(folder + path) : undefined) ?? known.get(path));
};

// Block `i` as a table with the rows of the file it brings in, when it is one
// whose tabular is all that file has; and how many blocks it was (its
// footnotes' texts come after it, noteForms.ts).
function withRows(blocks: Block[], i: number, known: Known, whole: string | undefined, folder: string): { block: Block; blocks: number } | null {
  const b = blocks[i];
  if (b.kind !== 'raw' || !/^\s*\\begin\{table\*?\}/.test(b.latex)) return null;
  const line = [...b.latex.matchAll(INPUTS)].find((m) => m[1] !== undefined);
  const file = line && named(line[1], known, folder);
  if (!file || file.shown || file.table !== undefined) return null;
  const read = b.latex.replace(line[0], () => FILE_IN.start + file.path + FILE_IN.mid + line[0] + FILE_IN.mid + file.text + FILE_IN.end);
  const next = blocks[i + 1];
  const notes = next?.kind === 'raw' && next.latex.includes('\\footnotetext') ? (next.sourceBefore ?? '\n') + next.latex : '';
  for (const more of notes ? [notes, ''] : ['']) {
    const [table, ...others] = readDocument(read + more, whole).blocks;
    if (table?.kind !== 'table' || !table.file || others.length) continue;
    file.table = ''; // once it is in the document: rowsAsRead
    const source = b.source === undefined ? undefined : b.source + more;
    return { block: { ...table, id: b.id, before: b.before, source, sourceBefore: b.sourceBefore }, blocks: more ? 2 : 1 };
  }
  return null;
}

// Notes what each table's own file has as it would be written now, to tell
// when its rows have changed.
function rowsAsRead(doc: TexDocument, blocks = doc.blocks): void {
  for (const b of blocks) {
    const file = b.kind === 'table' && b.file && doc.files?.find((f) => f.path === b.file!.path);
    if (file) file.table = filePart(b, doc);
  }
}

// `blocks` with each line that brings in one of the `known` files turned into
// that file's blocks between its edges. `whole`: what the preamble defines;
// `folder`: where their files are looked for first.
function spread(blocks: Block[], known: Known, whole: string | undefined, folder = ''): Block[] {
  let after = 0; // the blocks a table before them took in
  return blocks.flatMap((b, i) => {
    if (i < after) return [];
    const table = withRows(blocks, i, known, whole, folder);
    if (table) {
      after = i + table.blocks;
      return table.block;
    }
    const name = b.kind === 'raw' ? INPUT_LINE.exec(b.latex)?.[1] : undefined;
    const file = name === undefined ? undefined : named(name, known, folder);
    // One brought in twice is shown the first time only: an edit in one
    // place would have to change the other.
    if (b.kind !== 'raw' || !file || file.shown) return b;
    const doc = readDocument(file.text, whole);
    if (doc.preamble !== null && !(isSubfile(file.text) && /^\s*\\subfile/.test(b.latex))) return b;
    file.shown = { ...doc, blocks: [] };
    const edge = { kind: 'file', path: file.path } as const;
    // An empty one has a line to type on, which isn't written.
    const inside: Block[] = doc.blocks.length ? spread(doc.blocks, known, whole, folderFor(file.path, file.text, folder)) : [{ id: newId(), before: 'paragraph', kind: 'paragraph', content: [], source: '', sourceBefore: '' }];
    return [{ ...b, ...edge, edge: 'start' }, ...inside, { id: newId(), before: 'join', ...edge, edge: 'end', latex: '' }] as Block[];
  });
}

// The names of the files raw LaTeX brings in: on a line of its own, or on
// several of a block, the rest of which reads as blocks around them.
export function namesOn(latex: string): string[] {
  const one = INPUT_LINE.exec(latex);
  if (one && !latex.trim().includes('\n')) return [one[1]];
  if (!/\\(?:input|include|subfile|subfileinclude)\b/.test(latex)) return [];
  return readDocument(latex).blocks.flatMap((b) => (b.kind === 'raw' ? (INPUT_LINE.exec(b.latex)?.[1] ?? []) : []));
}

// What raw LaTeX typed in the page brings in: each file's blocks between its
// edges, the document taking the files in, and a block for each other part of
// it, as opening the document again would read it. `files`: those files and
// the ones they bring in; `shown`: the paths in the page now; `folder`: where
// its names are looked for first. null when it stays as it is.
export function bringIn(doc: TexDocument, line: Block, files: FileText[], shown: Set<string>, preamble: string | null, folder = ''): Block[] | null {
  const known: Known = new Map((doc.files ?? []).map((f) => [f.path, f]));
  for (const f of files) if (!shown.has(f.path)) known.set(f.path, { ...f });
  const whole = definedBy({ ...doc, files: [...known.values()] }, preamble) ?? undefined;
  const parts = line.kind === 'raw' ? readDocument(line.latex, whole).blocks : [];
  const blocks = spread(parts.length > 1 ? [{ ...parts[0], id: line.id, before: line.before, sourceBefore: undefined } as Block, ...parts.slice(1)] : [line], known, whole, folder);
  if (blocks.length < 2) return null;
  doc.files = [...known.values()];
  rowsAsRead(doc, blocks);
  return blocks;
}

// Reads a packed text into one document, each file's blocks in its place.
// `mainPreamble`: for a chapter or subfile opened by itself, its document's.
export function readAll(text: string, mainPreamble?: string): TexDocument {
  const { main, files } = unpack(text);
  const own = preambleIn(main);
  const within = own === null || isSubfile(main) ? mainPreamble : undefined;
  const whole = files.length || within !== undefined ? (definedBy({ within, files }, own) ?? undefined) : undefined;
  const doc = { ...readDocument(main, whole), ...(within !== undefined && { within }) };
  if (!files.length) return doc;
  const known: Known = new Map(files.map((f) => [f.path, { ...f }]));
  const all = { ...doc, blocks: spread(doc.blocks, known, whole, folderFor('', main)), files: [...known.values()] };
  rowsAsRead(all);
  return all;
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
  const within = preambleOf(doc);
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
      if (b.kind === 'table' && b.file) runs.push({ file: b.file.path, from: 1, to: Number.MAX_SAFE_INTEGER, add: 0, at: at + add });
      const cut = cuts.get(b.id);
      const shown = cut && doc.files!.find((f) => f.path === cut.path)?.shown;
      if (!cut || !shown) return;
      runs.push({ ...where, from, to: at, add });
      const done = write({ ...shown, letters: letters || shown.letters, within, blocks: cut.blocks }, cut.path, at + add);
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
  const { text: main } = write({ ...doc, blocks }, undefined, 0);
  for (const b of doc.blocks) {
    const file = b.kind === 'table' && b.file && doc.files.find((f) => f.path === b.file!.path);
    const text = file && texts.find((f) => f.path === file.path);
    const rows = text && filePart(b, doc);
    if (b.kind === 'table' && text && rows !== file.table) text.text = b.file!.before + rows + b.file!.after;
  }
  return pack({ main, files: texts });
}

// A line of the document's own text, or of one of its files', in the count a
// layout uses (write.ts, Layout.runs); null for a file not shown in the page.
export function lineIn(layout: Layout, line: number, file?: string): number | null {
  const run = layout.runs?.find((r) => r.file === file && line >= r.from && line <= r.to);
  return run ? (run.at ?? line + run.add) : file === undefined ? line : null;
}
