// Small things the block views share.

import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { FocusEvent } from 'react';

// Selects the whole block at `pos` and gives the keyboard back to the document.
export function selectBlock(view: EditorView, pos: number | undefined) {
  if (pos === undefined) return;
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
  view.focus();
}

// Removes the block or inline node at `pos` (an equation left empty, say) and
// puts the cursor where it was.
export function removeNode(view: EditorView, pos: number | undefined) {
  if (pos === undefined) return;
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  const tr = view.state.tr.delete(pos, pos + node.nodeSize);
  const at = Math.min(pos, tr.doc.content.size);
  tr.setSelection(node.isInline ? TextSelection.create(tr.doc, at) : Selection.near(tr.doc.resolve(at), -1));
  view.dispatch(tr);
  view.focus();
}

// Puts the cursor just before or after the inline node at `pos`.
export function cursorBeside(view: EditorView, pos: number | undefined, side: 'before' | 'after') {
  if (pos === undefined) return;
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  const at = side === 'before' ? pos : pos + node.nodeSize;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
  view.focus();
}

// Keeps a control in a figure's toolbar or settings in view when the keyboard
// reaches it. WebKit scrolls a menu into view on Tab but not a text box inside
// the document, so Tab onto a figure's Label left it below the window.
export function keepFocusInView(e: FocusEvent) {
  (e.target as HTMLElement).scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}
