// What the circuit block's buttons, fields and keys do to the document
// (docs/SPEC.md, "Circuit").

import { Fragment } from '@tiptap/pm/model';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/core';
import { newId } from '../latex/model.ts';
import type { Inline } from '../latex/model.ts';
import { NEW_CIRCUIT_QASM, labelProblem } from '../latex/circuit.ts';
import { labelFor, leftOutNote, readPasted } from '../circuit/paste.ts';
import { circuitNodeJSON, histogramNodeJSON, inlineJSON } from './convert.ts';
import type { CircuitFields, HistogramFields } from './convert.ts';
import { numbersKey } from './plugins.ts';
import { FIGURES } from './schema.ts';
import { followCircuit } from './histograms.ts';
import { setAttrs } from './attrs.ts';

// The labels the document uses, so a new circuit's is its own.
export function takenLabels(state: EditorState): Set<string> {
  const taken = new Set(numbersKey.getState(state)?.numbers.labels.keys() ?? []);
  state.doc.descendants((n) => {
    if (typeof n.attrs.label === 'string') taken.add(n.attrs.label);
    if (typeof n.attrs.marker === 'string') taken.add(n.attrs.marker); // a figure's marker lines
    if (n.type.name === 'raw' || n.type.name === 'tex') for (const m of String(n.attrs.latex).matchAll(/\\label\{([^{}]*)\}/g)) taken.add(m[1]);
    return true;
  });
  return taken;
}

// Why a block whose label is `own` can't take the label typed, or null.
export const labelProblemIn =
  (state: EditorState, own: string | null) =>
  (label: string): string | null =>
    labelProblem(label) ?? (label && label !== own && takenLabels(state).has(label) ? `Another block has the label ${label}.` : null);

// Where new blocks go: in place of the empty paragraph holding the cursor, or
// after the block holding it.
export function insertionRange(state: EditorState): [number, number] {
  const sel = state.selection;
  if (sel.$from.depth === 0) {
    const at = sel instanceof NodeSelection ? sel.to : sel.from;
    return [at, at];
  }
  const top = sel.$from.node(1);
  const start = sel.$from.before(1);
  if (top.type.name === 'paragraph' && top.content.size === 0) return [start, start + top.nodeSize];
  return [sel.$from.after(1), sel.$from.after(1)];
}

function circuitNode(state: EditorState, qasm: string, label: string): PMNode {
  return state.schema.nodes.circuit.create({ id: newId(), marker: label, label, qasm, placement: 'ht', wide: false });
}

// The meta key of a transaction that adds a circuit to edit at once: the
// window opens the circuit editor on the circuit with that id.
export const OPEN_CIRCUIT = 'qutexOpenCircuit';

