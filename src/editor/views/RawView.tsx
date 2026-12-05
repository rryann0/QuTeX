// A raw LaTeX block: its source in CodeMirror, written exactly as typed.
// Esc goes back to selecting the whole block; the arrow keys at the first or
// last line move into the block above or below.

import { useEffect, useLayoutEffect, useRef } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { latexLanguage } from '../codemirror.ts';
import { leaveNode, setFocusBlock, storageOf } from '../plugins.ts';
import { selectBlock } from './blockView.ts';

// Is the cursor on the first (or last) line it can reach?
function atEdge(v: EditorView, forward: boolean): boolean {
  const range = v.state.selection.main;
  return range.empty && v.moveVertically(range, forward).head === range.head;
}

export function RawView({ node, editor, getPos }: ReactNodeViewProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const cm = useRef<EditorView | null>(null);
  const latex = node.attrs.latex as string;
  const id = node.attrs.id as string;

  useEffect(() => {
    const pm = editor.view;
    const storage = storageOf(editor.storage);
    const leave = (dir: 1 | -1) => {
      const pos = getPos();
      if (pos !== undefined) leaveNode(pm, pos, dir, storage);
      return true;
    };
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: latex,
        extensions: [
          history(),
          keymap.of([
            { key: 'Escape', run: () => (selectBlock(pm, getPos()), true) },
            { key: 'ArrowUp', run: (v) => atEdge(v, false) && leave(-1) },
            { key: 'ArrowDown', run: (v) => atEdge(v, true) && leave(1) },
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          ...latexLanguage,
          EditorView.contentAttributes.of({ 'aria-label': 'Raw LaTeX' }),
          EditorView.domEventHandlers({ focus: () => setFocusBlock(pm, id) }),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            const pos = getPos();
            const cur = pos === undefined ? null : pm.state.doc.nodeAt(pos);
            const text = u.state.doc.toString();
            if (!cur || cur.attrs.latex === text) return;
            pm.dispatch(pm.state.tr.setNodeMarkup(pos!, undefined, { ...cur.attrs, latex: text }));
          }),
        ],
      }),
    });
    cm.current = view;
    return () => view.destroy();
    // The CodeMirror view lives as long as the block; later text arrives below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The document changed the text (undo, for one): show it.
  useEffect(() => {
    const v = cm.current;
    if (v && v.state.doc.toString() !== latex) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: latex } });
  }, [latex]);

  useLayoutEffect(() => {
    const dom = wrapper.current?.parentElement;
    if (!dom) return;
    const storage = storageOf(editor.storage);
    const enter = (from: 'start' | 'end') => {
      const v = cm.current;
      if (!v) return;
      v.focus();
      v.dispatch({ selection: { anchor: from === 'start' ? 0 : v.state.doc.length }, scrollIntoView: true });
    };
    storage.handles.set(dom, { enter });
    if (storage.openOnMount.delete(id)) requestAnimationFrame(() => enter('start'));
    return () => void storage.handles.delete(dom);
  }, [editor, id]);

  return (
    <NodeViewWrapper ref={wrapper} className="b-raw-view">
      <div className="codebox" ref={host} />
    </NodeViewWrapper>
  );
}
