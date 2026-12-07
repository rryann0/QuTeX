// Which Python with Qiskit the window uses (docs/SPEC.md, "Bloch sphere"),
// asked of the back end once and again whenever the window comes forward:
// Settings, in its own window, may have picked another meanwhile, and while
// none was found, Qiskit may have been installed since.

import { useSyncExternalStore } from 'react';
import { python, pythonPlace } from '../file/python.ts';
import type { PythonStatus } from '../file/python.ts';

let now: PythonStatus | null = null;
let asking: Promise<void> | null = null;
const listeners = new Set<() => void>();

// Asks again; `again`: look for a Python again rather than use the one found.
export function refreshPython(again = false): Promise<void> {
  if (asking && !again) return asking;
  const p: Promise<void> = python.status(again).then(
    (s) => void (now = s),
    (e) => void (now = { python: null, picked: null, problem: `Couldn’t find out which Python to use: ${String(e)}`, home: '' }),
  );
  asking = p;
  void p.finally(() => {
    if (asking === p) asking = null;
    for (const l of listeners) l();
  });
  return p;
}

let heard = false;
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!heard) {
    heard = true;
    addEventListener('focus', () => void refreshPython(!!now && !now.python && !now.picked));
  }
  if (!now && !asking) void refreshPython();
  return () => void listeners.delete(listener);
}

export const pythonNow = (): PythonStatus | null => now;

// The status, or null until the back end has answered.
export const usePythonStatus = (): PythonStatus | null => useSyncExternalStore(subscribe, () => now);

// "Drawn by Qiskit 2.2.1, with the Python in ~/anaconda3/envs/qiskit_jupyter".
export function drawnBy(s: PythonStatus | null): string | null {
  return s?.python ? `Drawn by Qiskit ${s.python.qiskit}, with the Python in ${pythonPlace(s.python.path, s.home)}` : null;
}
