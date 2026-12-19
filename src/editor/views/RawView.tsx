// A raw LaTeX block: its source in CodeMirror, written exactly as typed.
// Esc goes back to selecting the whole block; the arrow keys at the first or
// last line move into the block above or below.
//
// A circuit or histogram figure edited by hand shows here too (docs/SPEC.md,
// "Circuit", "Histogram"): its LaTeX, read-only, under the offer to keep it
// as raw LaTeX or rewrite it from the circuit or the counts. Until he picks,
// the file keeps its text.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, drawSelection, keymap } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { latexLanguage } from '../codemirror.ts';
import { leaveNode, setFocusBlock, storageOf } from '../plugins.ts';
import { selectBlock } from './blockView.ts';
import { keepMyLatex, rewriteFromCircuit, rewriteFromHistogram } from '../circuits.ts';
import { HandEditOffer } from '../../view/CircuitFields.tsx';
import { pieceStyle, usePrinted } from '../printed.ts';

const readOnly = (on: boolean) => [EditorState.readOnly.of(on), EditorView.editable.of(!on)];

// In a theorem, TeX sets the heading on its first line and a proof's box on
// its last, so a raw block there has them in its piece, unless it starts or
// ends with display math.
const DISPLAY_FIRST = /^\s*(\\\[|\$\$|\\begin\{(gather|multline|eqnarray|flalign|alignat|displaymath)\*?\})/;
const DISPLAY_LAST = /(\\\]|\$\$|\\end\{(gather|multline|eqnarray|flalign|alignat|displaymath)\*?\})\s*$/;

// Is the cursor on the first (or last) line it can reach?
function atEdge(v: EditorView, forward: boolean): boolean {
  const range = v.state.selection.main;
  return range.empty && v.moveVertically(range, forward).head === range.head;
}

function focusAt(v: EditorView | null, from: 'start' | 'end') {
  if (!v) return;
  v.focus();
  v.requestMeasure();
  // A new \input{} is typed between its braces.
  const { length } = v.state.doc;
  v.dispatch({ selection: { anchor: from === 'end' ? length : v.state.doc.toString() === '\\input{}' ? length - 1 : 0 }, scrollIntoView: true });
}

export function RawView({ node, editor, getPos, decorations }: ReactNodeViewProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const cm = useRef<EditorView | null>(null);
  const latex = node.attrs.latex as string;
  const id = node.attrs.id as string;
  const pending = node.attrs.circuit != null || node.attrs.histogram != null;
  const kind = node.attrs.histogram != null ? 'histogram' : 'circuit';
  const lock = useRef(new Compartment());
  // Shown as printed (2026-12-17): the block's piece of the PDF while its
  // text is the text compiled and its LaTeX isn't being edited; a block that
  // prints nothing, as a thin grey line of its text.
  const printed = usePrinted(editor, id);
  const [open, setOpen] = useState(false);
  const print = printed && !open && !pending && printed.key === latex ? printed : null;
  const shown = useRef(print);
  useLayoutEffect(() => {
    shown.current = print;
  });
  // An \input line whose file isn't there yet (files.ts); '' names none.
  const missing = decorations.map((d) => (d.spec as { missing?: string }).missing).find((m) => m !== undefined);
  const want = useRef<'start' | 'end' | null>(null); // where the cursor goes once the LaTeX shows
  useLayoutEffect(() => {
    const from = want.current;
    if (!open || !from) return;
    want.current = null;
    focusAt(cm.current, from);
  }, [open]);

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
          // WebKit doesn't always draw its own cursor in a field focused by code.
          drawSelection(),
          keymap.of([
            { key: 'Escape', run: () => (selectBlock(pm, getPos()), true) },
            // One undo for the document: the block's text is part of it.
            { key: 'Mod-z', run: () => (editor.commands.undo(), true) },
            { key: 'Mod-Shift-z', run: () => (editor.commands.redo(), true) },
            { key: 'Mod-y', run: () => (editor.commands.redo(), true) },
            { key: 'ArrowUp', run: (v) => atEdge(v, false) && leave(-1) },
            { key: 'ArrowDown', run: (v) => atEdge(v, true) && leave(1) },
            ...defaultKeymap,
          ]),
          ...latexLanguage,
          lock.current.of(readOnly(pending)),
          EditorView.contentAttributes.of({ 'aria-label': 'Raw LaTeX' }),
          EditorView.domEventHandlers({
            focus: () => {
              setOpen(true);
              setFocusBlock(pm, id);
            },
            blur: () => setOpen(false),
          }),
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

  // Kept or rewritten (or undone): typing is allowed only in raw LaTeX.
  useEffect(() => {
    cm.current?.dispatch({ effects: lock.current.reconfigure(readOnly(pending)) });
  }, [pending]);

  // The document changed the text (undo, for one): show it.
  useEffect(() => {
    const v = cm.current;
    const old = v?.state.doc.toString();
    if (!v || old === undefined || old === latex) return;
    // Only the part that changed, so the cursor stays where it was.
    let a = 0;
    while (a < old.length && a < latex.length && old[a] === latex[a]) a++;
    let b = 0;
    while (b < old.length - a && b < latex.length - a && old[old.length - 1 - b] === latex[latex.length - 1 - b]) b++;
    v.dispatch({ changes: { from: a, to: old.length - b, insert: latex.slice(a, latex.length - b) } });
  }, [latex]);

  useLayoutEffect(() => {
    const dom = wrapper.current?.parentElement;
    if (!dom) return;
    const storage = storageOf(editor.storage);
    const enter = (from: 'start' | 'end') => {
      if (!shown.current) return focusAt(cm.current, from);
      want.current = from;
      setOpen(true);
    };
    storage.handles.set(dom, { enter });
    if (storage.openOnMount.delete(id)) requestAnimationFrame(() => enter('start'));
    return () => void storage.handles.delete(dom);
  }, [editor, id]);

  return (
    <NodeViewWrapper ref={wrapper} className="b-raw-view">
      {pending && (
        <div contentEditable={false}>
          <HandEditOffer
            kind={kind}
            onKeep={() => keepMyLatex(editor.view, id)}
            onRewrite={() => (kind === 'histogram' ? rewriteFromHistogram : rewriteFromCircuit)(editor.view, id)}
          />
        </div>
      )}
      {print && (
        <div
          className={print.parts.length ? 'raw-print' : 'raw-print raw-quiet'}
          data-head={(print.parts.length > 0 && !DISPLAY_FIRST.test(latex)) || undefined}
          data-tail={(print.parts.length > 0 && !DISPLAY_LAST.test(latex)) || undefined}
          contentEditable={false}
          role="img"
          aria-label={latex}
          onMouseDown={(e) => {
            e.preventDefault();
            want.current = 'start'; // not where the piece was clicked (his pick, 2026-12-18)
            setOpen(true);
          }}
        >
          {print.parts.length
            ? print.parts.map((p) => (
                <img key={p.url} src={p.url} alt="" draggable={false} data-column={p.column || undefined} style={pieceStyle(p)} />
              ))
            : latex}
        </div>
      )}
      <div className="codebox" ref={host} hidden={!!print} />
      {missing !== undefined && !open && (
        <div className="file-missing" contentEditable={false}>
          {missing ? `${missing} isn’t there yet.` : 'Put the file’s name between the braces.'}
          {missing && (
            <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(e) => e.preventDefault()} onClick={() => storageOf(editor.storage).makeFile?.(id)}>
              Make this file
            </button>
          )}
        </div>
      )}
    </NodeViewWrapper>
  );
}
