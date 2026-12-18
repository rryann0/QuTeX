// A circuit block's settings and buttons (docs/SPEC.md, "Circuit"), shared by
// Page's settings panel on the block and Three panes' Selected block (the
// approved mockup, mockups/src/Chrome.tsx): Copy as quantikz, Save as .tex
// figure, Caption (as LaTeX), Label, Placement, Full width, the OpenQASM and
// the quantikz it writes. A field holding text that can't go into the file
// yet keeps it, with the reason under it, as the Document panel's fields do.

import { useContext, useEffect, useId, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { Check, Copy, FileDown, Pencil } from 'lucide-react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import type { CircuitData } from '../latex/model.ts';
import { PLACEMENTS, figureFile, figureFileName, quantikzCopy, quantikzFor } from '../latex/circuit.ts';
import { parseInline } from '../latex/inline.ts';
import { fieldProblem } from '../latex/preamble.ts';
import { readQasm } from '../circuit/qasm.ts';
import { nodeData } from '../editor/convert.ts';
import { changeCircuit, circuitAt, labelProblemIn, setCaption } from '../editor/circuits.ts';
import { changeHistogram } from '../editor/histograms.ts';
import { changeImage } from '../editor/images.ts';
import { changeBloch } from '../editor/bloch.ts';
import { setTableSettings } from '../editor/tables.ts';
import type { RunOptions } from '../editor/histograms.ts';
import { CircuitContext, useRunOptions } from '../editor/views/circuitContext.ts';
import { CodeBox } from './CodeBox.tsx';

// The node's attributes the fields show: any figure's, and a circuit's.
export interface FigureAttrs {
  id: string;
  label: string | null;
  placement: string | null;
  wide: boolean;
}
export interface CircuitAttrs extends FigureAttrs {
  qasm: string;
}

// A figure's label, placement or width changed: a circuit's, a histogram's,
// an image's or a Bloch sphere's; a table's too.
type FigureChange = { label?: string | null; placement?: string | null; wide?: boolean };
function changeFigure(editor: Editor, id: string, change: FigureChange, opts: RunOptions) {
  const at = circuitAt(editor.state, id);
  if (at?.node.type.name === 'histogram') void changeHistogram(editor.view, id, change, opts);
  else if (at?.node.type.name === 'image') changeImage(editor.view, id, change);
  else if (at?.node.type.name === 'bloch') changeBloch(editor.view, id, change);
  else if (at?.node.type.name === 'table') setTableSettings(editor.view, id, change);
  else changeCircuit(editor.view, id, change);
}

const data = (editor: Editor, id: string): CircuitData | null => {
  const at = circuitAt(editor.state, id);
  const d = at && nodeData(at.node);
  return d?.kind === 'circuit' ? d : null;
};

// ---- The buttons --------------------------------------------------------------

const COPIED_MS = 2000;

export function CopySave({ editor, id }: { editor: Editor; id: string }) {
  const ctx = useContext(CircuitContext);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);
  if (!ctx) return null;
  const copy = async () => {
    const d = data(editor, id);
    if (!d) return;
    try {
      await ctx.actions.copy(quantikzCopy(d.qasm));
      setCopied(true);
    } catch (e) {
      ctx.actions.note(`Couldn’t copy: ${String(e)}`, true);
    }
  };
  const save = async () => {
    const d = data(editor, id);
    if (!d) return;
    const name = await ctx.actions.saveFile(figureFileName(d.label), figureFile(d));
    if (name) ctx.actions.note(`Saved the figure as ${name}`);
  };
  return (
    <>
      <button type="button" tabIndex={0} className="text-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => void copy()}>
        {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? 'Copied' : 'Copy as quantikz'}
      </button>
      <button type="button" tabIndex={0} className="text-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => void save()}>
        <FileDown size={14} aria-hidden /> Save as .tex figure
      </button>
    </>
  );
}

