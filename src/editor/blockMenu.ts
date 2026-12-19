// What a block's menu does (his ask, 2026-12-17): delete, duplicate or move a
// top-level block. Each is one step of undo. A duplicate gets a new id from
// the uniqueIds plugin, and no label or figure file the two would share.

import { Fragment } from '@tiptap/pm/model';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { copiesFor } from './copies.ts';
import { unitAt } from './files.ts';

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

// Where blocks `from` to `to` (indexes) are.
function spanOf(doc: PMNode, [from, to]: [number, number]): { pos: number; end: number } {
  let pos = 0;
  for (let i = 0; i < from; i++) pos += doc.child(i).nodeSize;
  let end = pos;
  for (let i = from; i <= to; i++) end += doc.child(i).nodeSize;
  return { pos, end };
}

// From a file's edge, the whole file goes: its \input line and its blocks in
// the page. The file itself stays on the disk.
export function deleteBlock(view: EditorView, pos: number) {
  const { doc } = view.state;
  if (!doc.nodeAt(pos)) return;
  const at = spanOf(doc, unitAt(doc, doc.resolve(pos).index(0)));
  const tr = view.state.tr.delete(at.pos, at.end);
  // What came right after it doesn't run into the paragraph above it.
  if (doc.nodeAt(at.pos)!.attrs.before === 'paragraph' && doc.nodeAt(at.end)?.attrs.before === 'join') tr.setNodeAttribute(at.pos, 'before', 'paragraph');
  view.dispatch(tr.scrollIntoView());
}

export function duplicateBlock(view: EditorView, pos: number) {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  const at = pos + node.nodeSize;
  const tr = view.state.tr.insert(at, copiesFor(view.state, Fragment.from(node)));
  view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(at + 1))).scrollIntoView());
}

// What block `index` would change places with: the block before (-1) or after
// (1). A file moves past another whole; any other block steps into it.
export function besideUnit(doc: PMNode, index: number, dir: -1 | 1): [number, number] | null {
  const unit = unitAt(doc, index);
  const next = dir < 0 ? unit[0] - 1 : unit[1] + 1;
  if (next < 0 || next >= doc.childCount) return null;
  if (unit[0] === unit[1]) return [next, next];
  const other = unitAt(doc, next);
  // The edge of the file it is in: past that edge alone.
  return other[0] < unit[0] && other[1] > unit[1] ? [next, next] : other;
}

// Swaps block `pos` with the one before (-1) or after (1); false at an end.
export function moveBlock(view: EditorView, pos: number, dir: -1 | 1): boolean {
  const { doc } = view.state;
  const index = doc.resolve(pos).index(0);
  const beside = besideUnit(doc, index, dir);
  if (!beside) return false;
  const unit = spanOf(doc, unitAt(doc, index));
  const other = spanOf(doc, beside);
  const moved = doc.slice(unit.pos, unit.end).content;
  const to = dir < 0 ? other.pos : unit.pos + other.end - other.pos;
  const tr = view.state.tr.delete(unit.pos, unit.end).insert(to, moved);
  const node = moved.firstChild!;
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
