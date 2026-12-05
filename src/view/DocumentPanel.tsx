// The Document panel (docs/SPEC.md, "The preamble"), opened from the file
// name in the toolbar, or with Enter or a double click on the title block.
// \title{}, \author{} and \date{} show as fields when each sits on one line;
// the document class and the rest of the preamble are a code box, with the
// fields' lines left out of it. Every change goes to the window, which saves
// and compiles it like any other edit; the title block redraws as you type.
// The code box has its own undo (⌘Z while typing in it).
//
// It is a column on the window's right (look B of three, his pick of
// 2026-12-05); in Three panes it takes the right pane's place while open.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { X } from 'lucide-react';
import { Annotation, EditorState, RangeSetBuilder, StateField } from '@codemirror/state';
import { Decoration, EditorView, keymap } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { latexLanguage } from '../editor/codemirror.ts';
import { changeField, fieldLines, splitPreamble } from '../latex/preamble.ts';
import type { FieldName } from '../latex/preamble.ts';

const LABELS: Record<FieldName, string> = { title: 'Title', author: 'Author', date: 'Date' };
const HINTS: Partial<Record<FieldName, string>> = {
  date: '\\today prints the day it compiles. Empty prints no date.',
};

// ---- The code box -------------------------------------------------------------

// A change that came from the editor's document (undo, a field), not typed here.
const syncing = Annotation.define<boolean>();

// The fields' lines, hidden and kept from being changed here.
function hide(text: string): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (const f of fieldLines(text).sort((x, y) => x.lineFrom - y.lineFrom)) b.add(f.lineFrom, f.lineTo, Decoration.replace({ block: true }));
  return b.finish();
}
const fieldLinesHidden = StateField.define<DecorationSet>({
  create: (state) => hide(state.doc.toString()),
  update: (deco, tr) => (tr.docChanged ? hide(tr.state.doc.toString()) : deco),
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
});
const keepFieldLines = EditorState.changeFilter.of((tr) => {
  const ranges: number[] = [];
  tr.startState.field(fieldLinesHidden).between(0, tr.startState.doc.length, (from, to) => void ranges.push(from, to));
  return ranges.length ? ranges : true;
});

// The smallest change that turns `a` into `b`, so the cursor stays put.
function diff(a: string, b: string) {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { from: s, to: a.length - e, insert: b.slice(s, b.length - e) };
}

function PreambleCode({ preamble, onChange, focus }: { preamble: string; onChange: (p: string) => void; focus: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // The text after the code box's part, kept while the panel is open, so a
  // blank line typed at the end stays.
  const tail = useRef(splitPreamble(preamble).tail);
  const changed = useRef(onChange);
  useLayoutEffect(() => {
    changed.current = onChange;
  });

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: splitPreamble(preamble).code,
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          ...latexLanguage,
          fieldLinesHidden,
          keepFieldLines,
          EditorView.contentAttributes.of({ 'aria-label': 'Preamble, as LaTeX' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.annotation(syncing))) changed.current(u.state.doc.toString() + tail.current);
          }),
        ],
      }),
    });
    view.current = v;
    if (focus) v.focus();
    return () => v.destroy();
    // The view lives as long as the panel; later text arrives below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The preamble changed elsewhere (a field, undo): show it.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const now = v.state.doc.toString();
    if (now + tail.current === preamble) return;
    let code: string;
    if (preamble.endsWith(tail.current)) code = preamble.slice(0, preamble.length - tail.current.length);
    else ({ code, tail: tail.current } = splitPreamble(preamble));
    v.dispatch({ changes: diff(now, code), filter: false, annotations: syncing.of(true) });
  }, [preamble]);

  return <div className="codebox dp-code" ref={host} />;
}

// ---- Fields -----------------------------------------------------------------

function Field({ name, value, preamble, onChange, inputRef }: { name: FieldName; value: string; preamble: string; onChange: (p: string) => void; inputRef?: RefObject<HTMLInputElement | null> }) {
  // Text that can't go into the preamble yet stays here until it can.
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value;
  const tried = draft === null ? null : changeField(preamble, name, draft);
  const problem = tried && 'problem' in tried ? tried.problem : null;
  return (
    <label className="field dp-field">
      <span>{LABELS[name]}</span>
      <input
        ref={inputRef}
        type="text"
        tabIndex={0}
        aria-label={LABELS[name]}
        spellCheck={name === 'title'}
        value={shown}
        aria-invalid={problem !== null}
        onChange={(e) => {
          const v = e.target.value;
          const next = changeField(preamble, name, v);
          if ('preamble' in next) {
            setDraft(null);
            onChange(next.preamble);
          } else setDraft(v);
        }}
      />
      {problem ? <em className="dp-problem">{problem}</em> : HINTS[name] && <em className="dp-hint">{HINTS[name]}</em>}
    </label>
  );
}

// ---- The panel --------------------------------------------------------------

export function DocumentPanel(props: {
  preamble: string | null; // null: the file has none
  onChange: (preamble: string) => void;
  field: FieldName | null; // the field to start in
  onClose: () => void; // Esc or ×, which put the focus back
}) {
  const { preamble, onClose } = props;
  const first = useRef<HTMLInputElement>(null);
  const fields = preamble === null ? [] : fieldLines(preamble);
  const start = props.field && fields.some((f) => f.name === props.field) ? props.field : (fields[0]?.name ?? null);

  const setPreamble = props.onChange;

  useLayoutEffect(() => {
    first.current?.focus();
    first.current?.select();
  }, []);

  const body: ReactNode =
    preamble === null ? (
      <p className="muted">This file has no preamble: it has no \begin{'{document}'}, as with a part of a document meant for \input.</p>
    ) : (
      <>
        {fields.map((f) => (
          <Field
            key={f.name}
            name={f.name}
            value={f.value}
            preamble={preamble}
            inputRef={f.name === start ? first : undefined}
            onChange={setPreamble}
          />
        ))}
        <div className="field dp-field">
          <span>Preamble</span>
          <PreambleCode preamble={preamble} onChange={setPreamble} focus={start === null} />
          <em className="dp-hint">
            {fields.length ? 'The document class and packages. The fields above are left out here.' : 'The document class and packages.'} QuTeX adds a
            \usepackage line when a block needs one.
          </em>
        </div>
      </>
    );

  return (
    <div
      className="doc-panel"
      role="dialog"
      aria-label="Document"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="dp-head">
        <span className="pane-title">Document</span>
        <div className="spacer" />
        <button type="button" tabIndex={0} className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={onClose}>
          <X size={16} aria-hidden />
        </button>
      </header>
      <div className="dp-body">{body}</div>
    </div>
  );
}
