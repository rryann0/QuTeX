// A theorem block (docs/SPEC.md, "Theorem"): its heading as the document
// prints it ("Theorem 1 (Grover)." in amsthm's look, "Theorem 1 (Grover)" in
// plain LaTeX's, "Theorem 1 (Grover):" in IEEEtran's), run in before its
// first line, then its body, typed here: paragraphs, equations, lists and
// raw LaTeX. A proof ends with its box.
//
// With the cursor in it, its heading is changed in place (round 1's look B,
// his pick of 2026-12-09): the kind's name is a menu, the note is typed in
// its brackets and the label follows the heading, where \label sits in the
// source, each in the heading's own type. Three panes' Selected block has
// the same fields (TheoremInspector.tsx).

import { useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactNode, RefObject } from 'react';
import { NodeViewContent, NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import { parseInline } from '../../latex/inline.ts';
import type { Inline } from '../../latex/model.ts';
import { noteFits } from '../../latex/theorem.ts';
import { mathHtml } from '../katex.ts';
import type { TheoremHeading } from '../plugins.ts';
import { labelProblemIn } from '../circuits.ts';
import { withKets } from '../notation.ts';
import { changeTheorem, kindsOffered, theoremsIn } from '../theorems.ts';
import { pieceLook } from './TexView.tsx';
import { TextField } from '../../view/CircuitFields.tsx';

// A note's LaTeX as the PDF prints it: text, its styles and math, and a \ref
// or \cite as its number (as the text's own do); anything else as LaTeX.
function NoteText({ note, refs }: { note: string; refs: Record<string, string> }) {
  const nodes = parseInline(note, 'strict');
  if (!nodes) return <code className="thm-note-tex">{note}</code>;
  return <InlineText nodes={nodes} refs={refs} />;
}
// Text as it prints, its math drawn; also the outline's rows.
export const InlineText = ({ nodes, refs }: { nodes: Inline[]; refs: Record<string, string> }) => <>{nodes.map((n, i) => inline(n, i, refs))}</>;
function inline(n: Inline, key: number, refs: Record<string, string>): ReactNode {
  let out: ReactNode;
  if (n.type === 'text') out = n.text;
  else if (n.type === 'math') {
    const html = mathHtml(n.latex, false);
    out = html ? <span className="math" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{n.latex}</code>;
  } else if (n.type === 'tex') {
    const { html } = pieceLook(n.latex, refs);
    out = html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : null;
  } else if (n.type === 'footnote') return null;
  else out = <span className="thm-note-ref" title={n.key}>{refs[`${n.command}:${n.key}`] ?? '??'}</span>;
  for (const m of n.marks) out = m === 'bold' ? <b>{out}</b> : <i>{out}</i>;
  return <span key={key}>{out}</span>;
}

// The heading as printed. `note`: what stands in the note's place (the
// note's text, or the field typing it in place); `kind`: what stands in the
// name's place (the kind's menu, in place), in the same type as the name.
//
// In place, a heading too long for its line (a long note, Three panes) breaks
// only between its parts: the kind's menu stays with its number, and the
// note's field with its brackets and the stop after them (the real-app trial
// found ")" alone at the start of a line).
function Heading({ h, note, kind }: { h: TheoremHeading; note: ReactNode | null; kind?: ReactNode }) {
  const keep = (part: ReactNode) => (kind ? <span className="thm-keep">{part}</span> : part);
  const num = h.number ? ` ${h.number}` : '';
  const name = keep(
    <>
      {kind ?? h.title}
      {num}
    </>,
  );
  if (h.proof) {
    const punct = h.look === 'ieee' ? ':' : '.';
    // A proof's own title replaces "Proof"; in place both show, to change.
    if (kind)
      return (
        <i className="thm-name">
          {kind}{' '}
          {keep(
            <>
              ({note}){punct}
            </>,
          )}
        </i>
      );
    return (
      <i className="thm-name">
        {note ?? 'Proof'}
        {punct}
      </i>
    );
  }
  // The note in its brackets, with what follows them.
  const bracket = (end: ReactNode) =>
    note !== null ? (
      <>
        {' '}
        {keep(
          <>
            ({note}){end}
          </>,
        )}
      </>
    ) : (
      end
    );
  if (h.look === 'ieee')
    return (
      <i className="thm-name">
        {name}
        {bracket(':')}
      </i>
    );
  if (h.look === 'latex')
    return (
      <b className="thm-name">
        {name}
        {bracket(null)}
      </b>
    );
  // amsthm's remark style: the name in italics, its number upright.
  if (h.style === 'remark')
    return (
      <span className="thm-name">
        {keep(
          <>
            <i>{kind ?? h.title}</i>
            {num}
          </>,
        )}
        {bracket('.')}
      </span>
    );
  return (
    <span className="thm-name">
      <b>{name}</b>
      {bracket(<b>.</b>)}
    </span>
  );
}

const noteProblem = (v: string) => (noteFits(v) ? null : 'A note can’t hold an unclosed brace, a ] outside braces or a blank line.');

// The kind menu: the usual kinds, the document's own, and Proof.
export function KindSelect({ editor, id, env, className }: { editor: Editor; id: string; env: string; className?: string }) {
  const kinds = kindsOffered(theoremsIn(editor.state));
  const known = kinds.some((k) => k.env === env);
  return (
    <select
      className={className}
      aria-label="Kind"
      value={env}
      tabIndex={0}
      onChange={(e) => changeTheorem(editor.view, id, { env: e.target.value })}
    >
      {!known && <option value={env}>{env}</option>}
      {kinds.map((k) => (
        <option key={k.env} value={k.env}>
          {k.title}
        </option>
      ))}
    </select>
  );
}

export function TheoremFields({ editor, id, note, label }: { editor: Editor; id: string; note: string | null; label: string | null }) {
  return (
    <>
      <TextField
        key={`n-${id}`}
        label="Note"
        name="note"
        value={note ?? ''}
        problem={noteProblem}
        typed={withKets}
        onValue={(v) => changeTheorem(editor.view, id, { note: v || null })}
      />
      <TextField key={`l-${id}`} label="Label" name="label" value={label ?? ''} problem={labelProblemIn(editor.state, label)} onValue={(v) => changeTheorem(editor.view, id, { label: v || null })} />
    </>
  );
}

// A field in the heading: what is typed is written when ↩ or a click leaves
// it, and Esc puts the old value back. ↩ and Esc hand the cursor back to the
// text; the blur that follows writes nothing more (it would write the draft
// Esc dropped, from inside the editor's own focus change). What can't be
// written (a note with a ] outside braces, a label with a space) stays,
// edged in red with the reason as its tooltip, until it is fixed or Esc
// drops it, as Selected block's fields keep it (the real-app trial found ↩
// dropping it without a word). `hold` keeps the fields up meanwhile, once the
// cursor is in another block.
function useHeadingField(editor: Editor, value: string | null, problemOf: (v: string) => string | null, write: (v: string) => void, hold: (on: boolean) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const handled = useRef(false);
  const problem = draft === null ? null : problemOf(draft);
  const give = () => {
    const skip = handled.current;
    handled.current = false;
    if (!skip && draft !== null && problem) return hold(true);
    if (!skip && draft !== null) write(draft.trim());
    setDraft(null);
    hold(false);
  };
  const back = (keep: boolean) => {
    if (keep) give();
    handled.current = true;
    setDraft(null);
    editor.commands.focus();
  };
  const shown = draft ?? value ?? '';
  return {
    shown,
    setDraft,
    props: {
      value: shown,
      spellCheck: false,
      tabIndex: 0,
      'aria-invalid': problem ? true : undefined,
      title: problem ?? undefined,
      onChange: (e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
      onFocus: () => (handled.current = false),
      onBlur: give,
      onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          if (e.key === 'Enter' && problem) return;
          back(e.key === 'Enter');
        }
      },
    },
  };
}

