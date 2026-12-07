// The circuit editor's Outcomes column (docs/SPEC.md, "Histogram"; round 1's
// look B, his pick of 2026-12-06): the exact chance of each outcome of the
// circuit being edited, worked out again off the page's thread as gates
// change, then Shots, Seed and the button that runs the circuit into its
// histogram. A circuit with no measurement gets a hint to add one, and the
// button is greyed (his pick of 2026-12-06).

import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Play } from 'lucide-react';
import { jobKey } from '../sim/job.ts';
import type { SimJob, SimResult } from '../sim/job.ts';
import { known, simulate } from '../sim/client.ts';
import { MAX_SHOTS } from '../sim/run.ts';
import { MAX_SEED } from '../sim/random.ts';
import { DEFAULT_SEED, DEFAULT_SHOTS, blockAt, histogramOf, runCircuit } from '../editor/histograms.ts';
import { numbersKey } from '../editor/plugins.ts';
import { useRunOptions } from '../editor/views/circuitContext.ts';
import { bitsWritten } from './HistogramFields.tsx';

// The last result shown stays while the next is worked out, so the bars
// don't blink as gates change.
function useChances(job: SimJob | null): SimResult | null {
  const key = job ? jobKey(job) : null;
  const [got, setGot] = useState<SimResult | null>(null);
  useEffect(() => {
    if (!job) return;
    let live = true;
    void simulate(job).then((r) => live && setGot(r));
    return () => {
      live = false;
    };
    // The job is what the key says.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (job && known(job)) ?? got;
}

const wholeIn = (text: string, min: number, max: number) => /^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= max;

export function OutcomesColumn({ editor, id, figure }: { editor: Editor; id: string; figure: string }) {
  const opts = useRunOptions();
  const now = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const c = blockAt(e.state, id);
      if (!c || c.node.type.name !== 'circuit') return null;
      const h = histogramOf(e.state, String(c.node.attrs.marker));
      const run =
        h && h.node.type.name === 'histogram'
          ? {
              figure: numbersKey.getState(e.state)?.numbers.figure.get(String(h.node.attrs.id)) ?? '',
              exact: h.node.attrs.bars === 'exact',
              shots: (h.node.attrs.shots as number | null) ?? DEFAULT_SHOTS,
              seed: (h.node.attrs.seed as number | null) ?? DEFAULT_SEED,
            }
          : null;
      return { qasm: String(c.node.attrs.qasm), run };
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  const job: SimJob | null = now ? { qasm: now.qasm, settings: { bars: 'exact', shots: 0, seed: 0 } } : null;
  const result = useChances(job);
  // Shots and seed for the run: its histogram's, or a new one's.
  const shotsNow = String(now?.run?.shots ?? DEFAULT_SHOTS);
  const seedNow = String(now?.run?.seed ?? DEFAULT_SEED);
  const [shots, setShots] = useState(shotsNow);
  const [seed, setSeed] = useState(seedNow);
  const [seen, setSeen] = useState(`${shotsNow} ${seedNow}`);
  if (seen !== `${shotsNow} ${seedNow}`) {
    setSeen(`${shotsNow} ${seedNow}`);
    setShots(shotsNow);
    setSeed(seedNow);
  }
  const [busy, setBusy] = useState(false);
  if (!now) return null;

  const badShots = !wholeIn(shots, 1, MAX_SHOTS);
  const badSeed = !wholeIn(seed, 0, MAX_SEED);
  const why =
    result && 'error' in result
      ? result.error
      : badShots
        ? `Shots must be a whole number from 1 to ${MAX_SHOTS.toLocaleString('en')}.`
        : badSeed
          ? `The seed must be a whole number from 0 to ${MAX_SEED}.`
          : null;
  const run = () => {
    if (busy || why) return;
    setBusy(true);
    void runCircuit(editor.view, id, opts, now.run?.exact ? {} : { shots: Number(shots), seed: Number(seed) }).finally(() => setBusy(false));
  };
  const top = result && !('error' in result) ? Math.max(...result.values) : 0;
  const order = result && !('error' in result) ? result.values.map((p, i) => ({ o: result.bits.length ? i.toString(2).padStart(result.bits.length, '0') : '', p })) : [];
  return (
    <div className="ce-settings outcomes" aria-label="Outcomes">
      <div className="ce-set-h">{figure ? `Outcomes of Figure ${figure}` : 'Outcomes'}</div>
      {!result ? (
        <p className="ce-hint">Working out the chances…</p>
      ) : 'error' in result ? (
        <p className="ce-hint">{result.why === 'no-measure' ? 'Add a measurement (M) to see the outcomes.' : result.error}</p>
      ) : (
        <>
          <p className="ce-hint">Exact chance of each outcome, read {bitsWritten(result.bits, false)}.</p>
          <ul className="outcome-bars">
            {order.map(({ o, p }) => (
              <li key={o}>
                <code>{o}</code>
                <span className="outcome-bar">
                  <span style={{ width: `${top ? (p / top) * 100 : 0}%` }} />
                </span>
                <span className="outcome-pct">{(p * 100).toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {!now.run?.exact && (
        <div className="outcome-run-row">
          <label className="num-box">
            <span>Shots</span>
            <input type="text" tabIndex={0} name="run-shots" value={shots} aria-invalid={badShots || undefined} style={{ width: 64 }} onChange={(e) => setShots(e.target.value)} />
          </label>
          <label className="num-box">
            <span>Seed</span>
            <input type="text" tabIndex={0} name="run-seed" value={seed} aria-invalid={badSeed || undefined} style={{ width: 44 }} onChange={(e) => setSeed(e.target.value)} />
          </label>
        </div>
      )}
      <button
        type="button"
        tabIndex={0}
        className="text-btn primary"
        aria-disabled={why ? true : undefined}
        aria-busy={busy || undefined}
        title={why ?? 'The same seed gives the same counts every time'}
        onMouseDown={(e) => e.preventDefault()}
        onClick={run}
      >
        <Play size={14} aria-hidden /> {busy ? 'Running…' : now.run ? (now.run.figure ? `Run into Figure ${now.run.figure}` : 'Run into its histogram') : 'Run into a histogram'}
      </button>
      {why && result && !('error' in result) && <p className="field-problem">{why}</p>}
    </div>
  );
}
