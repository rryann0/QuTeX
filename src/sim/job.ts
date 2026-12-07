// A simulator job, as the page sends it to the worker (client.ts, worker.ts):
// a circuit and how to run it, and what comes back.

import { histogramValues } from '../latex/histogram.ts';
import type { RunSettings } from '../latex/histogram.ts';
import type { HistogramData } from '../latex/model.ts';
import type { SimError } from './run.ts';

export type SimJob = { qasm: string; settings: RunSettings };
export type SimResult = Pick<HistogramData, 'bits' | 'values'> | SimError;

// Counts and chances come from the same run, and an exact job has no shots.
export function jobKey(j: SimJob): string {
  const exact = j.settings.bars === 'exact';
  return JSON.stringify([j.qasm.trim(), exact, exact ? 0 : j.settings.shots, exact ? 0 : j.settings.seed]);
}

export function runJob(j: SimJob): SimResult {
  try {
    return histogramValues(j.qasm, j.settings);
  } catch (e) {
    return { error: `The simulator stopped: ${e instanceof Error ? e.message : String(e)}`, why: 'qasm' };
  }
}
