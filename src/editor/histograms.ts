// What Run on a circuit, a histogram block's buttons and its settings do to
// the document (docs/SPEC.md, "Histogram"). Runs go to the simulator off the
// page's thread (src/sim/client.ts), so each command that runs is async: it
// finds its blocks again once the run is back, and runs again if the circuit
// changed meanwhile.

import { Fragment } from '@tiptap/pm/model';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { newId } from '../latex/model.ts';
import type { BlochState, HistogramData, Inline } from '../latex/model.ts';
import { DEFAULT_DECIMALS, defaultCaption } from '../latex/histogram.ts';
import { writeInline } from '../latex/inline.ts';
import { simulate } from '../sim/client.ts';
import type { SimJob, SimResult } from '../sim/client.ts';
import { histogramNodeJSON, inlineJSON, nodeData } from './convert.ts';
import type { HistogramFields } from './convert.ts';
import { numbersKey } from './plugins.ts';
import { setAttrs } from './attrs.ts';

// A new histogram's run (round 1's look A, which he approved).
export const DEFAULT_SHOTS = 1000;
export const DEFAULT_SEED = 1;
// From 5 bits (32 bars) a histogram runs together in a column of a
// two-column page, so Run ticks Full width for it there (his pick of
// 2026-12-06).
export const WIDE_FROM_BITS = 5;

type Found = { node: PMNode; pos: number };

export interface RunOptions {
  twoColumn: boolean; // the document has two columns
  note(text: string, problem?: boolean): void; // a notice at the bottom of the window
}

// ---- Finding blocks ---------------------------------------------------------------

// The block with this id and where it is.
export function blockAt(state: EditorState, id: string): Found | null {
  let found: Found | null = null;
  state.doc.forEach((node, pos) => {
    if (node.attrs.id === id) found = { node, pos };
  });
  return found;
}

// The circuit a histogram was run from: the circuit block its `from` names.
export function circuitByMarker(state: EditorState, marker: string): Found | null {
  let found: Found | null = null;
  state.doc.forEach((node, pos) => {
    if (!found && node.type.name === 'circuit' && node.attrs.marker === marker) found = { node, pos };
  });
  return found;
}

// The histogram run from a circuit, a block or one edited by hand (a raw
// block holding its data).
export function histogramOf(state: EditorState, marker: string): Found | null {
  let found: Found | null = null;
  state.doc.forEach((node, pos) => {
    if (found) return;
    if (node.type.name === 'histogram' && node.attrs.from === marker) found = { node, pos };
    else if (node.type.name === 'raw' && (node.attrs.histogram as HistogramFields | null)?.from === marker) found = { node, pos };
  });
  return found;
}

export function histogramData(node: PMNode): HistogramData | null {
  const d = nodeData(node);
  return d?.kind === 'histogram' ? d : null;
}

const figureNumber = (state: EditorState, id: string) => numbersKey.getState(state)?.numbers.figure.get(id) ?? '';

// What a histogram's run would be now: its circuit's OpenQASM with its own
// settings. Null when its circuit isn't in the document.
export function jobFor(state: EditorState, d: Pick<HistogramData, 'from' | 'bars' | 'shots' | 'seed'>): SimJob | null {
  const c = circuitByMarker(state, d.from);
  if (!c) return null;
  return { qasm: String(c.node.attrs.qasm), settings: { bars: d.bars, shots: d.shots ?? DEFAULT_SHOTS, seed: d.seed ?? DEFAULT_SEED } };
}

// Whether a run gives the numbers the histogram shows: the same outcome bits
// and the same values. Different numbers mean it is out of date (his pick of
// 2026-12-06): its circuit changed, or its numbers were changed by hand.
export function sameOutcomes(d: Pick<HistogramData, 'bits' | 'values'>, r: Pick<HistogramData, 'bits' | 'values'>): boolean {
  return (
    d.bits.length === r.bits.length && d.bits.every((b, k) => b === r.bits[k]) && d.values.length === r.values.length && d.values.every((v, k) => v === r.values[k])
  );
}

// ---- Captions ---------------------------------------------------------------------

const captionLatex = (node: PMNode) => {
  const d = nodeData(node);
  return d && 'caption' in d && d.caption ? writeInline(d.caption) : '';
};

