// Python with Qiskit (docs/SPEC.md, "Bloch sphere", "Circuit" and "QuTeX's
// own Python"): the user's own (v0.3 step 4) or QuTeX's own, downloaded when
// asked (v0.5 step 5); which one is used, drawing a Bloch sphere into the
// document's folder, and running Qiskit code for its circuits. The app asks
// the Rust back end (src-tauri/src/python.rs and ownpython.rs); the page in a
// plain browser, for the checks in scripts/, asks the Vite server's copy of
// it (scripts/dev-python.ts and dev-own-python.ts), which runs the real
// Python.

import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import type { Vec3 } from '../latex/model.ts';

export interface PythonInfo {
  path: string; // the python program
  version: string;
  qiskit: string;
  matplotlib: string;
  own: boolean; // QuTeX's own Python
}

export interface PythonStatus {
  python: PythonInfo | null; // the one used; null: none, or the one picked can't be used
  picked: string | null; // the user's Python picked in Settings
  problem: string | null; // why the one picked can't be used
  home: string; // the home folder, for writing paths with ~
  choice: PythonChoice; // Settings' choice
  yours: PythonInfo | null; // the user's own Python, found or picked
  own: OwnPython | null; // QuTeX's own; null only when the back end couldn't say
}

// Settings' choice, as for TeX: Automatic is the user's own Python with
// Qiskit when there is one, else QuTeX's own.
export type PythonChoice = 'auto' | 'yours' | 'own';

// QuTeX's own Python: not on this Mac, coming down, being set up once, there,
// or its download stopped (with why). It updates itself when this QuTeX lists
// other versions than the ones downloaded (his answer of 2026-12-10).
export interface OwnPython {
  state: 'absent' | 'downloading' | 'setting-up' | 'ready' | 'failed';
  got: number; // bytes downloaded so far
  size: number; // bytes the download is
  disk: number; // bytes it takes on this Mac
  python: string; // versions
  qiskit: string;
  problem: string | null; // why the download failed; when ready, why the update did
  updating: boolean; // the download or setup is an update: the one before is used until the setup
  outdated: boolean; // ready, from other versions than this QuTeX's: its update stopped or failed
}

// "80 MB": a download or a size on disk, as Finder counts (1 MB = 10^6 bytes).
export const megabytes = (bytes: number): string => `${Math.round(bytes / 1e6)} MB`;


// What Qiskit code gave: each circuit as OpenQASM 2 or why it couldn't be;
// or why the code stopped, with its line.
export type QiskitAnswer = { circuits: ({ name: string; qasm: string } | { name: string; error: string })[] } | { error: string; line: number | null };

// The draw and run calls fail with this when there is no Python with Qiskit.
export const NO_PYTHON = 'no-python';

export interface PythonApi {
  status(again: boolean): Promise<PythonStatus>;
  pick(path: string): Promise<PythonInfo>; // throws why it can't be used
  forget(): Promise<void>;
  setChoice(choice: PythonChoice): Promise<void>;
  downloadOwn(): Promise<void>; // starts the download; its state comes with the status
  stopOwn(): Promise<void>;
  removeOwn(): Promise<void>;
  // Hears QuTeX's own Python's state as it changes, and when Settings
  // changes which Python is used (null). The dev server has no events: the
  // status is asked again while the download goes on (src/view/pythonStatus.ts).
  listen(heard: (own: OwnPython | null) => void): void;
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
  setChoice: (choice) => invoke('set_python_choice', { choice }),
  downloadOwn: () => invoke('own_python_download'),
  stopOwn: () => invoke('own_python_stop'),
  removeOwn: () => invoke('own_python_remove'),
  listen: (heard) => {
    void listen<OwnPython>('own-python', (e) => heard(e.payload));
    void listen('python-changed', () => heard(null));
  },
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
  status: (again) => post<PythonStatus>('python-status', { again }),
  pick: (path) => post('python-pick', { path }),
  forget: () => post('python-forget', {}),
  setChoice: (choice) => post('python-choice', { choice }),
  downloadOwn: () => post('own-python-download', {}),
  stopOwn: () => post('own-python-stop', {}),
  removeOwn: () => post('own-python-remove', {}),
  listen: () => {},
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
