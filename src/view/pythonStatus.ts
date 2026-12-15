// Which Python with Qiskit the window uses (docs/SPEC.md, "Bloch sphere" and
// "QuTeX's own Python"), asked of the back end once and again whenever the
// window comes forward: while none was found, Qiskit may have been installed
// since. Every window hears when Settings changes which Python is used, and
// QuTeX's own Python's state while it downloads and is set up, so each
// sphere waiting for it is drawn once it is ready. The dev server has no
// events, so there the status is asked again while it is on its way.

import { useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { megabytes, python, pythonPlace } from '../file/python.ts';
import type { OwnPython, PythonStatus } from '../file/python.ts';

let now: PythonStatus | null = null;
let asking: Promise<void> | null = null;
const listeners = new Set<() => void>();
const told = () => {
  for (const l of listeners) l();
};

const onItsWay = (own: OwnPython | null | undefined) => own?.state === 'downloading' || own?.state === 'setting-up';

// In a plain browser: asked again four times a second while it comes.
let polling: ReturnType<typeof setTimeout> | null = null;
function pollWhileOnItsWay() {
  if (isTauri() || polling || !onItsWay(now?.own)) return;
  polling = setTimeout(() => {
    polling = null;
    void refreshPython();
  }, 250);
}

// Asks again; `again`: look for a Python again rather than use the one found.
export function refreshPython(again = false): Promise<void> {
  if (asking && !again) return asking;
  const p: Promise<void> = python.status(again).then(
    (s) => void (now = s),
    (e) => void (now = { python: null, picked: null, problem: `Couldn’t find out which Python to use: ${String(e)}`, home: '', choice: 'auto', yours: null, own: null }),
  );
  asking = p;
  void p.finally(() => {
    if (asking === p) asking = null;
    told();
    pollWhileOnItsWay();
  });
  return p;
}

// After what is being asked now: its answer may be from before the change.
const askAfter = () => void (asking ?? Promise.resolve()).then(() => refreshPython());

// QuTeX's own Python's new state (null: Settings changed which Python).
function heard(own: OwnPython | null) {
  if (own && now && onItsWay(own)) {
    now = { ...now, own };
    return told();
  }
  // Ready, gone or failed: which Python is used may have changed with it.
  askAfter();
}

let heardOnce = false;
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!heardOnce) {
    heardOnce = true;
    addEventListener('focus', () => void refreshPython(!!now && !now.yours && !now.picked));
    python.listen(heard);
  }
  if (!now && !asking) void refreshPython();
  return () => void listeners.delete(listener);
}

export const pythonNow = (): PythonStatus | null => now;

// The status, or null until the back end has answered.
export const usePythonStatus = (): PythonStatus | null => useSyncExternalStore(subscribe, () => now);

// A part of it (a string or null), for a window that should draw again only
// when that part changes.
export const usePythonPart = <T extends string | null>(part: (s: PythonStatus | null) => T): T => useSyncExternalStore(subscribe, () => part(now));

// Hears every change of the status; gives the way to stop.
export const watchPython = (listener: () => void): (() => void) => subscribe(listener);

// Download Python, Stop and Remove: what follows comes with the status. Gives
// why it couldn't, if it couldn't.
async function ownDo(job: () => Promise<void>): Promise<string | null> {
  let why: string | null = null;
  try {
    await job();
  } catch (e) {
    why = String(e).replace(/^Error: /, '');
  }
  await refreshPython();
  return why;
}
export const downloadOwn = () => ownDo(() => python.downloadOwn());
export const stopOwn = () => ownDo(() => python.stopOwn());
export const removeOwn = () => ownDo(() => python.removeOwn());

// QuTeX's own Python is offered where Python is missing unless Settings says
// to use the user's own only.
export const offersOwn = (s: PythonStatus | null): s is PythonStatus & { own: OwnPython } => !!s?.own && s.choice !== 'yours';

// "Drawn by Qiskit 2.2.1, with the Python in ~/anaconda3/envs/qiskit_jupyter".
export function drawnBy(s: PythonStatus | null): string | null {
  if (s?.python?.own) return `Drawn by Qiskit ${s.python.qiskit}, with QuTeX’s own Python`;
  return s?.python ? `Drawn by Qiskit ${s.python.qiskit}, with the Python in ${pythonPlace(s.python.path, s.home)}` : null;
}

// QuTeX's own Python on its way: "Downloading QuTeX’s own Python: 35 of
// 82 MB." Null when it isn't, or when it wouldn't be used.
export function ownUnderway(s: PythonStatus | null): string | null {
  if (!offersOwn(s) || s.python) return null;
  if (s.own.state === 'downloading') return `Downloading QuTeX’s own Python: ${Math.round(s.own.got / 1e6)} of ${megabytes(s.own.size)}.`;
  if (s.own.state === 'setting-up') return s.own.updating ? 'Setting up the update to QuTeX’s own Python: about 15 seconds.' : 'Setting up QuTeX’s own Python, once: about 15 seconds.';
  return null;
}

// What the box, the card and the note say about QuTeX's own Python while it
// isn't there, by Settings' choice: offered (Automatic), or picked in
// Settings and not downloaded yet; or why its download failed.
export function ownOffer(s: PythonStatus & { own: OwnPython }, opening: string): string {
  if (s.own.state === 'failed') return `Couldn’t download QuTeX’s own Python: ${s.own.problem}. Press Download again.`;
  if (s.choice === 'own') return `Settings uses QuTeX’s own Python, which isn’t downloaded yet: ${ownWhat(s.own)}.`;
  return `${opening} It can download its own: ${ownWhat(s.own)}.`;
}

// What QuTeX's own Python is, in the offer.
const ownWhat = (own: OwnPython): string => `Python with Qiskit and matplotlib, about ${megabytes(own.size)}, once`;
