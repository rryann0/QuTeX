// Headings shown as printed (2026-12-17): when the document changes how its
// headings look (titlesec, sectsty), a heading shows its piece of the PDF
// in place of its text, until the cursor goes into it or it changes. The
// pieces are cut by the window (src/view/useSync.ts).

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { SCALE } from './views/TexPicture.tsx';
import { headingKey, onPrinted, printedOf } from './printed.ts';

const key = new PluginKey('printedHeadings');

export const PrintedHeadings = Extension.create({
  name: 'printedHeadings',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key,
        // New pieces: draw again.
        view: (view) => ({ destroy: onPrinted(editor, () => !view.isDestroyed && view.dispatch(view.state.tr.setMeta(key, true))) }),
        props: {
          decorations: (state) => {
            const { from, to } = state.selection;
            const decos: Decoration[] = [];
            state.doc.forEach((node, pos) => {
              if (node.type.name !== 'heading' || !node.content.size) return;
              const end = pos + node.nodeSize;
              if (from < end && to > pos) return; // the cursor is in it (or it is selected): its text, to edit
              const p = printedOf(editor, node.attrs.id as string);
              if (!p?.parts.length || p.key !== headingKey(node)) return;
              decos.push(
                Decoration.node(pos, end, { class: 'printed-heading', 'aria-label': node.textContent }),
                Decoration.inline(pos + 1, end - 1, { class: 'printed-hidden' }),
                Decoration.widget(pos + 1, () => pieces(p.parts), { side: -1, key: p.parts.map((x) => x.url).join(' '), ignoreSelection: true }),
              );
            });
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});

function pieces(parts: { url: string; w: number; h: number }[]) {
  const box = document.createElement('span');
  box.className = 'printed-pieces';
  box.contentEditable = 'false';
  for (const p of parts) {
    const img = document.createElement('img');
    img.src = p.url;
    img.alt = '';
    img.draggable = false;
    img.style.width = `${p.w * SCALE}px`;
    img.style.aspectRatio = `${p.w} / ${p.h}`;
    box.append(img);
  }
  return box;
}
