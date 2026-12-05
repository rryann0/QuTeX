// The app's window and the file shown in it. At start it opens a .tex file
// named on the command line, or offers back unsaved changes kept from last
// time, or shows the paper sample. File > Open… (⌘O) opens any .tex file.
// The saving rules are in src/file/session.ts; compiling arrives in step 4.

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { TexDocument } from './latex/model.ts';
import { readDocument } from './latex/read.ts';
import type { Dialogs, Disk, Opened, Recovery } from './file/backend.ts';
import { fileName, tauriDialogs, tauriDisk, textHash } from './file/backend.ts';
import { makeFake } from './file/fake.ts';
import { Session } from './file/session.ts';
import { Window, currentPlace } from './view/Window.tsx';
import type { Place } from './view/Window.tsx';
import sampleText from '../tests/fixtures/grover-sample.tex?raw';

interface Shown {
  session: Session;
  doc: TexDocument; // the text shown, as blocks
  serial: number; // a new editor for every file opened or reloaded
  place: Place | null; // where the new editor puts the cursor and scrolls to
}

// In a plain browser (the checks in scripts/) the disk and the dialogs are
// held in memory.
const tauri = isTauri();
const fake = import.meta.env.DEV && !tauri ? makeFake() : null;
const disk: Disk = fake ? fake.disk : tauriDisk;
const dialogs: Dialogs = fake ? fake.dialogs : tauriDialogs;

const settings = { autosave: true };
let serial = 0;
let started = false; // React runs effects twice in development; start-up runs once
// The document shown, or about to be: set when it is chosen, before React
// draws it, so an open that follows at once closes the right one.
let latest: Shown | null = null;
let show: (next: Shown) => void = () => {};

function newSession(path: string | null, name: string, diskText: string | null, stamp: string | null): Session {
  const session: Session = new Session({
    path,
    name,
    diskText,
    stamp,
    autosave: settings.autosave,
    disk,
    dialogs,
    onReload: (text) => {
      if (latest?.session === session) show({ ...latest, doc: readDocument(text), serial: ++serial, place: currentPlace() });
    },
  });
  return session;
}

const shownFor = (session: Session, text: string): Shown => ({ session, doc: readDocument(text), serial: ++serial, place: null });
const sample = () => shownFor(newSession(null, 'grover-sample.tex', sampleText, null), sampleText);
const shownNow = () => latest!.session;

const discard = (path: string) => disk.discardRecovery(path).catch(() => {});

export function App() {
  const [shown, setShown] = useState<Shown>(() => (latest ??= sample()));
  const status = useSyncExternalStore(shown.session.subscribe, shown.session.getStatus);

  useEffect(() => {
    show = (next) => {
      latest = next;
      setShown(next);
    };
  }, []);

  useEffect(() => {
    document.title = status.name;
    if (tauri) void getCurrentWindow().setTitle(status.name);
  }, [status.name]);

  // Opens the file at `path` once the document shown now is closed (which
  // may ask about its unsaved changes), offering back unsaved changes kept
  // for it.
  const openPath = useCallback(async (path: string) => {
    const read = () => disk.read(path);
    let opened: Opened;
    try {
      opened = await read();
    } catch (e) {
      await dialogs.problem('Couldn’t open the file', String(e));
      return;
    }
    const current = shownNow();
    const samePath = current.getStatus().path === path;
    if (!(await current.close())) return;
    if (samePath) opened = await read().catch(() => opened); // closing may have saved it
    let text = opened.text;
    const copy = (await disk.recoveries().catch(() => [] as Recovery[])).find((r) => r.path === path);
    if (copy && copy.text !== opened.text) {
      const choice = await dialogs.restore(fileName(path), copy.saved, copy.base !== textHash(opened.text));
      if (choice === 'restore') text = copy.text;
      else await discard(path);
    } else if (copy) await discard(path);
    show(shownFor(newSession(path, fileName(path), opened.text, opened.stamp), text));
  }, []);

  // At start: the file named on the command line, or the newest unsaved
  // changes kept from last time, if the person wants them back.
  useEffect(() => {
    if (started) return;
    started = true;
    void (async () => {
      if (tauri) settings.autosave = await invoke<boolean>('autosave_setting').catch(() => true);
      shownNow().setAutosave(settings.autosave);
      const named = tauri ? await invoke<string | null>('launch_path').catch(() => null) : null;
      if (named) return openPath(named);
      const [copy] = await disk.recoveries().catch(() => [] as Recovery[]);
      if (!copy) return;
      const opened = await disk.read(copy.path).catch(() => null); // null: moved, deleted or unreadable
      if (opened?.text === copy.text) return discard(copy.path);
      const choice = await dialogs.restore(fileName(copy.path), copy.saved, opened !== null && copy.base !== textHash(opened.text));
      if (choice === 'discard') return discard(copy.path);
      if (!(await shownNow().close())) return;
      show(shownFor(newSession(copy.path, fileName(copy.path), opened?.text ?? null, opened?.stamp ?? null), copy.text));
    })();
  }, [openPath]);

  // The menus (src-tauri/src/lib.rs), closing the window, and focus.
  useEffect(() => {
    if (!tauri) return;
    const win = getCurrentWindow();
    const stops = [
      listen('menu-open', async () => {
        const path = await dialogs.pickToOpen();
        if (path) await openPath(path);
      }),
      listen('menu-save', () => void shownNow().save('user')),
      // macOS wants to quit (⌘Q, the Dock, logging out): ask as closing does,
      // then answer (src-tauri/src/quit.rs).
      listen('quit-requested', async () => {
        let quit = false;
        try {
          quit = await shownNow().close();
        } finally {
          await invoke('quit_reply', { quit });
        }
      }),
      listen<boolean>('autosave-changed', (e) => {
        settings.autosave = e.payload;
        shownNow().setAutosave(e.payload);
      }),
      win.onCloseRequested(async (e) => {
        if (!(await shownNow().close())) e.preventDefault();
      }),
      win.onFocusChanged(({ payload: focused }) => {
        if (focused) void shownNow().look();
        else shownNow().blurred();
      }),
    ];
    void Promise.all(stops).then(() => invoke('quit_ready'));
    return () => stops.forEach((stop) => void stop.then((unlisten) => unlisten()));
  }, [openPath]);

  // In a plain browser, for the checks in scripts/.
  useEffect(() => {
    if (!fake) return;
    const blurred = () => shownNow().blurred();
    const focused = () => void shownNow().look();
    addEventListener('blur', blurred);
    addEventListener('focus', focused);
    const w = window as unknown as DevHooks;
    // Shows any .tex text, as a file of that name (in memory).
    w.showTex = async (name, text) => {
      if (!(await shownNow().close())) return;
      fake.put(`/sample/${name}`, text);
      await openPath(`/sample/${name}`);
    };
    w.qutex = {
      fake,
      session: shownNow,
      open: openPath,
      showSample: async () => {
        if (await shownNow().close()) show(sample());
      },
      setAutosave: (on) => {
        settings.autosave = on;
        shownNow().setAutosave(on);
      },
    };
    return () => {
      removeEventListener('blur', blurred);
      removeEventListener('focus', focused);
      delete w.showTex;
      delete w.qutex;
    };
  }, [openPath]);

  return <Window key={shown.serial} session={shown.session} doc={shown.doc} place={shown.place} />;
}

export interface DevHooks {
  showTex?: (name: string, text: string) => Promise<void>;
  qutex?: {
    fake: NonNullable<typeof fake>;
    session: () => Session;
    open: (path: string) => Promise<void>;
    showSample: () => Promise<void>;
    setAutosave: (on: boolean) => void;
  };
}