// A new, empty circuit (the Circuit button, the insert list, the / menu). The
// circuit editor opens on it, with the keys in its grid (his pick of
// 2026-12-06); the cursor waits in its caption.
export function insertCircuit(view: EditorView) {
  const { state } = view;
  const [from, to] = insertionRange(state);
  const node = circuitNode(state, NEW_CIRCUIT_QASM, labelFor(null, takenLabels(state)));
  const tr = from === to ? state.tr.insert(from, node) : state.tr.replaceWith(from, to, node);
  tr.setSelection(TextSelection.create(tr.doc, from + 1));
  tr.setMeta(OPEN_CIRCUIT, node.attrs.id);
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

// The circuit editor closed: the keyboard goes back to the figure, into its
// caption when it has none yet (to type one), else to the figure selected
// whole, from where ↩ goes to the end of its caption.
export function backToFigure(view: EditorView, id: string) {
  const at = circuitAt(view.state, id);
  if (!at || at.node.type.name !== 'circuit') return void view.focus();
  const tr = view.state.tr;
  tr.setSelection(at.node.content.size === 0 ? TextSelection.create(tr.doc, at.pos + 1) : NodeSelection.create(tr.doc, at.pos));
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

// Pasted text that is OpenQASM becomes circuit blocks; anything else pastes
// as text (false). QSound's download holds several circuits: each small
// enough for a figure becomes a block, labeled from its name, and a notice
// names the rest (decision of 2026-12-05). `note` puts up a notice at the
// bottom of the window.
export function pasteQasm(view: EditorView, text: string, note: ((text: string, problem?: boolean) => void) | null): boolean {
  const pasted = readPasted(text);
  if (!pasted) return false;
  if ('error' in pasted) {
    note?.(`Couldn’t read the pasted OpenQASM. ${pasted.error}`, true);
    return true;
  }
  const left = leftOutNote(pasted.tooBig);
  if (left) note?.(left);
  insertCircuits(view, pasted.circuits, null);
  return true;
}

// Places followed through the document's changes while something takes a
// moment (Qiskit code run after ⌘V): each range's start keeps left of what
// is typed there, its end right.
export interface Followed {
  ranges(): [number, number][];
  stop(): void;
}
export function follow(editor: Editor, ranges: [number, number][]): Followed {
  let now = ranges.map((r) => [...r] as [number, number]);
  const heard = ({ transaction }: { transaction: Transaction }) => {
    if (transaction.docChanged) now = now.map(([a, b]) => [transaction.mapping.map(a, -1), transaction.mapping.map(b, 1)]);
  };
  editor.on('transaction', heard);
  return { ranges: () => now, stop: () => void editor.off('transaction', heard) };
}

// Where blocks go once the wait is over, for a range insertionRange gave:
// the empty paragraph still there, else just after the block now holding
// the place (what was typed there meanwhile stays).
export function placeAfterWait(state: EditorState, [from, to]: [number, number]): [number, number] {
  const node = from < to ? state.doc.nodeAt(from) : null;
  if (node?.type.name === 'paragraph' && node.content.size === 0 && from + node.nodeSize === to) return [from, to];
  const $to = state.doc.resolve(Math.min(to, state.doc.content.size));
  const at = $to.depth === 0 ? $to.pos : $to.after(1);
  return [at, at];
}

// Circuit blocks for `circuits`, each labeled from its name, in place of
// `range` (from a paste that took a moment: Qiskit code run), or at the
// cursor when null.
export function insertCircuits(view: EditorView, circuits: { name: string | null; qasm: string }[], range: [number, number] | null) {
  const { state } = view;
  const taken = takenLabels(state);
  const nodes = circuits.map((c) => {
    const label = labelFor(c.name, taken);
    taken.add(label);
    return circuitNode(state, c.qasm, label);
  });
  if (!nodes.length) return;
  const [from, to] = range ?? insertionRange(state);
  const tr = state.tr.replaceWith(from, to, Fragment.from(nodes));
  // The cursor ends where a paste leaves it, after what was pasted: in the
  // last figure's caption, as in a new circuit.
  const end = from + nodes.reduce((size, n) => size + n.nodeSize, 0) - 1;
  tr.setSelection(TextSelection.create(tr.doc, end));
  view.dispatch(tr.scrollIntoView());
}

// Enter in a caption: a caption is one line, so the cursor goes to the line
// after the figure, which is made when there isn't one to type on.
export function leaveCaption(view: EditorView): boolean {
  const { state } = view;
  const { $from } = state.selection;
  if ($from.depth !== 1 || !FIGURES.has($from.parent.type.name)) return false;
  const after = $from.after(1);
  const next = state.doc.resolve(after).nodeAfter;
  const tr = state.tr;
  if (next?.type.name === 'paragraph' && next.content.size === 0) tr.setSelection(TextSelection.create(tr.doc, after + 1));
  else {
    tr.insert(after, state.schema.nodes.paragraph.create({ id: newId() }));
    tr.setSelection(TextSelection.create(tr.doc, after + 1));
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

// Esc in a caption selects the whole figure, as it does in an equation.
export function selectFigure(view: EditorView): boolean {
  const { $from } = view.state.selection;
  if ($from.depth !== 1 || !FIGURES.has($from.parent.type.name)) return false;
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, $from.before(1))));
  return true;
}

// Enter on a selected figure puts the cursor at the end of its caption.
export function enterCaption(view: EditorView, pos: number): boolean {
  const node = view.state.doc.nodeAt(pos);
  if (!node || !FIGURES.has(node.type.name)) return false;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + node.nodeSize - 1)).scrollIntoView());
  view.focus();
  return true;
}

