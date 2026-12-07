// A histogram block's buttons, settings and state (docs/SPEC.md,
// "Histogram"), shared by Page's settings panel on the block and Three panes'
// Selected block (round 1's look A): Run again, Copy as pgfplots, Save as .tex
// figure, Counts of, Shots, Seed, Bars show, Decimals, Outcomes written, the
// counts as a table, and whether the histogram is out of date.

import { useContext, useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Check, Copy, FileDown, Play, RefreshCw, TriangleAlert } from 'lucide-react';
import type { HistogramData } from '../latex/model.ts';
import { DEFAULT_DECIMALS, MAX_DECIMALS, histogramFile, pgfplotsCopy } from '../latex/histogram.ts';
import { figureFileName } from '../latex/circuit.ts';
import { MAX_SHOTS } from '../sim/run.ts';
import { MAX_SEED } from '../sim/random.ts';
import { jobKey } from '../sim/job.ts';
import { known, simulate } from '../sim/client.ts';
import type { SimResult } from '../sim/client.ts';
import { blockAt, changeHistogram, circuitByMarker, histogramData, histogramOf, jobFor, runAgain, runCircuit, sameOutcomes } from '../editor/histograms.ts';
import type { HistogramChange } from '../editor/histograms.ts';
import { numbersKey } from '../editor/plugins.ts';
import { CircuitContext, useRunOptions } from '../editor/views/circuitContext.ts';
import { TextField } from './CircuitFields.tsx';

// ---- What the block shows ------------------------------------------------------

// A bit's name as the menus write it: q_1 as q₁, \mathrm{meas}_{3} as meas₃.
const SUB = '₀₁₂₃₄₅₆₇₈₉';
export function bitName(latex: string): string {
  const m = /^(?:\\mathrm\{([^{}]*)\}|([A-Za-z]))_(?:\{(\d+)\}|(\d))$/.exec(latex);
  if (!m) return latex;
  const name = (m[1] ?? m[2]).replace(/\\_/g, '_');
  return name + [...(m[3] ?? m[4])].map((d) => SUB[Number(d)]).join('');
}
export const bitsWritten = (bits: string[], reversed: boolean) => (reversed ? [...bits].reverse() : bits).map(bitName).join('');

// The histogram with this id as its data, kept in step with the document.
export function useHistogram(editor: Editor, id: string): HistogramData | null {
  return useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const at = blockAt(e.state, id);
      return at && at.node.type.name === 'histogram' ? histogramData(at.node) : null;
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
}

// Whether a histogram's numbers are what its circuit gives now (his pick of
// 2026-12-06): checked by running it again off the page's thread, on opening
// and whenever its circuit or settings change.
export type Freshness =
  | { kind: 'fresh' | 'checking' }
  | { kind: 'changed' | 'differs'; figure: string } // out of date
  | { kind: 'no-circuit'; from: string } // its circuit isn't in the document
  | { kind: 'cannot-run'; figure: string; error: string }; // its circuit can't be run now

// For each histogram, the circuit it last matched in this session: when it
// stops matching, its circuit changed after the run. One that never matched
// (on opening) has numbers its circuit doesn't give, for whatever reason.
const matched = new Map<string, string>();

