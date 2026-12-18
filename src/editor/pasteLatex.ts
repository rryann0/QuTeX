// Pasted text with LaTeX in it is read as LaTeX (his pick, 2026-12-18):
// "$x$" becomes math, \textbf{…} bold, and \section{…} or \begin{align} the
// block it is. Prose with math in it keeps its other characters as they are:
// "50% of $x$", "$5 and $10".

import { Fragment, Node as PMNode, Slice } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { writeInline } from '../latex/inline.ts';
import { readDocument } from '../latex/read.ts';
import { blockJSON } from './convert.ts';
import { copiedSlice } from './copies.ts';

// $…$ as Pandoc reads it (no space inside the dollars, no digit after them,
// so "$5 and $10" is text), $$…$$, \(…\) and \[…\].
const MATH = /\$\$[^$]+\$\$|(?<![\\$])\$(?![\s$])(?:[^$\\]|\\[\s\S])*?(?<!\s)\$(?!\d)|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/g;
const COMMAND = /\\[A-Za-z]+\*?\s*[{[]|\\(maketitle|appendix|item)\b/;

// The LaTeX `text` is, or null when it is plain text.
export function latexIn(text: string): string | null {
  const outside = text.replace(MATH, '');
  if (COMMAND.test(outside)) return text;
  if (outside === text) return null;
  let out = '';
  let at = 0;
  const prose = (s: string) => writeInline([{ type: 'text', text: s, marks: [] }]);
  for (const m of text.matchAll(MATH)) {
    out += prose(text.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  return out + prose(text.slice(at));
}

export function pasteLatex(view: EditorView, text: string, note: ((text: string) => void) | null): boolean {
  const latex = latexIn(text);
  if (latex === null) return false;
  const { state } = view;
  const { $from, $to } = state.selection;
  const doc = readDocument(latex);
  const nodes = doc.blocks.map((b) => PMNode.fromJSON(state.schema, blockJSON(b)));
  if (!nodes.length) return false;
  const first = nodes[0].type.name === 'paragraph';
  let slice: Slice;
  if (nodes.length === 1 && first) {
    // Words in a line, with the spaces around them, which a paragraph drops.
    const words = [/^[ \t]/.test(text) ? [state.schema.text(' ')] : [], nodes[0].content, /[ \t]$/.test(text) ? [state.schema.text(' ')] : []];
    slice = new Slice(Fragment.from(words.flatMap((w) => (w instanceof Fragment ? w.content : w))), 0, 0);
  } else {
    // Blocks go where blocks can: not in a caption, a heading or a list.
    const holder = $from.depth === 0 ? state.doc : $from.node(-1);
    if (($from.depth > 0 && ($from.parent.type.name !== 'paragraph' || !$from.sameParent($to))) || !holder.type.validContent(Fragment.from(nodes))) return false;
    slice = new Slice(Fragment.from(nodes), first ? 1 : 0, nodes[nodes.length - 1].type.name === 'paragraph' ? 1 : 0);
  }
  const tr = state.tr.replaceSelection(copiedSlice(state, slice));
  // After what was pasted: text leaves the cursor there itself.
  if (nodes[nodes.length - 1].isAtom) tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map($to.pos)), 1));
  view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
  if (doc.preamble !== null) note?.('Pasted the document’s text. Its preamble was left out.');
  return true;
}