// ---- Changing a circuit ---------------------------------------------------------

// The circuit with this id and where it is, or null when it's gone.
export function circuitAt(state: EditorState, id: string): { node: PMNode; pos: number } | null {
  let found: { node: PMNode; pos: number } | null = null;
  state.doc.forEach((node, pos) => {
    if (node.attrs.id === id) found = { node, pos };
  });
  return found;
}

export interface CircuitChange {
  qasm?: string;
  label?: string | null;
  placement?: string | null;
  wide?: boolean;
}

// Changes a circuit's settings. Its marker lines name the figure by its label,
// so the marker follows the label while they were the same, the histograms
// run from it follow the marker (histograms.ts), and the document's \ref the
// label (labels.ts). `ownStep`: the change is
// an undo step of its own, as each change in the circuit editor is, however
// quickly the next follows.
export function changeCircuit(view: EditorView, id: string, change: CircuitChange, ownStep = false) {
  const at = circuitAt(view.state, id);
  if (!at || at.node.type.name !== 'circuit') return;
  const a = at.node.attrs;
  const attrs: Record<string, unknown> = { ...a, ...change };
  if ('label' in change && change.label && a.marker === a.label) attrs.marker = change.label;
  if (JSON.stringify(attrs) === JSON.stringify(a)) return;
  const tr = setAttrs(view.state.tr, at.pos, attrs);
  followCircuit(tr, a.marker, attrs.marker as string);
  view.dispatch(ownStep ? closeHistory(tr) : tr);
}

// Puts a caption typed as LaTeX in the Selected block's field into the figure.
export function setCaption(view: EditorView, id: string, caption: Inline[]) {
  const at = circuitAt(view.state, id);
  if (!at || !FIGURES.has(at.node.type.name)) return;
  const content = Fragment.from(inlineJSON(caption).map((j) => view.state.schema.nodeFromJSON(j)));
  if (content.eq(at.node.content)) return;
  view.dispatch(view.state.tr.replaceWith(at.pos + 1, at.pos + at.node.nodeSize - 1, content));
}

// ---- A figure edited by hand ----------------------------------------------------

// Keep my LaTeX: the block becomes raw LaTeX. Its marker lines go, so the file
// opens as raw LaTeX next time too; a circuit's OpenQASM comment lines stay.
export function keepMyLatex(view: EditorView, id: string) {
  const at = circuitAt(view.state, id);
  if (!at || !(at.node.attrs.circuit || at.node.attrs.histogram)) return;
  const latex = String(at.node.attrs.latex);
  const first = latex.indexOf('\n');
  const last = latex.lastIndexOf('\n');
  const kept = first < 0 || last <= first ? latex : latex.slice(first + 1, latex[last - 1] === '\r' ? last - 1 : last);
  const tr: Transaction = view.state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, circuit: null, histogram: null, latex: kept });
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at.pos)));
}

// Rewrite from the circuit: the figure is written again from its OpenQASM,
// caption and label.
export function rewriteFromCircuit(view: EditorView, id: string) {
  const at = circuitAt(view.state, id);
  const fields = at?.node.attrs.circuit as CircuitFields | null | undefined;
  if (!at || !fields) return;
  const node = view.state.schema.nodeFromJSON(circuitNodeJSON(fields, { id, before: at.node.attrs.before }));
  const tr = view.state.tr.replaceWith(at.pos, at.pos + at.node.nodeSize, node);
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at.pos)));
}

// Rewrite from the counts: a histogram edited by hand is written again from
// its counts, settings, caption and label.
export function rewriteFromHistogram(view: EditorView, id: string) {
  const at = circuitAt(view.state, id);
  const fields = at?.node.attrs.histogram as HistogramFields | null | undefined;
  if (!at || !fields) return;
  const node = view.state.schema.nodeFromJSON(histogramNodeJSON(fields, { id, before: at.node.attrs.before }));
  const tr = view.state.tr.replaceWith(at.pos, at.pos + at.node.nodeSize, node);
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at.pos)));
}
