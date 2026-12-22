// Writing a document back to a .tex file. An unedited block (one that still
// has its `source`) is written exactly as it was read, with exactly the text
// that stood before it; only edited blocks are written fresh from their data,
// in the LaTeX shown in docs/SPEC.md ("Blocks").

import { innerBlocks } from './model.ts';
import type { Block, Inline, List, TexDocument, TheoremData } from './model.ts';
import { asCommands, withEdges, writeInline } from './inline.ts';
import { circuitLatex } from './circuit.ts';
import { histogramLatex } from './histogram.ts';
import { imageLatex } from './image.ts';
import { FILE_IN, tableLatex } from './table.ts';
import { blochLatex } from './bloch.ts';
import { referencesLatex } from './references.ts';
import { gapKind } from './read.ts';
import { headLatex } from './theorem.ts';
import { listEnv } from './listLabel.ts';
import { placeNotes } from './noteForms.ts';
import { revtexOf } from './cites.ts';

const HEADING_COMMANDS = ['section', 'subsection', 'subsubsection'] as const;

function indent(text: string, nl: string, by = '  '): string {
  return text
    .split('\n')
    .map((l) => (l ? by + l : l))
    .join(nl);
}

// A comment at a block's end needs no line break of its own: one follows.
const ended = (text: string) => text.replace(/\r?\n$/, '');

// A list, its lines after the first going in by `by`. Raw LaTeX in it is
// written as it is, its spaces included (it may hold a verbatim).
function listLatex(list: List, nl: string, by = ''): string {
  const env = list.env ?? listEnv(list.style);
  const option = list.style === 'lettered' ? '[label=(\\alph*)]' : list.options !== undefined ? `[${list.options}]` : '';
  const into = `${by}  `;
  const items = list.items.map((item) => {
    const text = ended(writeInline(item.content, nl));
    let out = `${into}\\item${item.label !== undefined ? `[${item.label}]` : ''}`;
    // Text that starts with [ would be read as the item's label.
    if (text) out += `${item.label === undefined && text.startsWith('[') ? '{}' : ' '}${text}`;
    (item.blocks ?? []).forEach((b, i) => {
      const first = i === 0 && !text;
      const asRead = b.sourceBefore && (first || gapKind(b.sourceBefore, false) === b.before) ? b.sourceBefore : null;
      out += asRead ?? (first ? ' ' : b.before === 'join' ? nl : nl + nl);
      if (b.source === undefined && b.kind !== 'raw' && out.endsWith('\n')) out += into;
      out += b.source ?? (b.kind === 'raw' ? b.latex : b.kind === 'list' ? listLatex(b.list, nl, into) : indent(blockLatex(b, '\n'), nl, into).slice(into.length));
    });
    return out;
  });
  return [`\\begin{${env}}${option}`, ...items, `${by}\\end{${env}}`].join(nl);
}

const paragraphsLatex = (paragraphs: Inline[][], nl: string) => paragraphs.map((p) => ended(writeInline(p, nl))).join(nl + nl);

// The LaTeX a block writes from its data, with `nl` as its line break.
export function blockLatex(b: Block, nl = '\n'): string {
  switch (b.kind) {
    case 'title':
      return '\\maketitle';
    case 'front':
      return b.latex;
    case 'abstract': {
      const body = b.paragraphs.length ? paragraphsLatex(b.paragraphs, nl) + nl : '';
      const env = b.env ?? 'abstract';
      return `\\begin{${env}}${nl}${body}\\end{${env}}`;
    }
    case 'heading': {
      const label = b.label !== undefined ? `\\label{${b.label}}` : '';
      const title = withEdges(writeInline(b.content, nl), b.edges);
      const command = `\\${HEADING_COMMANDS[b.level - 1]}${b.numbered ? '' : '*'}`;
      return b.labelIn && label ? `${command}{${title}${label}${b.labelIn.after ? ' ' : ''}}` : `${command}{${title}}${label}`;
    }
    case 'paragraph': {
      const text = ended(writeInline(b.content, nl));
      if (!b.runIn) return text;
      return `\\paragraph{${writeInline(b.runIn, nl)}}${text ? ' ' + text : ''}`;
    }
    case 'equation': {
      const env = b.env + (b.numbered ? '' : '*');
      const lines = [`\\begin{${env}}`];
      if (b.latex) lines.push(indent(b.latex, nl));
      if (b.label !== undefined) lines.push(`  \\label{${b.label}}`);
      lines.push(`\\end{${env}}`);
      return lines.join(nl);
    }
    case 'list':
      return listLatex(b.list, nl);
    case 'circuit':
      return circuitLatex(b, nl);
    case 'histogram':
      return histogramLatex(b, nl);
    case 'image':
      return imageLatex(b, nl);
    case 'bloch':
      return blochLatex(b, nl);
    case 'references':
      return referencesLatex(b, nl);
    case 'theorem':
      return theoremLatex(b, nl);
    case 'table':
      return tableLatex(b, nl);
    case 'raw':
    case 'file':
      return b.latex;
  }
}