export function useFreshness(editor: Editor, id: string): Freshness {
  const now = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const at = blockAt(e.state, id);
      const d = at && at.node.type.name === 'histogram' ? histogramData(at.node) : null;
      if (!d) return null;
      const c = circuitByMarker(e.state, d.from);
      const figure = c ? (numbersKey.getState(e.state)?.numbers.figure.get(String(c.node.attrs.id)) ?? '') : '';
      return { job: jobFor(e.state, d), from: d.from, bits: d.bits, values: d.values, figure };
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  const key = now?.job ? jobKey(now.job) : null;
  const [got, setGot] = useState<{ key: string; result: SimResult } | null>(null);
  useEffect(() => {
    if (!now?.job || key === null) return;
    let live = true;
    void simulate(now.job).then((result) => live && setGot({ key, result }));
    return () => {
      live = false;
    };
    // The job is what the key says.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!now) return { kind: 'checking' };
  if (!now.job) return { kind: 'no-circuit', from: now.from };
  const result = got?.key === key ? got.result : known(now.job);
  if (!result) return { kind: 'checking' };
  if ('error' in result) return { kind: 'cannot-run', figure: now.figure, error: result.error };
  if (sameOutcomes(now, result)) {
    matched.set(id, now.job.qasm);
    return { kind: 'fresh' };
  }
  const was = matched.get(id);
  return { kind: was !== undefined && was !== now.job.qasm ? 'changed' : 'differs', figure: now.figure };
}

export const outOfDate = (f: Freshness) => f.kind !== 'fresh' && f.kind !== 'checking';

// The note over an out-of-date histogram, with Run again where a run helps.
export function StaleNote({ editor, id, d, f }: { editor: Editor; id: string; d: HistogramData; f: Freshness }) {
  if (!outOfDate(f)) return null;
  const counts = d.bars === 'exact' ? 'chances' : 'counts';
  // The circuit by its number, or "its circuit" when it has no caption (and so no number).
  const circuit = 'figure' in f && f.figure ? `Figure ${f.figure}` : 'its circuit';
  const Circuit = circuit[0].toUpperCase() + circuit.slice(1);
  const text =
    f.kind === 'changed'
      ? d.bars === 'exact'
        ? `${Circuit} changed after these chances were worked out, so they are out of date.`
        : `${Circuit} changed after this run, so these counts are out of date.`
      : f.kind === 'differs'
        ? d.bars === 'exact'
          ? `These ${counts} aren’t what ${circuit} gives.`
          : `These ${counts} aren’t what ${circuit} gives with ${d.shots} shots and seed ${d.seed}.`
        : f.kind === 'no-circuit'
          ? `This histogram was run from a circuit marked ${f.from}, which isn’t in the document. Pick its circuit under Counts of.`
          : f.kind === 'cannot-run'
            ? `${Circuit} can’t be run now. ${f.error}`
            : '';
  const canRun = f.kind === 'changed' || f.kind === 'differs';
  return (
    <div className="stale-note" contentEditable={false} role="status">
      <TriangleAlert size={15} aria-hidden />
      <span>{text}</span>
      {canRun && <RunAgainButton editor={editor} id={id} className="text-btn bordered" icon="again" />}
    </div>
  );
}

// ---- The buttons --------------------------------------------------------------

// A run of a big circuit takes seconds (24 qubits, about 7): the button says
// so meanwhile, and a press then does nothing.
function useBusy(): [boolean, (run: () => Promise<unknown>) => void] {
  const [busy, setBusy] = useState(false);
  return [
    busy,
    (run) => {
      if (busy) return;
      setBusy(true);
      void run().finally(() => setBusy(false));
    },
  ];
}

export function RunAgainButton({ editor, id, className, icon = 'play' }: { editor: Editor; id: string; className?: string; icon?: 'play' | 'again' }) {
  const opts = useRunOptions();
  const d = useHistogram(editor, id);
  const [busy, start] = useBusy();
  const title = d?.bars === 'exact' ? 'Work out the exact chances from the circuit as it is now' : `${d?.shots ?? ''} shots, seed ${d?.seed ?? ''}, on the circuit as it is now`;
  return (
    <button
      type="button"
      tabIndex={0}
      className={className}
      title={title}
      aria-busy={busy || undefined}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => start(() => runAgain(editor.view, id, opts))}
    >
      {icon === 'again' ? <RefreshCw size={13} aria-hidden /> : <Play size={14} aria-hidden />} {busy ? 'Running…' : 'Run again'}
    </button>
  );
}

// Run, on a circuit (his pick of 2026-12-06, look A): its counts under it as a
// histogram, or its histogram run again.
export function RunCircuitButton({ editor, id, className }: { editor: Editor; id: string; className?: string }) {
  const opts = useRunOptions();
  const [busy, start] = useBusy();
  const into = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const c = blockAt(e.state, id);
      const h = c && histogramOf(e.state, String(c.node.attrs.marker));
      return h ? (numbersKey.getState(e.state)?.numbers.figure.get(String(h.node.attrs.id)) ?? '') : null;
    },
  });
  const title = into
    ? `Run the circuit again into Figure ${into}`
    : into === ''
      ? 'Run the circuit again into its histogram'
      : 'Run the circuit and put its counts under it as a histogram';
  return (
    <button
      type="button"
      tabIndex={0}
      className={className}
      title={title}
      aria-busy={busy || undefined}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => start(() => runCircuit(editor.view, id, opts))}
    >
      <Play size={14} aria-hidden /> {busy ? 'Running…' : 'Run'}
    </button>
  );
}

const COPIED_MS = 2000;

export function HistogramCopySave({ editor, id }: { editor: Editor; id: string }) {
  const ctx = useContext(CircuitContext);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);
  if (!ctx) return null;
  const data = () => {
    const at = blockAt(editor.state, id);
    return at ? histogramData(at.node) : null;
  };
  const copy = async () => {
    const d = data();
    if (!d) return;
    try {
      await ctx.actions.copy(pgfplotsCopy(d));
      setCopied(true);
    } catch (e) {
      ctx.actions.note(`Couldn’t copy: ${String(e)}`, true);
    }
  };
  const save = async () => {
    const d = data();
    if (!d) return;
    const name = await ctx.actions.saveFile(figureFileName(d.label, 'histogram'), histogramFile(d));
    if (name) ctx.actions.note(`Saved the figure as ${name}`);
  };
  return (
    <>
      <button type="button" tabIndex={0} className="text-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => void copy()}>
        {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? 'Copied' : 'Copy as pgfplots'}
      </button>
      <button type="button" tabIndex={0} className="text-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => void save()}>
        <FileDown size={14} aria-hidden /> Save as .tex figure
      </button>
    </>
  );
}

// ---- Fields ---------------------------------------------------------------------

function useChange(editor: Editor, id: string) {
  const opts = useRunOptions();
  return (change: HistogramChange) => changeHistogram(editor.view, id, change, opts);
}

