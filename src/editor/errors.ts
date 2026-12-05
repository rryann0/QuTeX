// TeX's errors on their blocks (docs/SPEC.md, "Compiling": "the block gets a
// red mark and the message"). The window hands the editor the errors of the
// last compile by block id; each block with errors gets the class has-error
// and a note under it with TeX's messages. The marks follow their blocks as
// the document changes, until the next compile replaces them.

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { PlacedError } from '../compile/place.ts';
import { ErrorNote } from '../view/ErrorNote.tsx';

type ByBlock = Map<string, PlacedError[]>;
interface State {
  byBlock: ByBlock;
  decos: DecorationSet;
}
export const errorsKey = new PluginKey<State>('texErrors');

const roots = new WeakMap<HTMLElement, Root>();

function note(errors: PlacedError[]): HTMLElement {
  const el = document.createElement('div');
  el.className = 'block-error';
  el.contentEditable = 'false';
  el.setAttribute('role', 'note');
  const root = createRoot(el);
  root.render(createElement(ErrorNote, { errors }));
  roots.set(el, root);
  return el;
}

function decorate(doc: PMNode, byBlock: ByBlock): DecorationSet {
  if (!byBlock.size) return DecorationSet.empty;
  const decos: Decoration[] = [];
  doc.forEach((node, pos) => {
    const id = node.attrs.id as string | null;
    const errors = id ? byBlock.get(id) : undefined;
    if (!errors) return;
    const end = pos + node.nodeSize;
    decos.push(Decoration.node(pos, end, { class: 'has-error' }));
    decos.push(
      Decoration.widget(end, () => note(errors), {
        side: -1,
        ignoreSelection: true,
        key: `errors:${id}:${errors.map((e) => `${e.line}:${e.message}`).join('|')}`,
        destroy: (dom) => {
          const root = roots.get(dom as HTMLElement);
          // Not while React may be drawing (ProseMirror redraws in effects).
          if (root) queueMicrotask(() => root.unmount());
        },
      }),
    );
  });
  return DecorationSet.create(doc, decos);
}

// Puts the last compile's errors on their blocks, replacing the ones before.
export function showErrors(view: EditorView, errors: PlacedError[]) {
  const byBlock: ByBlock = new Map();
  for (const e of errors) {
    if (e.where.kind !== 'block') continue;
    const list = byBlock.get(e.where.id) ?? [];
    list.push(e);
    byBlock.set(e.where.id, list);
  }
  const now = errorsKey.getState(view.state)?.byBlock;
  if (now && now.size === 0 && byBlock.size === 0) return;
  view.dispatch(view.state.tr.setMeta(errorsKey, byBlock).setMeta('addToHistory', false));
}

// The position of the block with this id, if it is still there.
export function blockPos(doc: PMNode, id: string): number | null {
  let found: number | null = null;
  doc.forEach((node, pos) => {
    if (node.attrs.id === id) found = pos;
  });
  return found;
}

export const TexErrors = Extension.create({
  name: 'texErrors',
  addProseMirrorPlugins() {
    return [
      new Plugin<State>({
        key: errorsKey,
        state: {
          init: () => ({ byBlock: new Map(), decos: DecorationSet.empty }),
          apply(tr, value) {
            const next = tr.getMeta(errorsKey) as ByBlock | undefined;
            if (next) return { byBlock: next, decos: decorate(tr.doc, next) };
            if (!tr.docChanged || !value.byBlock.size) return value;
            return { byBlock: value.byBlock, decos: decorate(tr.doc, value.byBlock) };
          },
        },
        props: { decorations: (state) => errorsKey.getState(state)!.decos },
      }),
    ];
  },
});
