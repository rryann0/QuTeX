// Changing a block's settings without losing its selection. ProseMirror
// changes a node's attributes by replacing the node, so a selected figure's
// NodeSelection falls into its caption, and the browser's own highlight shows
// over the caption when the change came from the Selected block's controls
// (found in the real app, v0.5 step 1). The block stays selected instead.

import type { Transaction } from '@tiptap/pm/state';
import { NodeSelection } from '@tiptap/pm/state';

export function setAttrs(tr: Transaction, pos: number, attrs: Record<string, unknown>): Transaction {
  const selected = tr.selection instanceof NodeSelection && tr.selection.from === pos;
  tr.setNodeMarkup(pos, undefined, attrs);
  if (selected) tr.setSelection(NodeSelection.create(tr.doc, pos));
  return tr;
}
