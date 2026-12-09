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

import { useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactNode } from 'react';
import { NodeViewContent, NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import { parseInline } from '../../latex/inline.ts';
import type { Inline } from '../../latex/model.ts';
import { labelProblem } from '../../latex/circuit.ts';
import { noteFits } from '../../latex/theorem.ts';
import { mathHtml } from '../katex.ts';
import type { TheoremHeading } from '../plugins.ts';
import { changeTheorem, kindsOffered, theoremsIn } from '../theorems.ts';
import { TextField } from '../../view/CircuitFields.tsx';

// A note's LaTeX as the PDF prints it: text, its styles and math, and a \ref
// or \cite as its number (as the text's own do); anything else as LaTeX.
function NoteText({ note, refs }: { note: string; refs: Record<string, string> }) {
  const nodes = parseInline(note);
  if (!nodes) return <code className="thm-note-tex">{note}</code>;
  return <>{nodes.map((n, i) => inline(n, i, refs))}</>;
}
function inline(n: Inline, key: number, refs: Record<string, string>): ReactNode {
  let out: ReactNode;
  if (n.type === 'text') out = n.text;
  else if (n.type === 'math') {
    const html = mathHtml(n.latex, false);
    out = html ? <span className="math" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{n.latex}</code>;
  } else out = <span className="thm-note-ref" title={n.key}>{refs[`${n.command}:${n.key}`] ?? '??'}</span>;
  for (const m of n.marks) out = m === 'bold' ? <b>{out}</b> : <i>{out}</i>;
  return <span key={key}>{out}</span>;
}

// The heading as printed. `note`: what stands in the note's place (the
// note's text, or the field typing it in place); `kind`: what stands in the
// name's place (the kind's menu, in place), in the same type as the name.
function Heading({ h, note, kind }: { h: TheoremHeading; note: ReactNode | null; kind?: ReactNode }) {
  const name = kind ?? h.title;
  const num = h.number ? ` ${h.number}` : '';
  if (h.proof) {
    const punct = h.look === 'ieee' ? ':' : '.';
    // A proof's own title replaces "Proof"; in place both show, to change.
    if (kind)
      return (
        <i className="thm-name">
          {kind} ({note}){punct}
        </i>
      );
    return (
      <i className="thm-name">
        {note ?? 'Proof'}
        {punct}
      </i>
    );
  }
  const bracket = note !== null ? <> ({note})</> : null;
  if (h.look === 'ieee')
    return (
      <i className="thm-name">
        {name}
        {num}
        {bracket}:
      </i>
    );
  if (h.look === 'latex')
    return (
      <b className="thm-name">
        {name}
        {num}
        {bracket}
      </b>
    );
  if (h.style === 'remark')
    return (
      <span className="thm-name">
        <i>{name}</i>
        {num}
        {bracket}.
      </span>
    );
  return (
    <span className="thm-name">
      <b>
        {name}
        {num}
      </b>
      {bracket}
      <b>.</b>
    </span>
  );
}

const noteProblem = (v: string) => (noteFits(v) ? null : 'A note can’t hold a ] outside braces or a blank line.');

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
        onValue={(v) => changeTheorem(editor.view, id, { note: v || null })}
      />
      <TextField key={`l-${id}`} label="Label" name="label" value={label ?? ''} problem={labelProblem} onValue={(v) => changeTheorem(editor.view, id, { label: v || null })} />
    </>
  );
}

// Look B's note, typed in its brackets: as wide as what it holds.
// A field in the heading: what is typed is written when ↩ or a click leaves
// it, and Esc puts the old value back. ↩ and Esc hand the cursor back to the
// text; the blur that follows writes nothing more (it would write the draft
// Esc dropped, from inside the editor's own focus change).
function useHeadingField(editor: Editor, value: string | null, write: (v: string) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const handled = useRef(false);
  const give = () => {
    if (!handled.current && draft !== null) write(draft);
    handled.current = false;
    setDraft(null);
  };
  const back = (keep: boolean) => {
    if (keep) give();
    handled.current = true;
    setDraft(null);
    editor.commands.focus();
  };
  const shown = draft ?? value ?? '';
  return {
    draft,
    shown,
    props: {
      value: shown,
      spellCheck: false,
      tabIndex: 0,
      onChange: (e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
      onFocus: () => (handled.current = false),
      onBlur: give,
      onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          back(e.key === 'Enter');
        }
      },
    },
  };
}

function NoteInPlace({ editor, id, note }: { editor: Editor; id: string; note: string | null }) {
  const f = useHeadingField(editor, note, (v) => {
    if (noteFits(v)) changeTheorem(editor.view, id, { note: v.trim() || null });
  });
  return <input className="thm-note-in" aria-label="Note" placeholder="note" size={Math.max(4, f.shown.length + 1)} {...f.props} />;
}

function LabelInPlace({ editor, id, label }: { editor: Editor; id: string; label: string | null }) {
  const f = useHeadingField(editor, label, (v) => {
    if (!labelProblem(v)) changeTheorem(editor.view, id, { label: v.trim() || null });
  });
  const problem = f.draft === null ? null : labelProblem(f.draft);
  return (
    <label className="thm-label-in">
      <span>Label</span>
      <input aria-invalid={problem ? true : undefined} placeholder="none" size={Math.max(6, f.shown.length + 1)} {...f.props} />
    </label>
  );
}

export function TheoremView(props: ReactNodeViewProps) {
  const { node, editor, decorations } = props;
  const id = node.attrs.id as string;
  const env = node.attrs.env as string;
  const note = node.attrs.note as string | null;
  const label = node.attrs.label as string | null;
  const h = (decorations.find((x) => x.spec?.theorem)?.spec.theorem as TheoremHeading | undefined) ?? {
    look: 'amsthm',
    proof: false,
    title: env,
    style: 'plain',
    number: '',
    refs: {},
  };
  const current = decorations.some((x) => x.spec?.current);
  let heading: ReactNode;
  if (current) {
    const kind = <KindSelect editor={editor} id={id} env={env} className="thm-kind-in" />;
    // Each part in place, punctuated as the document prints it.
    heading = (
      <>
        <Heading h={h} note={<NoteInPlace editor={editor} id={id} note={note} />} kind={kind} />
        <LabelInPlace editor={editor} id={id} label={label} />
      </>
    );
  } else heading = <Heading h={h} note={note !== null ? <NoteText note={note} refs={h.refs} /> : null} />;
  return (
    <NodeViewWrapper className="b-thm-view">
      <span className="thm-h" contentEditable={false}>
        {heading}
      </span>
      <NodeViewContent className="thm-body" />
    </NodeViewWrapper>
  );
}
