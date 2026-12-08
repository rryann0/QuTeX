// A selected block leaves no text selected in the page (v0.4 step 1, his
// pick of 2026-12-07). ProseMirror selects a whole block by spreading the
// browser's text selection over it, and macOS's Writing Tools put their
// button over any text selected that way: after a double click on the
// References block it covered the list's words. Turning Writing Tools off in
// the web view changed nothing (HANDOFF.md), so here the browser's selection
// is put back as a caret inside the selected block's own element, at its
// start. ProseMirror reads a caret inside an atom block as that block
// selected (selectionFromDOM), so what the app has selected stays the same,
// and the keys work from that as before.
//
// Only atom blocks (an equation, raw LaTeX, the title, References): a
// figure's caption is text of its own, and a caret in it would select the
// caption instead.

import { Extension } from '@tiptap/core';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

function quiet(view: EditorView) {
  const sel = view.state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.isInline || !sel.node.isAtom || !view.hasFocus()) return;
  const dom = view.nodeDOM(sel.from);
  const domSel = view.dom.ownerDocument.getSelection();
  if (!(dom instanceof HTMLElement) || !domSel) return;
  if (domSel.isCollapsed && domSel.anchorNode && dom.contains(domSel.anchorNode)) return;
  domSel.collapse(dom, 0);
}

export const QuietSelection = Extension.create({
  name: 'quietSelection',
  addProseMirrorPlugins: () => [
    new Plugin({
      view: (view) => {
        // ProseMirror also sets the browser's selection outside an update,
        // when the editor takes focus.
        const doc = view.dom.ownerDocument;
        const changed = () => quiet(view);
        doc.addEventListener('selectionchange', changed);
        return {
          update: () => quiet(view),
          destroy: () => doc.removeEventListener('selectionchange', changed),
        };
      },
    }),
  ],
});
