// The simulator's Web Worker (client.ts): runs each job it is sent, in
// order, and sends back its result with the job's number.

import { runJob } from './job.ts';
import type { SimJob, SimResult } from './job.ts';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<{ n: number; job: SimJob }>) => void) | null;
  postMessage(message: { n: number; result: SimResult }): void;
};

scope.onmessage = (e) => scope.postMessage({ n: e.data.n, result: runJob(e.data.job) });