// The caption a histogram should have after a change: the new default, while
// it still has the default the app gave it; else it is left as typed.
function captionAfter(state: EditorState, node: PMNode, before: HistogramData, after: HistogramData): Inline[] | null {
  const label = (d: HistogramData) => (circuitByMarker(state, d.from)?.node.attrs.label as string | null) ?? undefined;
  const was = writeInline(defaultCaption(before.bars, label(before), before.shots ?? DEFAULT_SHOTS));
  if (captionLatex(node) !== was) return null;
  const now = defaultCaption(after.bars, label(after), after.shots ?? DEFAULT_SHOTS);
  return writeInline(now) === was ? null : now;
}

function setContent(tr: Transaction, pos: number, node: PMNode, caption: Inline[]) {
  const content = Fragment.from(inlineJSON(caption).map((j) => tr.doc.type.schema.nodeFromJSON(j)));
  tr.replaceWith(pos + 1, pos + node.nodeSize - 1, content);
}

// ---- Changing a histogram ---------------------------------------------------------

export type HistogramChange = Partial<Pick<HistogramData, 'placement' | 'wide' | 'decimals' | 'reversed' | 'bars' | 'shots' | 'seed' | 'from'>> & { label?: string | null };

// Whether a change needs the circuit run again: new shots, seed or circuit, or
// going to or from exact chances. Counts and chances come from the same run.
const needsRun = (d: HistogramData, c: HistogramChange) =>
  (c.shots !== undefined && c.shots !== d.shots) ||
  (c.seed !== undefined && c.seed !== d.seed) ||
  (c.from !== undefined && c.from !== d.from) ||
  (c.bars !== undefined && (c.bars === 'exact') !== (d.bars === 'exact'));

// The node's attributes for `d` changed by `c`, with the run's outcomes when
// there was one. Its marker follows its label while they were the same.
function attrsAfter(node: PMNode, d: HistogramData, c: HistogramChange, run: Pick<HistogramData, 'bits' | 'values'> | null, opts: RunOptions | null) {
  const a = node.attrs;
  const next: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(c)) if (v !== undefined) next[k] = v;
  if ('label' in c) next.label = c.label ?? null;
  // Two decimals is the default, which the file doesn't name.
  if (c.decimals !== undefined) next.decimals = c.decimals === DEFAULT_DECIMALS ? null : c.decimals;
  if (c.label && a.marker === a.label) next.marker = c.label;
  const bars = (next.bars as HistogramData['bars']) ?? d.bars;
  if (bars === 'exact') {
    next.shots = null;
    next.seed = null;
  } else {
    next.shots ??= DEFAULT_SHOTS;
    next.seed ??= DEFAULT_SEED;
  }
  if (run) {
    next.bits = run.bits;
    next.values = run.values;
    if (opts?.twoColumn && run.bits.length >= WIDE_FROM_BITS) next.wide = true;
  }
  return next;
}

function dataOf(node: PMNode, attrs: Record<string, unknown>): HistogramData {
  return histogramData(node.type.create(attrs, node.content))!;
}

// Puts a change into the document: the attributes and, when its caption was
// the default, the new default caption. Nothing when nothing changes.
function applyChange(view: EditorView, at: Found, attrs: Record<string, unknown>): boolean {
  const before = histogramData(at.node)!;
  const after = dataOf(at.node, attrs);
  const caption = captionAfter(view.state, at.node, before, after);
  if (JSON.stringify(attrs) === JSON.stringify(at.node.attrs) && !caption) return false;
  const tr = setAttrs(view.state.tr, at.pos, attrs);
  if (caption) setContent(tr, at.pos, tr.doc.nodeAt(at.pos)!, caption);
  view.dispatch(tr);
  return true;
}

