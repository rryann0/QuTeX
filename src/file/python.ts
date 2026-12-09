// The user's own Python with Qiskit (docs/SPEC.md, "Bloch sphere" and
// "Circuit"; v0.3 step 4): which one is used, drawing a Bloch sphere into the
// document's folder, and running Qiskit code for its circuits. The app asks
// the Rust back end (src-tauri/src/python.rs); the page in a plain browser,
// for the checks in scripts/, asks the Vite server's copy of it
// (scripts/dev-python.ts), which runs the real Python.

import { invoke, isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import type { Vec3 } from '../latex/model.ts';

export interface PythonInfo {
  path: string; // the python program
  version: string;
  qiskit: string;
  matplotlib: string;
}

export interface PythonStatus {
  python: PythonInfo | null; // null: none found, or the one picked can't be used
  picked: string | null; // the one picked in Settings
  problem: string | null; // why the one picked can't be used
  home: string; // the home folder, for writing paths with ~
}

// What Qiskit code gave: each circuit as OpenQASM 2 or why it couldn't be;
// or why the code stopped, with its line.
export type QiskitAnswer = { circuits: ({ name: string; qasm: string } | { name: string; error: string })[] } | { error: string; line: number | null };

// The draw and run calls fail with this when there is no Python with Qiskit.
export const NO_PYTHON = 'no-python';

export interface PythonApi {
  status(again: boolean): Promise<PythonStatus>;
  pick(path: string): Promise<PythonInfo>; // throws why it can't be used
  forget(): Promise<void>;
  drawBloch(doc: string, figure: string, v: Vec3): Promise<void>;
  runQiskit(code: string): Promise<QiskitAnswer>;
  freeFigure(doc: string, stem: string, taken: string[]): Promise<string>;
  openInstallPage(): void; // Qiskit's install guide in the browser
}

// "~/anaconda3/envs/qiskit_jupyter" for ".../anaconda3/envs/qiskit_jupyter/bin/python".
export function pythonPlace(path: string, home: string | null): string {
  const folder = /\/bin\/python[\d.]*$/.test(path) ? path.replace(/\/bin\/python[\d.]*$/, '') : path;
  return home && folder.startsWith(home + '/') ? `~${folder.slice(home.length)}` : folder;
}

// Why Choose Python… couldn't use `path`, naming the file: the back end's
// reasons go on from it ("it has no qiskit package."). "Error: " from the
// dev server's thrown Error isn't wanted.
export function pickRefused(path: string, home: string | null, e: unknown): string {
  const shown = home && path.startsWith(home + '/') ? `~${path.slice(home.length)}` : path;
  return `Couldn’t use ${shown}: ${String(e).replace(/^Error: /, '')}`;
}

export const tauriPython: PythonApi = {
  status: (again) => invoke<PythonStatus>('python_status', { again }),
  pick: (path) => invoke<PythonInfo>('pick_python', { path }),
  forget: () => invoke('forget_python'),
  drawBloch: (doc, figure, v) => invoke('draw_bloch', { doc, figure, x: v[0], y: v[1], z: v[2] }),
  runQiskit: async (code) => JSON.parse(await invoke<string>('run_qiskit', { code })) as QiskitAnswer,
  freeFigure: (doc, stem, taken) => invoke<string>('free_figure', { doc, stem, taken }),
  openInstallPage: () => void invoke('open_qiskit_page').catch(() => {}),
};

async function post<T>(route: string, body: unknown): Promise<T> {
  const res = await fetch(`/__qutex/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw await res.text();
  return (await res.json()) as T;
}

// In a plain browser the install page isn't opened; the checks read this.
export const devOpened: string[] = [];

export const devPython: PythonApi = {
  status: (again) => post('python-status', { again }),
  pick: (path) => post('python-pick', { path }),
  forget: () => post('python-forget', {}),
  drawBloch: (doc, figure, v) => post('bloch-draw', { doc, figure, v }),
  runQiskit: (code) => post('qiskit-run', { code }),
  freeFigure: (doc, stem, taken) => post('free-figure', { doc, stem, taken }),
  openInstallPage: () => void devOpened.push('qiskit-install'),
};

// The app's, or the dev server's in a plain browser.
export const python: PythonApi = isTauri() ? tauriPython : devPython;

// Choose Python…: the Open dialog for a python program, such as
// ~/anaconda3/envs/qiskit/bin/python. ⌘⇧. shows hidden folders, as ~/.pyenv.
export async function pickPythonFile(home: string | null): Promise<string | null> {
  const path = await open({ multiple: false, directory: false, title: 'Choose the Python that has Qiskit', ...(home && { defaultPath: home }) });
  return typeof path === 'string' ? path : null;
}