// The note, typed in its brackets: as wide as what it holds.
function NoteInPlace({ editor, id, note, hold }: { editor: Editor; id: string; note: string | null; hold: (on: boolean) => void }) {
  const f = useHeadingField(editor, note, noteProblem, (v) => changeTheorem(editor.view, id, { note: v || null }), hold);
  return (
    <input
      className="thm-note-in"
      aria-label="Note"
      placeholder="note"
      size={Math.max(4, f.shown.length + 1)}
      {...f.props}
      onChange={(e) => f.setDraft(withKets(e.target, f.shown))}
    />
  );
}

function LabelInPlace({ editor, id, label, hold }: { editor: Editor; id: string; label: string | null; hold: (on: boolean) => void }) {
  const f = useHeadingField(editor, label, labelProblemIn(editor.state, label), (v) => changeTheorem(editor.view, id, { label: v || null }), hold);
  return (
    <label className="thm-label-in">
      <span>Label</span>
      <input placeholder="none" size={Math.max(6, f.shown.length + 1)} {...f.props} />
    </label>
  );
}

// Whether the heading takes more than a line (a long note; its fields in a
// narrow window). It is then as wide as the theorem, and the text's first
// block starts under it (styles.css, data-wraps), where its first line is:
// the Mac's WebKit draws the cursor on a first line below a float from the
// block's top, as tall as the heading and the line together (found in the
// real app, v0.5 step 2).
function useWraps(heading: RefObject<HTMLSpanElement | null>): boolean {
  const [wraps, setWraps] = useState(false);
  useLayoutEffect(() => {
    const el = heading.current;
    if (!el) return;
    const measure = () => {
      const line = parseFloat(getComputedStyle(el).getPropertyValue('--thm-line'));
      setWraps(line > 0 && el.getBoundingClientRect().height > line * 1.5);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [heading]);
  return wraps;
}

export function TheoremView(props: ReactNodeViewProps) {
  const { node, editor, decorations } = props;
  const id = node.attrs.id as string;
  const env = node.attrs.env as string;
  const label = node.attrs.label as string | null;
  const h = (decorations.find((x) => x.spec?.theorem)?.spec.theorem as TheoremHeading | undefined) ?? {
    look: 'amsthm',
    proof: false,
    title: env,
    style: 'plain',
    number: '',
    note: node.attrs.note as string | null,
    refs: {},
  };
  const note = h.note;
  const current = decorations.some((x) => x.spec?.current);
  const headingEl = useRef<HTMLSpanElement>(null);
  const wraps = useWraps(headingEl);
  const [holdNote, setHoldNote] = useState(false);
  const [holdLabel, setHoldLabel] = useState(false);
  let heading: ReactNode;
  if (current || holdNote || holdLabel) {
    const kind = <KindSelect editor={editor} id={id} env={env} className="thm-kind-in" />;
    // Each part in place, punctuated as the document prints it.
    heading = (
      <>
        <Heading h={h} note={<NoteInPlace editor={editor} id={id} note={note} hold={setHoldNote} />} kind={kind} />
        <LabelInPlace editor={editor} id={id} label={label} hold={setHoldLabel} />
      </>
    );
  } else heading = <Heading h={h} note={note !== null ? <NoteText note={note} refs={h.refs} /> : null} />;
  return (
    <NodeViewWrapper className="b-thm-view">
      <span ref={headingEl} className="thm-h" contentEditable={false} data-wraps={wraps || undefined}>
        {heading}
      </span>
      <NodeViewContent className="thm-body" />
    </NodeViewWrapper>
  );
}