// Runs the job for a histogram and waits; if its circuit changed while it ran,
// runs again. The histogram and the job's circuit as they are once it is back.
async function settledRun(
  view: EditorView,
  id: string,
  job: (state: EditorState, d: HistogramData) => SimJob | null,
): Promise<{ at: Found; d: HistogramData; result: SimResult } | { missing: true } | null> {
  for (let tries = 0; tries < 5; tries++) {
    const at = blockAt(view.state, id);
    if (!at || at.node.type.name !== 'histogram') return null;
    const j = job(view.state, histogramData(at.node)!);
    if (!j) return { missing: true };
    const result = await simulate(j);
    if (view.isDestroyed) return null;
    const now = blockAt(view.state, id);
    if (!now || now.node.type.name !== 'histogram') return null;
    const d = histogramData(now.node)!;
    const again = job(view.state, d);
    if (again && again.qasm === j.qasm) return { at: now, d, result };
  }
  return null;
}

function missingNote(view: EditorView, id: string, from: string, opts: RunOptions) {
  const n = figureNumber(view.state, id);
  opts.note(`${n ? `Figure ${n}` : 'This histogram'} was run from a circuit marked ${from}, which isn’t in the document. Pick its circuit under Counts of.`, true);
}

// Changes a histogram's settings. Label, placement, Full width, decimals and
// which way round the outcomes are written change at once; new shots, a new
// seed, a new circuit or going to or from exact chances runs it again first,
// so its numbers always match its settings. True once it is changed.
export async function changeHistogram(view: EditorView, id: string, change: HistogramChange, opts: RunOptions): Promise<boolean> {
  const at = blockAt(view.state, id);
  if (!at || at.node.type.name !== 'histogram') return false;
  const d = histogramData(at.node)!;
  if (!needsRun(d, change)) return applyChange(view, at, attrsAfter(at.node, d, change, null, null));
  const run = await settledRun(view, id, (state, now) => jobFor(state, { ...now, ...definedOnly(change) }));
  if (!run) return false;
  if ('missing' in run) {
    missingNote(view, id, change.from ?? d.from, opts);
    return false;
  }
  if ('error' in run.result) {
    opts.note(run.result.error, true);
    return false;
  }
  return applyChange(view, run.at, attrsAfter(run.at.node, run.d, change, run.result, opts));
}

const definedOnly = (c: HistogramChange): HistogramChange => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined));

// Run again: the histogram's own settings, on its circuit as it is now.
export const runAgain = (view: EditorView, id: string, opts: RunOptions) => runHistogram(view, id, opts);

async function runHistogram(view: EditorView, id: string, opts: RunOptions, change: HistogramChange = {}): Promise<boolean> {
  const run = await settledRun(view, id, (state, now) => jobFor(state, { ...now, ...definedOnly(change) }));
  if (!run) return false;
  const at = blockAt(view.state, id);
  if ('missing' in run) {
    if (at) missingNote(view, id, histogramData(at.node)?.from ?? '', opts);
    return false;
  }
  if ('error' in run.result) {
    opts.note(run.result.error, true);
    return false;
  }
  applyChange(view, run.at, attrsAfter(run.at.node, run.d, change, run.result, opts));
  return true;
}

// ---- Run on a circuit -------------------------------------------------------------