// A theorem written fresh: its \begin line, then its blocks, each unedited
// one as it was read with the text that stood before it, then \end. The
// note and label go on the \begin line, as most papers put them.
function theoremLatex(b: TheoremData, nl: string): string {
  let out = headLatex(b.env, b.note, b.label);
  b.blocks.forEach((inner, i) => {
    if (inner.sourceBefore !== undefined && (i === 0 || gapKind(inner.sourceBefore, false) === inner.before)) out += inner.sourceBefore;
    else out += i === 0 || inner.before === 'join' ? nl : nl + nl;
    out += inner.source ?? blockLatex(inner, nl);
  });
  out += b.trailing ?? nl;
  return `${out}\\end{${b.env}}`;
}

// The text before block `index`: as read, while it still says the same thing
// about how the block joins the one above; otherwise fresh.
function gapLatex(doc: TexDocument, index: number): string {
  const b = doc.blocks[index];
  const firstInFragment = index === 0 && doc.preamble === null;
  if (b.sourceBefore !== undefined && gapKind(b.sourceBefore, firstInFragment) === b.before) return b.sourceBefore;
  if (firstInFragment) return '';
  return b.before === 'paragraph' ? doc.newline + doc.newline : doc.newline;
}

// Where things sit in the written file, by line (the first line is 1), so
// TeX's errors can be put on their blocks (src/compile/place.ts).
export interface Layout {
  preambleEnd: number; // the line \begin{document} is on; 0 when there is no preamble
  // The line each block's text starts on, and where its text starts and
  // ends in the file, by character (Git sync's picks, part b). `file`: the
  // file it is in, when the document brings that one in (inputs.ts).
  blocks: { id: string; line: number; from?: number; to?: number; file?: string }[];
  endLine: number; // the line \end{document} is on; past the last line when there is none
  // The blocks inside each theorem and list (v0.5 step 3, for going from the
  // PDF to a block): the line each one's text starts on, and the id of the
  // document's block they are in.
  inner?: { id: string; line: number; parent: string }[];
  // With files brought in, the lines above count as if each file's text stood
  // where its \input is; these say where a run of a file's own lines is in
  // that count (line + add). No `file`: the document's own.
  // `at`: a file a table has its rows in, all of it at the table's line.
  runs?: { file?: string; from: number; to: number; add: number; at?: number }[];
}

// What sets a document's commands: its preamble, or for a chapter opened by
// itself its main document's, and for one of the subfiles package both.
export const preambleOf = (doc: TexDocument): string | undefined => (doc.within === undefined ? (doc.preamble ?? undefined) : `${doc.within}\n${doc.preamble ?? ''}`);

// May an edited block hold letters like ö typed as themselves? Not when the
// preamble sets an encoding other than UTF-8 (for a chapter another file
// \input's, that file's preamble), nor in a chapter whose main file isn't
// known and that had none when it was read.
export const typesLetters = (doc: TexDocument): boolean =>
  (doc.preamble === null && !!doc.letters) ||
  (preambleOf(doc) !== undefined && !/^[^%\n]*(?:\\UseRawInputEncoding|\\usepackage\s*\[(?!\s*utf8x?\s*\])[^\]]*\]\s*\{inputenc\})/m.test(preambleOf(doc)!));