const whole = (max: number, what: string) => (v: string) =>
  /^\d+$/.test(v.trim()) && Number(v) >= (what === 'Shots' ? 1 : 0) && Number(v) <= max
    ? null
    : what === 'Shots'
      ? `Shots must be a whole number from 1 to ${MAX_SHOTS.toLocaleString('en')}.`
      : `The seed must be a whole number from 0 to ${MAX_SEED}.`;

export function ShotsField({ editor, d, id }: { editor: Editor; d: HistogramData; id: string }) {
  const change = useChange(editor, id);
  return <TextField label="Shots" name="shots" value={String(d.shots ?? '')} problem={whole(MAX_SHOTS, 'Shots')} onValue={(v) => change({ shots: Number(v) })} onLeave />;
}

export function SeedField({ editor, d, id }: { editor: Editor; d: HistogramData; id: string }) {
  const change = useChange(editor, id);
  return <TextField label="Seed" name="seed" value={String(d.seed ?? '')} problem={whole(MAX_SEED, 'Seed')} onValue={(v) => change({ seed: Number(v) })} onLeave />;
}

const BARS: { value: HistogramData['bars']; label: string }[] = [
  { value: 'counts', label: 'Counts' },
  { value: 'chances', label: 'Chances (count over shots)' },
  { value: 'exact', label: 'Exact chances' },
];

export function BarsField({ editor, d, id }: { editor: Editor; d: HistogramData; id: string }) {
  const change = useChange(editor, id);
  return (
    <label className="field">
      <span>Bars show</span>
      <select name="bars" value={d.bars} onChange={(e) => void change({ bars: e.target.value as HistogramData['bars'] })}>
        {BARS.map((b) => (
          <option key={b.value} value={b.value}>
            {b.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// Shown only when the bars show chances (his pick of 2026-12-06).
export function DecimalsField({ editor, d, id }: { editor: Editor; d: HistogramData; id: string }) {
  const change = useChange(editor, id);
  if (d.bars === 'counts') return null;
  const shown = d.decimals ?? DEFAULT_DECIMALS;
  return (
    <label className="field">
      <span>Decimals on the bars</span>
      <select name="decimals" value={shown} onChange={(e) => void change({ decimals: Number(e.target.value) })}>
        {Array.from({ length: MAX_DECIMALS }, (_, k) => k + 1).map((n) => (
          <option key={n} value={n}>
            {n} ({(0.5).toFixed(n)})
          </option>
        ))}
      </select>
    </label>
  );
}

export function ReversedField({ editor, d, id }: { editor: Editor; d: HistogramData; id: string }) {
  const change = useChange(editor, id);
  return (
    <label className="field">
      <span>Outcomes written</span>
      <select name="reversed" value={d.reversed ? 'yes' : 'no'} onChange={(e) => void change({ reversed: e.target.value === 'yes' })}>
        <option value="no">{bitsWritten(d.bits, false)}, as Qiskit prints them</option>
        <option value="yes">{bitsWritten(d.bits, true)}, lowest bit first</option>
      </select>
    </label>
  );
}

// The circuit the histogram counts the outcomes of: any circuit in the document.
export function CountsOfField({ editor, d, id }: { editor: Editor; d: HistogramData; id: string }) {
  const change = useChange(editor, id);
  const circuits = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const list: { marker: string; figure: string }[] = [];
      const numbers = numbersKey.getState(e.state)?.numbers;
      e.state.doc.forEach((n) => {
        if (n.type.name === 'circuit') list.push({ marker: String(n.attrs.marker), figure: numbers?.figure.get(String(n.attrs.id)) ?? '' });
      });
      return list;
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  const here = circuits.some((c) => c.marker === d.from);
  return (
    <label className="field">
      <span>Counts of</span>
      <select name="from" value={d.from} onChange={(e) => void change({ from: e.target.value })}>
        {!here && <option value={d.from}>{d.from}, not in the document</option>}
        {circuits.map((c) => (
          <option key={c.marker} value={c.marker}>
            {c.figure ? `Figure ${c.figure}, circuit` : `Circuit ${c.marker}, no caption`}
          </option>
        ))}
      </select>
    </label>
  );
}

// The counts or chances as a table (Three panes).
export function CountsTable({ d }: { d: HistogramData }) {
  const m = d.bits.length;
  const order = d.values.map((_, i) => {
    const o = m ? i.toString(2).padStart(m, '0') : '';
    return { written: d.reversed ? [...o].reverse().join('') : o, i };
  });
  order.sort((a, b) => (a.written < b.written ? -1 : a.written > b.written ? 1 : 0));
  const total = d.bars === 'exact' ? 1 : (d.shots ?? 1);
  const what = d.bars === 'exact' ? 'Exact chances' : 'Counts, simulated';
  return (
    <div className="field">
      <span>
        {what} (outcomes read {bitsWritten(d.bits, d.reversed)})
      </span>
      <table className="counts-table">
        <tbody>
          {order.map(({ written, i }) => (
            <tr key={written}>
              <td>
                <code>{written}</code>
              </td>
              {d.bars !== 'exact' && <td className="num">{d.values[i]}</td>}
              <td className="num">{((d.values[i] / total) * 100).toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
