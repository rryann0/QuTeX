// What the Bloch sphere block's panel and buttons do to the document
// (docs/SPEC.md, "Bloch sphere"): put a new one in, change where its state
// comes from, and find the circuit it was taken from.

import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { newId } from '../latex/model.ts';
import type { BlochData, BlochState, Vec3 } from '../latex/model.ts';
import { NEW_BLOCH_WIDTH, roundVector, sameVector } from '../latex/bloch.ts';
import { imageLabel } from '../latex/image.ts';
import { blochFrom } from '../sim/bloch.ts';
import type { FromCircuit } from '../sim/bloch.ts';
import { circuitAt, insertionRange, takenLabels } from './circuits.ts';
import { setAttrs } from './attrs.ts';
import { circuitByMarker } from './histograms.ts';
import { storageOf } from './plugins.ts';

// A Bloch sphere node's data, without its caption.
export function blochData(node: PMNode): Omit<BlochData, 'caption'> | null {
  if (node.type.name !== 'bloch') return null;
  const a = node.attrs;
  return {
    kind: 'bloch',
    marker: a.marker,
    state: a.state,
    vector: a.vector,
    path: a.path,
    width: a.width,
    unit: a.unit,
    centered: a.centered,
    captionAbove: a.captionAbove,
    ...(typeof a.label === 'string' && { label: a.label }),
    placement: a.placement,
    wide: a.wide,
  };
}

// The files the document's figures name, so a new sphere's is its own even
// before it is drawn.
export function takenFigures(state: EditorState): string[] {
  const paths: string[] = [];
  state.doc.forEach((n) => void ((n.type.name === 'image' || n.type.name === 'bloch') && paths.push(n.attrs.path as string)));
  return paths;
}

// The meta key of a transaction that adds a Bloch sphere: in Three panes the
// right pane turns to Selected block, where its state is.
export const OPEN_BLOCH = 'qutexOpenBloch';

// A new Bloch sphere of |0⟩, drawn into `path` (figures/bloch.pdf, or the
// next free name), at the cursor. Its State panel opens with the state's
// field ready to type in (openOnMount); the cursor waits in its caption.
export function insertBloch(view: EditorView, path: string, editorStorage: unknown) {
  const { state } = view;
  const label = imageLabel(path, takenLabels(state));
  const id = newId();
  const node = state.schema.nodes.bloch.create({
    id,
    marker: label,
    state: { typed: '|0>' },
    vector: [0, 0, 1],
    path,
    width: NEW_BLOCH_WIDTH,
    unit: 'linewidth',
    centered: true,
    captionAbove: false,
    label,
    placement: 'ht',
    wide: false,
  });
  const [from, to] = insertionRange(state);
  const tr = from === to ? state.tr.insert(from, node) : state.tr.replaceWith(from, to, node);
  tr.setSelection(TextSelection.create(tr.doc, from + 1));
  tr.setMeta(OPEN_BLOCH, id);
  storageOf(editorStorage).openOnMount.add(id);
  view.dispatch(tr.scrollIntoView());
}

export interface BlochChange {
  state?: BlochState;
  vector?: Vec3;
  width?: number | null;
  label?: string | null;
  placement?: string | null;
  wide?: boolean;
  path?: string;
}

// Changes a Bloch sphere. Its marker lines name the figure by its label, so
// the marker follows the label while they were the same, as a circuit's
// does. The vector is kept to the six decimals the file holds.
export function changeBloch(view: EditorView, id: string, change: BlochChange) {
  const at = circuitAt(view.state, id);
  if (!at || at.node.type.name !== 'bloch') return;
  const a = at.node.attrs;
  const attrs: Record<string, unknown> = { ...a, ...change };
  if (change.vector) attrs.vector = roundVector(change.vector);
  if ('label' in change && change.label && a.marker === a.label) attrs.marker = change.label;
  if (JSON.stringify(attrs) === JSON.stringify(a)) return;
  view.dispatch(setAttrs(view.state.tr, at.pos, attrs));
}

// The circuits a sphere can be taken from: every circuit block, with its
// figure number when it has one, in the document's order.
export interface CircuitChoice {
  id: string;
  marker: string;
  label: string | null;
  qasm: string;
}
export function circuitChoices(state: EditorState): CircuitChoice[] {
  const out: CircuitChoice[] = [];
  state.doc.forEach((n) => void (n.type.name === 'circuit' && out.push({ id: n.attrs.id, marker: n.attrs.marker, label: n.attrs.label, qasm: n.attrs.qasm })));
  return out;
}

// A sphere taken from a circuit, as the circuit is now: the vector it gives,
// and whether that is still the vector drawn. `gone`: the circuit isn't in
// the document; `error`: the qubit or gate it names isn't there any more.
export type FromNow = { gone: true } | { error: string } | (FromCircuit & { changed: boolean });
// Worked out again only when the circuit, qubit or gate changes: this runs
// at every change to the document while the sphere is on screen.
const worked = new Map<string, ReturnType<typeof blochFrom>>();
export function blochFromKept(qasm: string, qubit: number, after: number): ReturnType<typeof blochFrom> {
  const key = `${qubit} ${after} ${qasm}`;
  let got = worked.get(key);
  if (!got) {
    got = blochFrom(qasm, qubit, after);
    if (worked.size > 40) worked.delete(worked.keys().next().value!);
    worked.set(key, got);
  }
  return got;
}

export function fromNow(state: EditorState, s: Extract<BlochState, { from: string }>, drawn: Vec3): FromNow {
  const c = circuitByMarker(state, s.from);
  if (!c) return { gone: true };
  const got = blochFromKept(c.node.attrs.qasm as string, s.qubit, s.after);
  if ('error' in got) return got;
  return { ...got, changed: !sameVector(got.vector, drawn) };
}