export const emptyLayout = (): Layout => ({ preambleEnd: 0, blocks: [], endLine: 0, inner: [] });

// Where LaTeX needs a footnote written in a form of its own (noteForms.ts).
const NOTED = new Set<Block['kind']>(['heading', 'circuit', 'histogram', 'image', 'bloch', 'table']);

// A block of the document's own, written from its data. A table whose tabular
// is in a file of its own has that file's text in it, between FILE_IN's marks.
function freshLatex(b: Block, doc: TexDocument): string {
  const raw = b.kind === 'table' && b.file ? tableLatex(b, doc.newline, true) : blockLatex(b, doc.newline);
  const latex = typesLetters(doc) || b.kind === 'raw' || b.kind === 'front' ? raw : asCommands(raw);
  return NOTED.has(b.kind) && latex.includes('\\footnote{') ? placeNotes(latex, revtexOf(preambleOf(doc) || null) !== null, doc.newline) : latex;
}

// Such a table's two parts: what the document has, its file's line in the
// tabular's place, and the tabular.
const IN_FILE = new RegExp(`${FILE_IN.start}([^]*)${FILE_IN.end}`);
const ownPart = (b: Block, latex: string) => (b.kind === 'table' && b.file ? latex.replace(IN_FILE, () => b.file!.line) : latex);
export const filePart = (b: Block, doc: TexDocument): string => IN_FILE.exec(freshLatex(b, doc))![1];

// The whole file. Opening a file and writing it again without edits gives
// back the same text. Given `layout`, also fills in where each block is.
export function writeDocument(doc: TexDocument, layout?: Layout): string {
  let out = (doc.bom ? '﻿' : '') + (doc.preamble ?? '');
  const preambleEnd = out.length;
  const fresh = (b: Block) => ownPart(b, freshLatex(b, doc));
  const starts: number[] = [];
  const ends: number[] = [];
  doc.blocks.forEach((b, i) => {
    out += gapLatex(doc, i);
    starts.push(out.length);
    out += b.source ?? fresh(b);
    ends.push(out.length);
  });
  out += doc.trailing;
  const endAt = out.length;
  out += doc.end;
  if (layout) {
    // A theorem's own blocks, and those in a list's items, each found in its text in turn: written as
    // read when unedited, or as theoremLatex writes them.
    const inner: { id: string; parent: string; at: number }[] = [];
    doc.blocks.forEach((b, i) => {
      const find = (block: Block, start: number) => {
        let from = start;
        for (const own of innerBlocks(block)) {
          // One written fresh into a list is indented there: its first line.
          const whole = own.source ?? fresh(own);
          const text = block.kind === 'list' && own.source === undefined ? whole.split(/\r?\n/)[0] : whole;
          const at = text ? out.indexOf(text, from) : -1;
          if (at === -1 || at + text.length > ends[i]) continue;
          inner.push({ id: own.id, parent: b.id, at });
          find(own, at);
          from = at + text.length;
        }
      };
      find(b, starts[i]);
    });
    // One walk through the text, counting line breaks up to each offset in turn.
    let line = 1;
    let pos = 0;
    const lineAt = (at: number) => {
      for (let nl = out.indexOf('\n', pos); nl !== -1 && nl < at; nl = out.indexOf('\n', pos)) {
        line++;
        pos = nl + 1;
      }
      return line;
    };
    layout.preambleEnd = doc.preamble ? lineAt(preambleEnd - 1) : 0;
    const lines = new Map<number, number>();
    for (const at of [...starts, ...inner.map((b) => b.at)].sort((a, b) => a - b)) lines.set(at, lineAt(at));
    layout.blocks = doc.blocks.map((b, i) => ({ id: b.id, line: lines.get(starts[i])!, from: starts[i], to: ends[i] }));
    layout.inner = inner.map((b) => ({ id: b.id, parent: b.parent, line: lines.get(b.at)! }));
    layout.endLine = doc.end ? lineAt(endAt) : lineAt(out.length) + 1;
  }
  return out;
}
