// The front block in the editor (src/latex/front.ts): finding it, and
// changing its LaTeX from the Document panel as one step of the document's
// undo.

import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { closeHistory } from '@tiptap/pm/history';

// The first front block, and where it is.
export function frontNode(doc: PMNode): { node: PMNode; pos: number } | null {
  let found: { node: PMNode; pos: number } | null = null;
  doc.forEach((node, pos) => {
    if (!found && node.type.name === 'front') found = { node, pos };
  });
  return found;
}

// Is there a front block before `pos`? Then a \maketitle at `pos` draws
// nothing: the front block is the title.
export function frontBefore(doc: PMNode, pos: number): boolean {
  const f = frontNode(doc);
  return f !== null && f.pos < pos;
}

// Sets the front block's LaTeX. `ownStep` starts a new step of undo, so a
// change in another field, or an author added or removed, is taken back by
// itself, while typing in one field stays one step.
export function setFront(view: EditorView, latex: string, ownStep = false) {
  const f = frontNode(view.state.doc);
  if (!f || f.node.attrs.latex === latex) return;
  const tr = view.state.tr.setNodeMarkup(f.pos, undefined, { ...f.node.attrs, latex });
  view.dispatch(ownStep ? closeHistory(tr) : tr);
}
