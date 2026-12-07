// The simulator off the page's thread (docs/SPEC.md, "Histogram"): a run of
// 24 qubits takes seconds, and typing mustn't wait for it. Jobs go to one Web
// Worker (worker.ts) in the order asked; where there is no Worker (the tests
// in Node) or it fails to start, a job runs in place.
//
// A job's result depends only on the job, so results are kept: the same
// circuit with the same settings is never run twice, and `known` gives a kept
// result at once, so a view drawn again shows it without waiting.

import { jobKey, runJob } from './job.ts';
import type { SimJob, SimResult } from './job.ts';

export type { SimJob, SimResult } from './job.ts';

const KEPT = 200;
const results = new Map<string, SimResult>();
const running = new Map<string, Promise<SimResult>>();

function keep(key: string, r: SimResult) {
  results.delete(key);
  results.set(key, r);
  if (results.size > KEPT) results.delete(results.keys().next().value!);
}

export function known(job: SimJob): SimResult | undefined {
  return results.get(jobKey(job));
}

// ---- The worker ---------------------------------------------------------------------

let worker: Worker | null | undefined;
const waiting = new Map<number, { job: SimJob; done: (r: SimResult) => void }>();
let asked = 0;

// The worker, started on the first job; null where there is none.
function theWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = typeof Worker === 'undefined' ? null : new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  worker?.addEventListener('message', (e: MessageEvent<{ n: number; result: SimResult }>) => {
    const w = waiting.get(e.data.n);
    waiting.delete(e.data.n);
    w?.done(e.data.result);
  });
  // A worker that can't load (or stopped) leaves its jobs to run in place.
  worker?.addEventListener('error', () => {
    console.warn('The simulator’s worker stopped, so runs go on in the page.');
    worker?.terminate();
    worker = null;
    for (const [n, w] of waiting) {
      waiting.delete(n);
      w.done(runJob(w.job));
    }
  });
  return worker;
}

export function simulate(job: SimJob): Promise<SimResult> {
  const key = jobKey(job);
  const kept = results.get(key);
  if (kept) {
    keep(key, kept);
    return Promise.resolve(kept);
  }
  const already = running.get(key);
  if (already) return already;
  const w = theWorker();
  const p = w
    ? new Promise<SimResult>((done) => {
        const n = ++asked;
        waiting.set(n, { job, done });
        w.postMessage({ n, job });
      })
    : Promise.resolve(runJob(job));
  running.set(key, p);
  void p.then((r) => {
    running.delete(key);
    keep(key, r);
  });
  return p;
}