// Edit circuit: opens the circuit editor at the window's foot on this circuit,
// or, when it is open on it already ("Editing below"), puts the keys back in
// its grid.
export function EditCircuitButton({ id, className }: { id: string; className?: string }) {
  const ctx = useContext(CircuitContext);
  if (!ctx) return null;
  const open = ctx.editing === id;
  return (
    <button
      type="button"
      tabIndex={0}
      className={className}
      aria-pressed={open}
      title={open ? 'The circuit editor is open below' : 'Edit the circuit in the editor below'}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => ctx.edit(id)}
    >
      <Pencil size={14} aria-hidden /> {open ? 'Editing below' : 'Edit circuit'}
    </button>
  );
}

// ---- Fields ---------------------------------------------------------------------

// A text field that holds what can't be used yet, with the reason. With
// `onLeave` the value is given on Return or on leaving the box, not at each
// key (a histogram's shots and seed, where each new value is a run), and
// what was typed shows until the block has it, or the run is refused.
export function TextField(props: {
  label: string;
  value: string;
  problem: (v: string) => string | null;
  onValue: (v: string) => void | Promise<boolean>;
  name: string;
  onLeave?: boolean;
  typed?: (input: HTMLInputElement, was: string) => string; // what a key makes of the text (withKets)
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [sent, setSent] = useState<{ from: string } | null>(null);
  const hint = useId();
  if (sent && props.value !== sent.from) {
    setSent(null);
    setDraft(null);
  }
  const shown = draft ?? props.value;
  const problem = draft === null ? null : props.problem(draft);
  const give = () => {
    if (draft === null || props.problem(draft)) return;
    if (draft.trim() === props.value) return setDraft(null);
    setSent({ from: props.value });
    void Promise.resolve(props.onValue(draft.trim())).then((ok) => {
      if (ok === false) {
        setSent(null);
        setDraft(null);
      }
    });
  };
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type="text"
        name={props.name}
        spellCheck={false}
        value={shown}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? hint : undefined}
        onChange={(e) => {
          const v = props.typed?.(e.target, shown) ?? e.target.value;
          setDraft(v);
          setSent(null);
          if (!props.onLeave && !props.problem(v)) props.onValue(v);
        }}
        onKeyDown={(e) => {
          if (props.onLeave && e.key === 'Enter') {
            e.preventDefault();
            give();
          }
        }}
        onBlur={() => {
          if (props.onLeave) give();
          else if (draft !== null && !props.problem(draft)) setDraft(null);
        }}
      />
      {problem && (
        <span className="field-problem" id={hint}>
          {problem}
        </span>
      )}
    </label>
  );
}

export function LabelField({ editor, attrs }: { editor: Editor; attrs: FigureAttrs }) {
  const opts = useRunOptions();
  return (
    <TextField
      label="Label"
      name="label"
      value={attrs.label ?? ''}
      problem={labelProblemIn(editor.state, attrs.label ?? null)}
      onValue={(v) => changeFigure(editor, attrs.id, { label: v || null }, opts)}
    />
  );
}

