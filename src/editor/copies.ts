// What a copy of a block can't share with the block it was copied from, when
// both are in the document: its label, the name on a figure's marker lines,
// the file a Bloch sphere is drawn into, and the one a table has its rows in. For Duplicate in the block menu
// and for pasting.

import { Fragment, Slice } from '@tiptap/pm/model';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';
import { labelFor } from '../circuit/paste.ts';
import { takenFigures } from './bloch.ts';
import { takenLabels } from './circuits.ts';

// The files copied spheres were given, until each is found free in the folder
// (views/blochDrawing.ts): another document's may have the name.
export const namedByCopy = new Set<string>();

const LABELS = /[ \t]*\\label\{([^{}]*)\}/g;

function copyOf(node: PMNode, labels: Set<string>, files: Set<string>): PMNode {
  if (node.isText) return node;
  const a = node.attrs;
  const next: Record<string, unknown> = { ...a };
  // A circuit, histogram or Bloch sphere gets a name of its own, as a new one
  // does; any other block goes without a label.
  if (typeof a.marker === 'string' && labels.has(a.marker)) {
    const name = labelFor(a.marker.replace(/^fig:/, ''), labels);
    labels.add(name);
    next.marker = name;
    if (a.label) next.label = name;
  } else if (typeof a.label === 'string' && labels.has(a.label)) next.label = null;
  if (node.type.name === 'equation' || node.type.name === 'raw' || node.type.name === 'tex') next.latex = (a.latex as string).replace(LABELS, (all, label: string) => (labels.has(label) ? '' : all));
  if (node.type.name === 'bloch' && files.has(a.path as string)) {
    const stem = (a.path as string).replace(/(-\d+)?\.pdf$/, '');
    let n = 2;
    while (files.has(`${stem}-${n}.pdf`)) n++;
    next.path = `${stem}-${n}.pdf`;
    files.add(next.path as string);
  }
  // Its rows are the document's own then: a file of its own has one table.
  if (node.type.name === 'table') next.file = null;
  if (node.type.name === 'bloch') namedByCopy.add(next.path as string);
  return node.type.create(next, copies(node.content, labels, files), node.marks);
}

function copies(content: Fragment, labels: Set<string>, files: Set<string>): Fragment {
  const out: PMNode[] = [];
  content.forEach((n) => void out.push(copyOf(n, labels, files)));
  return Fragment.from(out);
}

// `content` as copies to put into `state`'s document.
export const copiesFor = (state: EditorState, content: Fragment): Fragment => copies(content, takenLabels(state), new Set(takenFigures(state)));

// A pasted slice, as it goes in: what it replaces is gone by then. The blocks
// of a file the document brings in (files.ts) are pasted without its edges,
// into whichever file the cursor is in.
export function copiedSlice(state: EditorState, slice: Slice): Slice {
  const after = state.selection.empty ? state : state.apply(state.tr.deleteSelection());
  const content = Fragment.from(slice.content.content.filter((n) => n.type.name !== 'file'));
  const edge = (n: PMNode | null) => n?.type.name === 'file';
  return new Slice(copiesFor(after, content), edge(slice.content.firstChild) ? 0 : slice.openStart, edge(slice.content.lastChild) ? 0 : slice.openEnd);
}
