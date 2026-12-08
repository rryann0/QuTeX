// The toolbar's word on the PDF (docs/SPEC.md: "whether the PDF is up to
// date"), from the approved mockup's "PDF up to date". With errors it is a
// button that lists them; picking one goes to its block. With no TeX, or a
// compile that failed without TeX's errors, it is a button that says why.

import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { CircleAlert, CircleCheck, CircleDashed, LoaderCircle } from 'lucide-react';
import type { CompileStatus } from '../compile/compiler.ts';
import type { PlacedError } from '../compile/place.ts';
import { compileState, whereLine } from '../compile/status.ts';
import { blockPos } from '../editor/errors.ts';
import { kindLabel } from '../editor/schema.ts';
import { describe } from './ErrorNote.tsx';

const ICONS = {
  ok: <CircleCheck size={15} aria-hidden />,
  stale: <CircleDashed size={15} aria-hidden />,
  busy: <LoaderCircle size={15} aria-hidden className="spin" />,
  fetching: <LoaderCircle size={15} aria-hidden className="spin" />,
  errors: <CircleAlert size={15} aria-hidden />,
  failed: <CircleAlert size={15} aria-hidden />,
  'no-tex': <CircleAlert size={15} aria-hidden />,
  unknown: null,
};

// Selects the block with this id and brings it into view.
export function goToBlock(editor: Editor, id: string) {
  const { state, view } = editor;
  const pos = blockPos(state.doc, id);
  if (pos === null) return;
  const node = state.doc.nodeAt(pos)!;
  const sel = node.isAtom ? NodeSelection.create(state.doc, pos) : TextSelection.near(state.doc.resolve(pos + 1));
  view.dispatch(state.tr.setSelection(sel));
  (view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: 'center' });
  view.focus();
}

// `onClose(back)`: back is true for Esc, which puts the focus back on the
// toolbar's button.
function ErrorList({ editor, errors, onClose }: { editor: Editor; errors: PlacedError[]; onClose: (back?: boolean) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const kindOf = (id: string) => {
    const pos = blockPos(editor.state.doc, id);
    const node = pos === null ? null : editor.state.doc.nodeAt(pos);
    return node ? kindLabel(node.type.name, node.attrs) : null;
  };
  return (
    <div
      className="popover error-list"
      role="dialog"
      aria-label="Errors from TeX"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose(true);
        }
      }}
    >
      {errors.map((e, i) => {
        const id = e.where.kind === 'block' ? e.where.id : null;
        return (
          <button
            key={i}
            ref={i === 0 ? first : undefined}
            type="button"
            tabIndex={0}
            className="pop-item error-item"
            disabled={id === null || blockPos(editor.state.doc, id) === null}
            onClick={() => {
              onClose();
              if (id) goToBlock(editor, id);
            }}
          >
            <span className="err-where">{whereLine(e, kindOf)}</span>
            <span className="err-msg">{describe(e)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function CompileState({ editor, status, onNoTex, onFailure }: { editor: Editor; status: CompileStatus; onNoTex: () => void; onFailure: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const state = compileState(status);

  // A click anywhere else closes the list.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener('mousedown', away);
    return () => removeEventListener('mousedown', away);
  }, [open]);
  if (open && state.kind !== 'errors') setOpen(false);

  const icon = ICONS[state.kind];
  if (state.kind === 'unknown') return <div className="compile-state" />;
  if (state.kind === 'errors' || state.kind === 'failed' || state.kind === 'no-tex') {
    const click = state.kind === 'errors' ? () => setOpen(!open) : state.kind === 'failed' ? onFailure : onNoTex;
    return (
      <div className="compile-state-box" ref={box}>
        <button
          ref={button}
          type="button"
          tabIndex={0}
          className="compile-state bad"
          aria-haspopup={state.kind === 'errors' ? 'dialog' : undefined}
          aria-expanded={state.kind === 'errors' ? open : undefined}
          title={state.kind === 'errors' ? `${state.text}: show them` : state.text}
          onClick={click}
        >
          {icon} <span className="lbl">{state.text}</span>
        </button>
        {open && (
          <ErrorList
            editor={editor}
            errors={status.errors}
            onClose={(back) => {
              setOpen(false);
              if (back) button.current?.focus();
            }}
          />
        )}
      </div>
    );
  }
  return (
    <div className={`compile-state ${state.kind}`} role="status" title={state.text}>
      {icon} <span className="lbl">{state.text}</span>
    </div>
  );
}
