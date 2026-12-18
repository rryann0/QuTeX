// Inline math, $…$. Shown as KaTeX draws it; clicked (or typed with `$`) it
// opens for typing in MathLive. `$` or Esc closes it and the cursor goes on
// after it; the arrow keys at its edges leave it. Typing `$` in empty math
// gives a plain dollar sign.

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import type { MoveOutEvent } from 'mathlive';
import { mathHtml } from '../katex.ts';
import { createMathField, fieldLatex, insertInField, mathFieldTakes, typeNotation, whenMounted } from '../mathfield.ts';
import { isEmptyMath } from '../notation.ts';
import { opened, storageOf } from '../plugins.ts';
import { cursorBeside, removeNode } from './blockView.ts';

type Close = 'before' | 'after' | 'none';

export function MathView({ node, editor, getPos, selected }: ReactNodeViewProps) {
  const latex = node.attrs.latex as string;
  const storage = storageOf(editor.storage);
  // Math just started with `$` opens for typing at once.
  const [editing, setEditing] = useState(() => storage.openInlineAt !== null && storage.openInlineAt === getPos());
  const wrapper = useRef<HTMLSpanElement>(null);
  const host = useRef<HTMLSpanElement>(null);
  const pm = editor.view;

  const update = (text: string) => {
    const pos = getPos();
    const cur = pos === undefined ? null : pm.state.doc.nodeAt(pos);
    if (cur && cur.attrs.latex !== text) pm.dispatch(pm.state.tr.setNodeMarkup(pos!, undefined, { ...cur.attrs, latex: text }));
  };
  const close = (where: Close) => {
    setEditing(false);
    const pos = getPos();
    const cur = pos === undefined ? null : pm.state.doc.nodeAt(pos);
    if (!cur) return;
    if (isEmptyMath(cur.attrs.latex as string)) return removeNode(pm, pos);
    if (where !== 'none') cursorBeside(pm, pos, where);
  };
  // A `$` typed into empty math: a dollar sign in the text instead.
  const dollar = () => {
    setEditing(false);
    const pos = getPos();
    if (pos === undefined) return;
    const tr = pm.state.tr.insertText('$', pos, pos + node.nodeSize);
    pm.dispatch(tr);
    pm.focus();
  };
  // For the listeners on the field, which outlive a render.
  const onText = useEffectEvent((text: string) => update(text));
  const onClose = useEffectEvent((where: Close) => close(where));
  const onDollar = useEffectEvent(() => dollar());

  useEffect(() => {
    if (!editing || !host.current) return;
    const mf = createMathField(latex, false);
    const at = host.current;
    at.appendChild(mf);
    let field: HTMLElement = mf;
    const cancel = whenMounted(mf, () => {
      let input: HTMLInputElement | null = null;
      if (!mathFieldTakes(mf)) {
        // MathLive doesn't know something in it: type the LaTeX instead.
        mf.remove();
        input = document.createElement('input');
        input.className = 'tex-input';
        input.value = latex;
        input.size = Math.max(4, latex.length + 1);
        input.setAttribute('aria-label', 'Math as LaTeX');
        at.appendChild(input);
        field = input;
      }
      const value = () => (input ? input.value : fieldLatex(mf));
      if (!input) mf.addEventListener('input', (e) => typeNotation(mf, e));
      field.addEventListener('input', () => {
        if (input) input.size = Math.max(4, input.value.length + 1);
        onText(value());
      });
      field.addEventListener(
        'keydown',
        (e) => {
          if (e.key === '$') {
            e.preventDefault();
            e.stopPropagation();
            if (value().trim() === '') onDollar();
            else onClose('after');
          } else if (e.key === 'Escape' || (e.key === 'Backspace' && value().trim() === '') || (input && e.key === 'Enter')) {
            e.preventDefault();
            e.stopPropagation();
            onClose('after');
          }
        },
        { capture: true },
      );
      mf.addEventListener('move-out', (e) => {
        const d = (e as CustomEvent<MoveOutEvent>).detail.direction;
        e.preventDefault();
        onClose(d === 'forward' || d === 'downward' ? 'after' : 'before');
      });
      field.addEventListener('blur', () => {
        // Clicking somewhere else in the document.
        setTimeout(() => {
          if (!wrapper.current?.contains(document.activeElement)) onClose('none');
        });
      });
      field.focus();
      if (!input) mf.position = mf.lastOffset;
      // An empty ket from the |ψ⟩ menu, with the caret in it.
      if (!input && storage.openSlot) insertInField(mf, storage.openSlot, true);
      storage.openSlot = null;
    });
    return () => {
      cancel();
      field.remove();
      mf.remove();
    };
    // Opened once per editing session; later text comes from the field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  useLayoutEffect(() => {
    const dom = wrapper.current?.parentElement;
    if (!dom) return;
    opened(storage, getPos());
    storage.handles.set(dom, { enter: () => setEditing(true) });
    return () => void storage.handles.delete(dom);
  }, [storage, getPos]);

  if (editing)
    return (
      <NodeViewWrapper as="span" ref={wrapper} className="m-inline editing">
        <span ref={host} />
      </NodeViewWrapper>
    );
  const html = mathHtml(latex, false);
  return (
    <NodeViewWrapper as="span" ref={wrapper} className={`m-inline${selected ? ' picked' : ''}`} onClick={() => setEditing(true)}>
      {html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <code className="tex-source">${latex}$</code>}
    </NodeViewWrapper>
  );
}
