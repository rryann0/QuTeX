// An equation block. Shown as KaTeX draws it, with its number; clicked (or
// Enter while selected) it opens for typing in MathLive, with a LaTeX button
// that switches to typing the source in CodeMirror. Esc goes back to
// selecting the block.

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { Braces, Hash } from 'lucide-react';
import { EditorState } from '@codemirror/state';
import { EditorView, drawSelection, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import type { MoveOutEvent } from 'mathlive';
import { equationShown, mathHtml } from '../katex.ts';
import { latexLanguage } from '../codemirror.ts';
import { createMathField, fieldLatex, insertInField, mathFieldTakes, toMathStart, typeNotation, whenMounted } from '../mathfield.ts';
import { isEmptyMath } from '../notation.ts';
import { needsAlign, unwrapAlign, wrapAlign } from '../mathText.ts';
import { leaveNode, setFocusBlock, storageOf } from '../plugins.ts';
import { removeNode, selectBlock } from './blockView.ts';

type Leave = 'block' | 'none' | 1 | -1;

function Drawn({ shown, latex, column }: { shown: string; latex: string; column: string }) {
  const html = mathHtml(shown, true);
  return (
    <div className="b-eq">
      {html ? (
        <div className="m" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <div className="not-drawn">
          <code className="tex-source">{latex}</code>
          This equation can't be drawn here.<span className="in-pdf"> It will show in the PDF.</span>
        </div>
      )}
      {column && <div className="eqn">{column}</div>}
    </div>
  );
}

export function EquationView({ node, editor, getPos, decorations }: ReactNodeViewProps) {
  const { env, numbered, latex } = node.attrs as { env: 'equation' | 'align'; numbered: boolean; latex: string };
  const id = node.attrs.id as string;
  const nums = (decorations.find((d) => d.spec?.nums)?.spec.nums ?? []) as (string | null)[];
  const { shown, column } = equationShown(env, numbered, latex, nums);

  const pm = editor.view;
  const storage = storageOf(editor.storage);
  // A new equation opens for typing at once.
  const [editing, setEditing] = useState(() => storage.openOnMount.has(id));
  const [asLatex, setAsLatex] = useState(false);
  const [visualRefused, setVisualRefused] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const fieldHost = useRef<HTMLDivElement>(null);
  // Opened, the cursor starts at the beginning (his pick, 2026-12-18); changed
  // between the two ways of typing, it goes on from the end.
  const atEnd = useRef(false);

  // The equation's new LaTeX. An equation whose rows are aligned becomes an
  // align; an align stays one.
  const update = (text: string) => {
    const pos = getPos();
    const cur = pos === undefined ? null : pm.state.doc.nodeAt(pos);
    if (!cur || cur.type.name !== 'equation' || cur.attrs.latex === text) return;
    const nextEnv = cur.attrs.env === 'equation' && needsAlign(text) ? 'align' : cur.attrs.env;
    pm.dispatch(pm.state.tr.setNodeMarkup(pos!, undefined, { ...cur.attrs, latex: text, env: nextEnv }));
  };

  const finish = (then: Leave) => {
    if (then === 'block') flushSync(() => setEditing(false));
    else setEditing(false);
    const pos = getPos();
    const cur = pos === undefined ? null : pm.state.doc.nodeAt(pos);
    // Already finished: an empty equation closed with Esc is gone, and the
    // field's blur that follows finds another block there.
    if (!cur || cur.type.name !== 'equation') return;
    if (isEmptyMath(cur.attrs.latex as string)) return removeNode(pm, pos);
    if (then === 'block') selectBlock(pm, pos);
    else if (then !== 'none') leaveNode(pm, pos!, then, storage);
  };
  // For the listeners on MathLive and CodeMirror, which outlive a render.
  const onFinish = useEffectEvent((then: Leave) => finish(then));
  const onText = useEffectEvent((text: string) => update(text));
  const onField = useEffectEvent((value: string) => update(env === 'align' ? unwrapAlign(value) : value));
  const isAlign = useEffectEvent(() => env === 'align');

  // Typing in MathLive.
  useEffect(() => {
    if (!editing || asLatex || !fieldHost.current) return;
    const mf = createMathField(isAlign() ? wrapAlign(latex) : latex, true);
    fieldHost.current.appendChild(mf);
    const cancel = whenMounted(mf, () => {
      if (!mathFieldTakes(mf)) {
        // MathLive doesn't know something in it: type the LaTeX instead.
        mf.remove();
        setVisualRefused(true);
        setAsLatex(true);
        storage.openSlot = null;
        return;
      }
      mf.addEventListener('input', (e) => typeNotation(mf, e));
      mf.addEventListener('input', () => onField(fieldLatex(mf)));
      mf.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onFinish('block');
          }
        },
        { capture: true },
      );
      mf.addEventListener('move-out', (e) => {
        const d = (e as CustomEvent<MoveOutEvent>).detail.direction;
        e.preventDefault();
        onFinish(d === 'forward' || d === 'downward' ? 1 : -1);
      });
      mf.addEventListener('focus', () => setFocusBlock(pm, id));
      mf.focus();
      if (atEnd.current) mf.position = mf.lastOffset;
      else toMathStart(mf);
      atEnd.current = false;
      // An empty ket from the |ψ⟩ menu, with the caret in it.
      if (storage.openSlot) insertInField(mf, storage.openSlot, true);
      storage.openSlot = null;
    });
    return () => {
      cancel();
      mf.remove();
    };
    // Opened once per editing session; later text comes from the field itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, asLatex]);

  // Typing the LaTeX in CodeMirror.
  useEffect(() => {
    if (!editing || !asLatex || !fieldHost.current) return;
    const atEdge = (v: EditorView, forward: boolean) => {
      const r = v.state.selection.main;
      return r.empty && v.moveVertically(r, forward).head === r.head;
    };
    const view = new EditorView({
      parent: fieldHost.current,
      state: EditorState.create({
        doc: latex,
        extensions: [
          history(),
          drawSelection(), // as in RawView: WebKit doesn't always draw its own
          keymap.of([
            { key: 'Escape', run: () => (onFinish('block'), true) },
            { key: 'ArrowUp', run: (v) => atEdge(v, false) && (onFinish(-1), true) },
            { key: 'ArrowDown', run: (v) => atEdge(v, true) && (onFinish(1), true) },
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          ...latexLanguage,
          EditorView.contentAttributes.of({ 'aria-label': 'Equation as LaTeX' }),
          EditorView.domEventHandlers({ focus: () => setFocusBlock(pm, id) }),
          EditorView.updateListener.of((u) => u.docChanged && onText(u.state.doc.toString())),
        ],
      }),
    });
    if (atEnd.current) view.dispatch({ selection: { anchor: view.state.doc.length } });
    atEnd.current = false;
    requestAnimationFrame(() => view.focus());
    return () => view.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, asLatex]);

  // The keyboard moving in: Enter on the selected block.
  useLayoutEffect(() => {
    const dom = wrapper.current?.parentElement;
    if (!dom) return;
    storage.openOnMount.delete(id);
    storage.handles.set(dom, { enter: () => setEditing(true) });
    return () => void storage.handles.delete(dom);
  }, [storage, id]);

  const toggleNumbered = () => {
    const pos = getPos();
    if (pos === undefined) return;
    const cur = pm.state.doc.nodeAt(pos)!;
    pm.dispatch(pm.state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, numbered: !cur.attrs.numbered }));
  };

  if (!editing)
    return (
      <NodeViewWrapper ref={wrapper} className="b-eq-view" onClick={() => setEditing(true)}>
        <Drawn shown={shown} latex={latex} column={column} />
      </NodeViewWrapper>
    );

  return (
    <NodeViewWrapper
      ref={wrapper}
      className="b-eq-view editing"
      onBlur={(e: React.FocusEvent) => {
        if (!wrapper.current?.contains(e.relatedTarget as Node | null)) finish('none');
      }}
    >
      {/* Pressing a button leaves the keyboard in the field: Safari doesn't
          focus a clicked button, so it would look like leaving the equation. */}
      <div className="block-toolbar" role="toolbar" aria-label="Equation" onMouseDown={(e) => e.preventDefault()}>
        <button
          type="button"
          tabIndex={0}
          aria-pressed={asLatex}
          className={asLatex ? 'on' : undefined}
          disabled={visualRefused}
          title={visualRefused ? 'This equation uses LaTeX the math editor can’t type' : 'Type the equation as LaTeX'}
          onClick={() => {
            atEnd.current = true;
            setAsLatex(!asLatex);
          }}
        >
          <Braces size={14} aria-hidden /> LaTeX
        </button>
        <span className="sep" />
        <button
          type="button"
          tabIndex={0}
          aria-pressed={numbered}
          className={numbered ? 'on' : undefined}
          title={numbered ? 'Numbered: \\begin{equation}' : 'Not numbered: \\begin{equation*}'}
          onClick={toggleNumbered}
        >
          <Hash size={14} aria-hidden /> Numbered
        </button>
      </div>
      <div className={`b-eq typing${asLatex ? ' as-latex' : ''}`}>
        <div className="field" ref={fieldHost} />
        {column && <div className="eqn">{column}</div>}
      </div>
      {asLatex && (
        <div className="eq-preview" aria-label="How the equation looks" onMouseDown={(e) => e.preventDefault()}>
          <Drawn shown={shown} latex={latex} column="" />
        </div>
      )}
    </NodeViewWrapper>
  );
}
