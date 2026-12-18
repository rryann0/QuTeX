// Writing a document back to a .tex file. An unedited block (one that still
// has its `source`) is written exactly as it was read, with exactly the text
// that stood before it; only edited blocks are written fresh from their data,
// in the LaTeX shown in docs/SPEC.md ("Blocks").

import type { Block, Inline, List, TexDocument, TheoremData } from './model.ts';
import { asCommands, writeInline } from './inline.ts';
import { circuitLatex } from './circuit.ts';
import { histogramLatex } from './histogram.ts';
import { imageLatex } from './image.ts';
import { tableLatex } from './table.ts';
import { blochLatex } from './bloch.ts';
import { referencesLatex } from './references.ts';
import { gapKind } from './read.ts';
import { headLatex } from './theorem.ts';

const HEADING_COMMANDS = ['section', 'subsection', 'subsubsection'] as const;

function indent(text: string, nl: string, by = '  '): string {
  return text
    .split('\n')
    .map((l) => (l ? by + l : l))
    .join(nl);
}

// A comment at a block's end needs no line break of its own: one follows.
const ended = (text: string) => text.replace(/\r?\n$/, '');

function listLatex(list: List, nl: string): string {
  const env = list.style === 'bullet' ? 'itemize' : 'enumerate';
  const option = list.style === 'lettered' ? '[label=(\\alph*)]' : list.options !== undefined ? `[${list.options}]` : '';
  const items = list.items.map((item) => {
    const text = ended(writeInline(item.content, nl));
    const children = item.children ? nl + indent(listLatex(item.children, '\n'), nl) : '';
    return `  \\item${text ? ' ' + text : ''}${children}`;
  });
  return [`\\begin{${env}}${option}`, ...items, `\\end{${env}}`].join(nl);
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
      return `\\${HEADING_COMMANDS[b.level - 1]}${b.numbered ? '' : '*'}{${writeInline(b.content, nl)}}${label}`;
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
  // ends in the file, by character (Git sync's picks, part b).
  blocks: { id: string; line: number; from?: number; to?: number }[];
  endLine: number; // the line \end{document} is on; past the last line when there is none
  // The blocks inside each theorem (v0.5 step 3, for going from the PDF to
  // a block): the line each one's text starts on, and its theorem's id.
  inner?: { id: string; line: number; parent: string }[];
}

// May an edited block hold letters like ö typed as themselves? Not when the
// preamble sets an encoding other than UTF-8, nor in a file without one (a
// chapter another file \input's) that had none when it was read.
const typesLetters = (doc: TexDocument): boolean =>
  doc.preamble === null
    ? !!doc.letters
    : !/^[^%\n]*(?:\\UseRawInputEncoding|\\usepackage\s*\[(?!\s*utf8x?\s*\])[^\]]*\]\s*\{inputenc\})/m.test(doc.preamble);

export const emptyLayout = (): Layout => ({ preambleEnd: 0, blocks: [], endLine: 0, inner: [] });

// The whole file. Opening a file and writing it again without edits gives
// back the same text. Given `layout`, also fills in where each block is.
export function writeDocument(doc: TexDocument, layout?: Layout): string {
  let out = (doc.bom ? '﻿' : '') + (doc.preamble ?? '');
  const preambleEnd = out.length;
  const letters = typesLetters(doc);
  const fresh = (b: Block) => (letters || b.kind === 'raw' || b.kind === 'front' ? blockLatex(b, doc.newline) : asCommands(blockLatex(b, doc.newline)));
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
    // A theorem's own blocks, each found in its text in turn: written as
    // read when unedited, or as theoremLatex writes them.
    const inner: { id: string; parent: string; at: number }[] = [];
    doc.blocks.forEach((b, i) => {
      if (b.kind !== 'theorem') return;
      let from = starts[i];
      for (const own of b.blocks) {
        const text = own.source ?? fresh(own);
        const at = text ? out.indexOf(text, from) : -1;
        if (at === -1 || at + text.length > ends[i]) continue;
        inner.push({ id: own.id, parent: b.id, at });
        from = at + text.length;
      }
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
