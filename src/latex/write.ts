// Writing a document back to a .tex file. An unedited block (one that still
// has its `source`) is written exactly as it was read, with exactly the text
// that stood before it; only edited blocks are written fresh from their data,
// in the LaTeX shown in docs/SPEC.md ("Blocks").

import type { Block, Inline, List, TexDocument } from './model.ts';
import { writeInline } from './inline.ts';
import { gapKind } from './read.ts';

const HEADING_COMMANDS = ['section', 'subsection', 'subsubsection'] as const;

function indent(text: string, nl: string, by = '  '): string {
  return text
    .split('\n')
    .map((l) => (l ? by + l : l))
    .join(nl);
}

function listLatex(list: List, nl: string): string {
  const env = list.style === 'bullet' ? 'itemize' : 'enumerate';
  const option = list.style === 'lettered' ? '[label=(\\alph*)]' : '';
  const items = list.items.map((item) => {
    const text = writeInline(item.content);
    const children = item.children ? nl + indent(listLatex(item.children, '\n'), nl) : '';
    return `  \\item${text ? ' ' + text : ''}${children}`;
  });
  return [`\\begin{${env}}${option}`, ...items, `\\end{${env}}`].join(nl);
}

const paragraphsLatex = (paragraphs: Inline[][], nl: string) => paragraphs.map(writeInline).join(nl + nl);

// The LaTeX a block writes from its data, with `nl` as its line break.
export function blockLatex(b: Block, nl = '\n'): string {
  switch (b.kind) {
    case 'title':
      return '\\maketitle';
    case 'abstract': {
      const body = b.paragraphs.length ? paragraphsLatex(b.paragraphs, nl) + nl : '';
      return `\\begin{abstract}${nl}${body}\\end{abstract}`;
    }
    case 'heading': {
      const label = b.label !== undefined ? `\\label{${b.label}}` : '';
      return `\\${HEADING_COMMANDS[b.level - 1]}${b.numbered ? '' : '*'}{${writeInline(b.content)}}${label}`;
    }
    case 'paragraph': {
      const text = writeInline(b.content);
      if (!b.runIn) return text;
      return `\\paragraph{${writeInline(b.runIn)}}${text ? ' ' + text : ''}`;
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
    case 'raw':
      return b.latex;
  }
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

// The whole file. Opening a file and writing it again without edits gives
// back the same text.
export function writeDocument(doc: TexDocument): string {
  let out = (doc.bom ? '﻿' : '') + (doc.preamble ?? '');
  doc.blocks.forEach((b, i) => {
    out += gapLatex(doc, i) + (b.source ?? blockLatex(b, doc.newline));
  });
  return out + doc.trailing + doc.end;
}
