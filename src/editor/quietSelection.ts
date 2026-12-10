// A selected block leaves no text selected in the page (v0.4 step 1, his
// pick of 2026-12-07). ProseMirror selects a whole block by spreading the
// browser's text selection over it, and macOS's Writing Tools put their
// button over any text selected that way: after a double click on the
// References block it covered the list's words. Turning Writing Tools off in
// the web view changed nothing (HANDOFF.md), so here the browser's selection
// is made a caret where ProseMirror won't read it, and the keys work from
// what the app has selected as before.
//
// Where: in an empty widget, out of the page's flow, that sits while a block
// is selected at the start of its first text (a table's caption or cell, a
// figure's caption, a theorem's first line), or for a block with no text of
// its own (an equation, raw LaTeX, References) the nearest text after it, or
// before it. A widget with `ignoreSelection` is a place ProseMirror doesn't
// read. A caret inside the block's own element, as v0.4 step 1 had it, was
// read: ProseMirror wrote its own selection back, the caret was put back,
// and so on without end while an equation was selected (found 2026-12-09,
// with tables and figures added, his yes).

import { Extension } from '@tiptap/core';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';

// The first text inside a selected block, else the nearest after it, else
// before it.
function caretSpot(state: EditorState): number | null {
  const sel = state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.isInline) return null;
  const doc = state.doc;
  const texts = (from: number, to: number) => {
    const found: number[] = [];
    doc.nodesBetween(from, to, (node, pos) => {
      if (node.inlineContent) found.push(pos + 1);
      return !node.inlineContent;
    });
    return found;
  };
  return texts(sel.from, doc.content.size)[0] ?? texts(0, sel.from).pop() ?? null;
}

function quiet(view: EditorView) {
  const sel = view.state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.isInline || !view.hasFocus()) return;
  const domSel = view.dom.ownerDocument.getSelection();
  if (!domSel?.anchorNode || !domSel.focusNode || domSel.isCollapsed) return;
  // Only the selection ProseMirror spread over the block: one the user just
  // made is left for ProseMirror to read.
  let ends: number[];
  try {
    ends = [view.posAtDOM(domSel.anchorNode, domSel.anchorOffset), view.posAtDOM(domSel.focusNode, domSel.focusOffset)].sort((a, b) => a - b);
  } catch {
    return;
  }
  if (ends[0] !== sel.from || ends[1] !== sel.to) return;
  const target = view.dom.querySelector('.quiet-caret');
  if (target instanceof HTMLElement) domSel.collapse(target, 0);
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
      props: {
        decorations(state) {
          const at = caretSpot(state);
          if (at === null) return null;
          const caret = () => {
            const el = document.createElement('span');
            el.className = 'quiet-caret';
            el.contentEditable = 'false';
            el.style.cssText = 'position: absolute; width: 0; height: 0; overflow: hidden';
            return el;
          };
          return DecorationSet.create(state.doc, [Decoration.widget(at, caret, { side: -1, ignoreSelection: true, key: 'quiet-caret' })]);
        },
      },
    }),
  ],
});
