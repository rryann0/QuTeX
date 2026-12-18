// What a block's menu does (his ask, 2026-12-17): delete, duplicate or move a
// top-level block. Each is one step of undo. A duplicate gets a new id from
// the uniqueIds plugin, and no label or figure file the two would share.

import { Fragment } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { copiesFor } from './copies.ts';

// The top-level block at a point of the window, or null.
export function topBlockAt(view: EditorView, x: number, y: number): number | null {
  const hit = view.posAtCoords({ left: x, top: y });
  if (!hit) return null;
  const $p = view.state.doc.resolve(hit.inside >= 0 ? hit.inside : hit.pos);
  if ($p.depth >= 1) return $p.before(1);
  return view.state.doc.nodeAt($p.pos) ? $p.pos : null;
}

// Selects block `pos`: the cursor at `at` in a text block, else the block.
export function selectBlockAt(view: EditorView, pos: number, at?: number) {
  const { state } = view;
  const node = state.doc.nodeAt(pos)!;
  const inside = at !== undefined && at > pos && at < pos + node.nodeSize;
  const sel = node.isTextblock ? TextSelection.create(state.doc, inside ? at : pos + 1) : NodeSelection.create(state.doc, pos);
  view.dispatch(state.tr.setSelection(sel));
}

export function deleteBlock(view: EditorView, pos: number) {
  const node = view.state.doc.nodeAt(pos);
  if (node) view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize).scrollIntoView());
}

export function duplicateBlock(view: EditorView, pos: number) {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  const at = pos + node.nodeSize;
  const tr = view.state.tr.insert(at, copiesFor(view.state, Fragment.from(node)));
  view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(at + 1))).scrollIntoView());
}

// Swaps block `pos` with the one before (-1) or after (1); false at an end.
export function moveBlock(view: EditorView, pos: number, dir: -1 | 1): boolean {
  const { doc } = view.state;
  const index = doc.resolve(pos).index(0);
  const node = doc.child(index);
  const other = index + dir;
  if (other < 0 || other >= doc.childCount) return false;
  const to = dir < 0 ? pos - doc.child(other).nodeSize : pos + doc.child(other).nodeSize;
  const tr = view.state.tr.delete(pos, pos + node.nodeSize).insert(to, node);
  view.dispatch(tr.setSelection(node.isTextblock ? TextSelection.create(tr.doc, to + 1) : NodeSelection.create(tr.doc, to)).scrollIntoView());
  return true;
}

// The cursor in an empty line at the end, made if the last block isn't one.
export function cursorAtEnd(view: EditorView) {
  const { state } = view;
  const last = state.doc.lastChild!;
  let tr = state.tr;
  if (!(last.type.name === 'paragraph' && last.content.size === 0)) tr = tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.doc.content.size - 1)).scrollIntoView());
  view.focus();
}
