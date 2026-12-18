// What the image block's buttons and fields do to the document, and where a
// dropped image goes (docs/SPEC.md, "Figure").

import { Fragment } from '@tiptap/pm/model';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { newId } from '../latex/model.ts';
import type { ImageData } from '../latex/model.ts';
import { NEW_IMAGE_WIDTH, imageLabel } from '../latex/image.ts';
import { circuitAt, takenLabels } from './circuits.ts';
import { setAttrs } from './attrs.ts';

// An image node's data.
export function imageData(node: PMNode): Omit<ImageData, 'caption'> | null {
  if (node.type.name !== 'image') return null;
  const a = node.attrs;
  return {
    kind: 'image',
    path: a.path,
    width: a.width,
    unit: a.unit,
    centered: a.centered,
    captionAbove: a.captionAbove,
    ...(typeof a.label === 'string' && { label: a.label }),
    placement: a.placement,
    wide: a.wide,
  };
}

// Where dropped images go: before or after a top-level block, named by its id
// (the copying takes a moment, and the document may change meanwhile), or at
// the cursor when null.
export interface DropAt {
  id: string | null; // null: the document's end
  after: boolean;
}

// The block gap nearest to a point on the page (window coordinates), and the
// line to draw there: its top, and its left and width.
export function dropTarget(view: EditorView, x: number, y: number): { at: DropAt; line: { top: number; left: number; width: number } } | null {
  // Anywhere over the page's scrolling area, its grey margins included: the
  // place goes by height alone.
  const box = view.dom.getBoundingClientRect();
  const area = (view.dom.closest('.editor-scroll') ?? view.dom).getBoundingClientRect();
  if (x < area.left || x > area.right || y < area.top || y > area.bottom) return null;
  let best: { at: DropAt; top: number; d: number } | null = null;
  view.state.doc.forEach((node, pos) => {
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) return;
    const r = dom.getBoundingClientRect();
    const id = (node.attrs.id as string | null) ?? null;
    for (const [after, top] of [
      [false, r.top],
      [true, r.bottom],
    ] as const) {
      const d = Math.abs(y - top);
      if (!best || d < best.d) best = { at: { id, after }, top, d };
    }
  });
  if (!best) return null;
  const found = best as { at: DropAt; top: number };
  return { at: found.at, line: { top: found.top, left: box.left, width: box.width } };
}

// The position a DropAt stands for now, or null when its block is gone.
function dropPos(state: EditorState, at: DropAt): number | null {
  if (at.id === null) return state.doc.content.size;
  const found = circuitAt(state, at.id);
  return found ? (at.after ? found.pos + found.node.nodeSize : found.pos) : null;
}

// Where new blocks go at the cursor: in place of the empty paragraph holding
// it, or after the block holding it (as a new circuit).
function atCursor(state: EditorState): [number, number] {
  const sel = state.selection;
  if (sel.$from.depth === 0) {
    const at = sel instanceof NodeSelection ? sel.to : sel.from;
    return [at, at];
  }
  const top = sel.$from.node(1);
  const start = sel.$from.before(1);
  if (top.type.name === 'paragraph' && top.content.size === 0) return [start, start + top.nodeSize];
  return [sel.$from.after(1), sel.$from.after(1)];
}

export function imageNode(state: EditorState, path: string, label: string): PMNode {
  return state.schema.nodes.image.create({
    id: newId(),
    path,
    width: NEW_IMAGE_WIDTH,
    unit: 'linewidth',
    centered: true,
    captionAbove: false,
    label,
    placement: 'ht',
    wide: false,
  });
}

// New image figures for `paths` (as their figures name them), at the cursor
// or where they were dropped. The cursor goes to the end of the last one's
// caption, ready to type it, which keeps the figure in view as its picture
// loads.
export function insertImages(view: EditorView, paths: string[], at: DropAt | null) {
  if (!paths.length) return;
  const { state } = view;
  const taken = takenLabels(state);
  const nodes = paths.map((path) => {
    const label = imageLabel(path, taken);
    taken.add(label);
    return imageNode(state, path, label);
  });
  let from: number;
  let to: number;
  const dropped = at && dropPos(state, at);
  if (dropped !== null && dropped !== undefined) from = to = dropped;
  else [from, to] = atCursor(state);
  const tr = from === to ? state.tr.insert(from, Fragment.from(nodes)) : state.tr.replaceWith(from, to, Fragment.from(nodes));
  const end = from + nodes.reduce((size, n) => size + n.nodeSize, 0) - 1;
  tr.setSelection(TextSelection.create(tr.doc, end));
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

export interface ImageChange {
  path?: string;
  width?: number | null;
  label?: string | null;
  placement?: string | null;
  wide?: boolean;
}

// Changes an image figure's settings. A new width keeps the unit the file
// had (a share of \textwidth stays one).
export function changeImage(view: EditorView, id: string, change: ImageChange) {
  const at = circuitAt(view.state, id);
  // A Bloch sphere's width too: it is an image figure of the PDF Qiskit drew.
  if (!at || (at.node.type.name !== 'image' && at.node.type.name !== 'bloch')) return;
  const attrs: Record<string, unknown> = { ...at.node.attrs, ...change };
  // A width picked takes the place of the image's own scale=.
  if (change.width != null) attrs.options = null;
  if (JSON.stringify(attrs) === JSON.stringify(at.node.attrs)) return;
  view.dispatch(setAttrs(view.state.tr, at.pos, attrs));
}