// A label for a new histogram: the circuit's with "-counts" (fig:grover-2q
// gives fig:grover-2q-counts), or fig:histogram-1 for a circuit with none.
function histogramLabel(state: EditorState, circuitLabel: string | null): string {
  const taken = new Set(numbersKey.getState(state)?.numbers.labels.keys() ?? []);
  state.doc.forEach((n) => {
    if (typeof n.attrs.label === 'string') taken.add(n.attrs.label);
    if (n.type.name === 'raw') for (const m of String(n.attrs.latex).matchAll(/\\label\{([^{}]*)\}/g)) taken.add(m[1]);
  });
  const base = circuitLabel ? `${circuitLabel}-counts` : 'fig:histogram';
  if (circuitLabel && !taken.has(base)) return base;
  for (let n = circuitLabel ? 2 : 1; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

// Run, on a circuit's toolbar or in the circuit editor: the histogram run from
// it runs again (his pick of 2026-12-06), or, when it has none, a new one goes
// under it with the counts of `shots` shots, the cursor at its caption's end. Refused with a
// notice when the circuit can't be run (no measurement, too many bits). True
// once there is a histogram with the run's numbers.
export async function runCircuit(view: EditorView, circuitId: string, opts: RunOptions, run: { shots?: number; seed?: number } = {}): Promise<boolean> {
  const circuit = blockAt(view.state, circuitId);
  if (!circuit || circuit.node.type.name !== 'circuit') return false;
  const marker = String(circuit.node.attrs.marker);
  const existing = histogramOf(view.state, marker);
  if (existing?.node.type.name === 'raw') {
    // Raw LaTeX has its figure number by its label.
    const label = (existing.node.attrs.histogram as { label?: string } | null)?.label;
    const n = label ? numbersKey.getState(view.state)?.numbers.labels.get(label) : undefined;
    opts.note(
      `${n ? `Figure ${n}, this circuit’s histogram,` : 'This circuit’s histogram'} was changed by hand. Pick Keep my LaTeX or Rewrite from the counts on it first.`,
      true,
    );
    return false;
  }
  if (existing) {
    const change: HistogramChange = existing.node.attrs.bars === 'exact' ? {} : definedOnly({ shots: run.shots, seed: run.seed });
    return runHistogram(view, String(existing.node.attrs.id), opts, change);
  }
  const shots = run.shots ?? DEFAULT_SHOTS;
  const seed = run.seed ?? DEFAULT_SEED;
  for (let tries = 0; tries < 5; tries++) {
    const c = blockAt(view.state, circuitId);
    if (!c || c.node.type.name !== 'circuit') return false;
    const qasm = String(c.node.attrs.qasm);
    const result = await simulate({ qasm, settings: { bars: 'counts', shots, seed } });
    if (view.isDestroyed) return false;
    if ('error' in result) {
      opts.note(result.error, true);
      return false;
    }
    const now = blockAt(view.state, circuitId);
    if (!now || now.node.type.name !== 'circuit') return false;
    if (String(now.node.attrs.qasm) !== qasm) continue;
    // Another Run may have made its histogram while this one ran.
    if (histogramOf(view.state, String(now.node.attrs.marker))) return runCircuit(view, circuitId, opts, run);
    const circuitLabel = (now.node.attrs.label as string | null) ?? null;
    const label = histogramLabel(view.state, circuitLabel);
    const fields: HistogramFields = {
      marker: label,
      from: String(now.node.attrs.marker),
      bars: 'counts',
      shots,
      seed,
      bits: result.bits,
      values: result.values,
      reversed: false,
      caption: defaultCaption('counts', circuitLabel ?? undefined, shots),
      label,
      placement: 'ht',
      wide: opts.twoColumn && result.bits.length >= WIDE_FROM_BITS,
    };
    const at = now.pos + now.node.nodeSize;
    const node = view.state.schema.nodeFromJSON(histogramNodeJSON(fields, { id: newId(), before: 'paragraph' }));
    const tr = view.state.tr.insert(at, node);
    // The cursor ends in its caption, as after a pasted circuit: a figure
    // selected whole in the change that makes it turns into a selection of its
    // caption once React draws it, and the page keeps the new figure in view
    // while its picture draws only while the selection stays (Window.tsx).
    tr.setSelection(TextSelection.create(tr.doc, at + node.nodeSize - 1));
    view.dispatch(tr.scrollIntoView());
    view.focus?.();
    return true;
  }
  return false;
}

// ---- A circuit's label and marker -------------------------------------------------

// A circuit's marker or label changed (changeCircuit): the histograms run
// from it follow the marker, and their captions' \ref the label; so do the
// Bloch spheres taken from it, the marker.
export function followCircuit(tr: Transaction, was: { marker: string; label: string | null }, now: { marker: string; label: string | null }) {
  if (was.marker === now.marker && was.label === now.label) return;
  tr.doc.forEach((node, pos) => {
    const state = node.attrs.state as BlochState | undefined;
    if (node.type.name === 'bloch' && state && 'from' in state && state.from === was.marker && was.marker !== now.marker)
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, state: { ...state, from: now.marker } });
    if (node.type.name !== 'histogram' || node.attrs.from !== was.marker) return;
    if (was.marker !== now.marker) tr.setNodeMarkup(pos, undefined, { ...node.attrs, from: now.marker });
    if (was.label && now.label && was.label !== now.label)
      node.descendants((child, at) => {
        if (child.type.name === 'ref' && child.attrs.key === was.label) tr.setNodeMarkup(pos + 1 + at, undefined, { ...child.attrs, key: now.label });
      });
  });
}
