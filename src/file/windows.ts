// A window for each document (v0.4 step 4; docs/SPEC.md, "Windows"). The
// back end (src-tauri/src/windows.rs) keeps what each window shows, so a file
// already open brings its window forward instead of opening twice. The page
// in each window asks once what to show first, and says what it shows from
// then on. In a plain browser (the checks in scripts/) the page is one window:
// what it would ask of the others is logged (fake.ts).

import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { Event, UnlistenFn } from '@tauri-apps/api/event';
import { listen } from '@tauri-apps/api/event';

// What a window shows first: the app's first window looks for unsaved
// changes kept from last time; a window made for a file opens it; 'pick' is
// the home screen with the Open dialog over it (File > Open… with no
// document window in front); 'git', the home screen with Open from Git…'s
// card open (File > Open from Git… with no home window); 'sample', a sample
// as it is built in (a window open when QuTeX last quit, opened again at
// start).
export type Start = { kind: 'first' } | { kind: 'home' } | { kind: 'pick' } | { kind: 'git' } | { kind: 'open'; path: string } | { kind: 'sample'; name: string };

export interface Windows {
  start(): Promise<Start>;
  // This window shows `key` from now on (a file's path, or sampleKey(name);
  // null for the home screen). False when another window shows it: that one
  // came forward instead.
  shows(key: string | null): Promise<boolean>;
  // Opens the file in a window of its own, or brings forward the one that
  // shows it. Throws why it can't be opened.
  open(path: string): Promise<void>;
  // The home screen's window, made or brought forward (⌘N).
  home(): Promise<void>;
  // A sample in a window of its own (Open in New Window in its Recent menu),
  // or the window that shows it brought forward.
  openSample(name: string): Promise<void>;
}

export const sampleKey = (name: string) => `sample:${name}`;

export const tauriWindows: Windows = {
  start: () => invoke<Start>('window_start').catch(() => ({ kind: 'first' }) as Start),
  shows: (key) => invoke<boolean>('window_shows', { key }).catch(() => true),
  open: (path) => invoke('open_document', { path }),
  home: () => invoke('open_home'),
  openSample: (name) => invoke('open_sample_window', { name }),
};

// For the page in a plain browser: `log` gets "home", "open <path>" and
// "front <key>" (another window shows it), and `elsewhere` holds the keys
// the check says other windows show. `?open=<path>` starts as a window made
// for that file, `?sample=<name>` as one reopened with a sample.
export function fakeWindows(log: string[], elsewhere: Set<string>): Windows {
  return {
    async start() {
      const query = new URLSearchParams(location.search);
      const path = query.get('open');
      const sample = query.get('sample');
      if (path) return { kind: 'open', path };
      return sample ? { kind: 'sample', name: sample } : { kind: 'first' };
    },
    async shows(key) {
      if (key === null || !elsewhere.has(key)) return true;
      log.push(`front ${key}`);
      return false;
    },
    async open(path) {
      log.push(elsewhere.has(path) ? `front ${path}` : `open ${path}`);
    },
    async home() {
      log.push('home');
    },
    async openSample(name) {
      const key = sampleKey(name);
      log.push(elsewhere.has(key) ? `front ${key}` : `open ${key}`);
    },
  };
}

// Listens for an event sent to this window alone (the menu's commands, the
// quit question), and for those sent to every window. Tauri's plain listen()
// hears events sent to any window.
export function listenHere<T>(event: string, handler: (e: Event<T>) => void): Promise<UnlistenFn> {
  if (!isTauri()) return Promise.resolve(() => {});
  try {
    return getCurrentWebviewWindow().listen<T>(event, handler);
  } catch {
    return listen<T>(event, handler); // no window to name (the security-policy check)
  }
}