export function PlacementField({ editor, attrs }: { editor: Editor; attrs: FigureAttrs }) {
  const opts = useRunOptions();
  const p = attrs.placement;
  const known = p === null || PLACEMENTS.some((o) => o.value === p);
  return (
    <label className="field">
      <span>Placement</span>
      <select name="placement" value={p ?? ''} onChange={(e) => changeFigure(editor, attrs.id, { placement: e.target.value || null }, opts)}>
        {p === null && <option value="">LaTeX decides</option>}
        {!known && <option value={p}>[{p}], as in the file</option>}
        {PLACEMENTS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// In a two-column document (or for a figure already across both columns).
// A click on it leaves the page's text selection alone: in Page it sits in the
// document, where WebKit would otherwise move the selection to the click.
export function WideField({ editor, attrs }: { editor: Editor; attrs: FigureAttrs }) {
  const opts = useRunOptions();
  return (
    <label className="tickbox" onMouseDown={(e) => e.preventDefault()}>
      <input
        type="checkbox"
        tabIndex={0}
        name="wide"
        checked={attrs.wide}
        onChange={(e) => changeFigure(editor, attrs.id, { wide: e.target.checked }, opts)}
      />
      <span>
        Full width
        <span className="muted"> Across both columns, at the top of a page</span>
      </span>
    </label>
  );
}

// Label, Placement and Full width: Page's settings panel.
export function FigureFields({ editor, attrs }: { editor: Editor; attrs: FigureAttrs }) {
  const ctx = useContext(CircuitContext);
  return (
    <>
      <div className="field-row">
        <LabelField editor={editor} attrs={attrs} />
        <PlacementField editor={editor} attrs={attrs} />
      </div>
      {(ctx?.twoColumn || attrs.wide) && <WideField editor={editor} attrs={attrs} />}
    </>
  );
}

// Why a caption typed as LaTeX can't go into the figure yet.
function captionProblem(v: string): string | null {
  return fieldProblem(v) ?? (parseInline(v) ? null : 'LaTeX can’t take this in a caption: an &, _ or ^ outside $…$, an open $, or a display. Write \\& or \\_ for the character.');
}

export function CaptionField({ editor, id, caption }: { editor: Editor; id: string; caption: string }) {
  return (
    <TextField
      label="Caption"
      name="caption"
      value={caption}
      problem={captionProblem}
      onValue={(v) => setCaption(editor.view, id, parseInline(v) ?? [])}
    />
  );
}

// The circuit as OpenQASM 2, typed or pasted: it goes into the figure each
// time it reads; until then the figure keeps the last circuit that did.
export function QasmField({ editor, attrs }: { editor: Editor; attrs: CircuitAttrs }) {
  const host = useRef<HTMLDivElement>(null);
  const cm = useRef<EditorView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const hint = useId();
  const { id } = attrs;
  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: attrs.qasm,
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          lineNumbers(),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': 'Circuit as OpenQASM 2', 'aria-describedby': hint }),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            const text = u.state.doc.toString().trimEnd();
            const read = readQasm(text);
            if ('error' in read) return setProblem(read.error);
            setProblem(null);
            changeCircuit(editor.view, id, { qasm: text });
          }),
        ],
      }),
    });
    cm.current = view;
    return () => view.destroy();
    // The box lives as long as the block is shown; later changes arrive below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, id]);
  // The circuit changed elsewhere (undo, for one): show it.
  useEffect(() => {
    const v = cm.current;
    if (v && v.state.doc.toString().trimEnd() !== attrs.qasm) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: attrs.qasm } });
  }, [attrs.qasm]);
  return (
    <div className="field">
      <span>Circuit, as OpenQASM 2</span>
      <div className="codebox qasm" ref={host} />
      {problem && (
        <span className="field-problem" id={hint}>
          {problem} The figure keeps the last circuit that read.
        </span>
      )}
    </div>
  );
}

export function QuantikzBox({ qasm }: { qasm: string }) {
  return (
    <div className="field">
      <span>LaTeX it writes</span>
      <CodeBox source={quantikzFor(qasm)} label="quantikz the circuit writes" />
    </div>
  );
}

// ---- A figure edited by hand ------------------------------------------------------

const OFFER = {
  circuit: {
    matches: 'its circuit',
    rewrite: 'Rewrite from the circuit',
    from: 'its OpenQASM, caption and label',
  },
  histogram: {
    matches: 'its counts',
    rewrite: 'Rewrite from the counts',
    from: 'its counts, settings, caption and label',
  },
};

export function HandEditOffer({ kind, onKeep, onRewrite }: { kind: 'circuit' | 'histogram'; onKeep: () => void; onRewrite: () => void }) {
  const w = OFFER[kind];
  return (
    <div className="hand-edit" role="group" aria-label="Figure edited by hand">
      <p className="hand-edit-h">This figure’s LaTeX was changed by hand, so it no longer matches {w.matches}.</p>
      <div className="hand-edit-actions">
        <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(e) => e.preventDefault()} onClick={onKeep}>
          Keep my LaTeX
        </button>
        <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(e) => e.preventDefault()} onClick={onRewrite}>
          {w.rewrite}
        </button>
      </div>
      <p className="muted">
        Keep my LaTeX makes it raw LaTeX. {w.rewrite} writes the figure again from {w.from}, and the changes made by hand are lost.
      </p>
    </div>
  );
}
