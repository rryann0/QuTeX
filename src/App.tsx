// The app's window and the file shown in it. At start it opens a .tex file
// named on the command line, or offers back unsaved changes kept from last
// time, or shows the paper sample. File > Open… (⌘O) opens any .tex file.
// The saving rules are in src/file/session.ts, the compiling rules in
// src/compile/compiler.ts. Each document opens in the layout it was last
// switched to, or else as a Page.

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
import { Compiler } from './compile/compiler.ts';
import { devBuilder, tauriBuilder } from './compile/backend.ts';
import type { Builder } from './compile/backend.ts';
import { compileState } from './compile/status.ts';
import { pdfLink } from './pdfLink.ts';
import { Window, currentPlace } from './view/Window.tsx';
import type { Place, WindowActions } from './view/Window.tsx';
import type { LayoutName } from './view/TitleBar.tsx';
import sampleText from '../tests/fixtures/grover-sample.tex?raw';

interface Shown {
  session: Session;
  compiler: Compiler;
  doc: TexDocument; // the text shown, as blocks
  serial: number; // a new editor for every file opened or reloaded
  place: Place | null; // where the new editor puts the cursor and scrolls to
  layout: LayoutName;
}

// In a plain browser (the checks in scripts/) the disk and the dialogs are
// held in memory.
const tauri = isTauri();
const fake = import.meta.env.DEV && !tauri ? makeFake() : null;
const disk: Disk = fake ? fake.disk : tauriDisk;
const dialogs: Dialogs = fake ? fake.dialogs : tauriDialogs;
const builder: Builder = fake ? devBuilder(fake.placed) : tauriBuilder;
const readPdf = (path: string) => builder.readPdf(path);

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

// The layout a document was last switched to (kept in the app's settings, by
// path); a document never switched opens as a Page. Documents with a circuit
// will open in Three panes once circuits are blocks (v0.2).
const sampleLayout: { layout: LayoutName } = { layout: 'page' };
async function layoutFor(path: string | null): Promise<LayoutName> {
  if (path === null) return sampleLayout.layout;
  const kept = tauri ? await invoke<string | null>('layout_for', { path }).catch(() => null) : (devLayouts.get(path) ?? null);
  return kept === 'panes' ? 'panes' : 'page';
}
const devLayouts = new Map<string, LayoutName>(); // in a plain browser

// Settles once the app has decided, at start, what to show: the sample
// shown meanwhile isn't compiled if a file opens in its place.
let startedUp: () => void = () => {};
const startup = new Promise<void>((resolve) => (startedUp = resolve));

const shownFor = (session: Session, text: string, layout: LayoutName, after?: Promise<void>): Shown => ({
  session,
  compiler: new Compiler(builder, session, after),
  doc: readDocument(text),
  serial: ++serial,
  place: null,
  layout,
});
const sample = () => shownFor(newSession(null, 'grover-sample.tex', sampleText, null), sampleText, sampleLayout.layout, startup);
const shownNow = () => latest!.session;

const discard = (path: string) => disk.discardRecovery(path).catch(() => {});

export function App() {
  const [shown, setShown] = useState<Shown>(() => (latest ??= sample()));
  const status = useSyncExternalStore(shown.session.subscribe, shown.session.getStatus);

  useEffect(() => {
    show = (next) => {
      if (latest && latest.compiler !== next.compiler) latest.compiler.dispose();
      latest = next;
      setShown(next);
    };
  }, []);

  // The toggle: switches at once, and the document remembers it.
  const onLayout = useCallback((layout: LayoutName) => {
    const now = latest!;
    if (now.layout === layout) return;
    show({ ...now, layout, place: null, serial: now.serial });
    const path = now.session.getStatus().path;
    if (path === null) sampleLayout.layout = layout;
    else if (tauri) void invoke('remember_layout', { path, layout }).catch(() => {});
    else devLayouts.set(path, layout);
  }, []);

  // Page's PDF window, fed whenever what it shows changes, and when it opens.
  useEffect(() => {
    const { session, compiler } = shown;
    const send = () => {
      const c = compiler.getStatus();
      pdfLink.send({ name: session.getStatus().name, pdf: c.pdf, note: { kind: compileState(c).kind, failure: c.failure } });
    };
    send();
    const stops = [compiler.subscribe(send), session.subscribe(send), pdfLink.onReady(send)];
    return () => stops.forEach((stop) => stop());
  }, [shown]);

  // ⌘↩ compiles. In the app the File menu's Compile item takes it first.
  useEffect(() => {
    if (tauri) return;
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        latest?.compiler.compileNow();
      }
    };
    addEventListener('keydown', keys, true);
    return () => removeEventListener('keydown', keys, true);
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
    show(shownFor(newSession(path, fileName(path), opened.text, opened.stamp), text, await layoutFor(path)));
  }, []);

  // At start: the file named on the command line, or the newest unsaved
  // changes kept from last time, if the person wants them back.
  useEffect(() => {
    if (started) return;
    started = true;
    void (async () => {
      try {
        await start();
      } finally {
        startedUp();
      }
    })();
    async function start() {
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
      show(shownFor(newSession(copy.path, fileName(copy.path), opened?.text ?? null, opened?.stamp ?? null), copy.text, await layoutFor(copy.path)));
    }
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
      listen('menu-compile', () => latest?.compiler.compileNow()),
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
      compiler: () => latest!.compiler,
      setLayout: onLayout,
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
  }, [openPath, onLayout]);

  return (
    <Window
      key={shown.serial}
      session={shown.session}
      compiler={shown.compiler}
      doc={shown.doc}
      place={shown.place}
      layout={shown.layout}
      onLayout={onLayout}
      actions={actions}
    />
  );
}

const actions: WindowActions = {
  readPdf,
  openPdf() {
    const name = latest!.session.getStatus().name.replace(/\.tex$/, '') + '.pdf';
    if (tauri) void invoke('open_pdf_window', { title: name }).catch((e) => dialogs.problem('Couldn’t open the PDF window', String(e)));
    else window.open('/?window=pdf', 'qutex-pdf');
  },
  noTex() {
    void dialogs.noTex().then((open) => {
      if (open) return builder.openMacTeXPage();
    });
  },
  failure(message) {
    void dialogs.problem('Couldn’t compile', message);
  },
};

export interface DevHooks {
  showTex?: (name: string, text: string) => Promise<void>;
  qutex?: {
    fake: NonNullable<typeof fake>;
    session: () => Session;
    open: (path: string) => Promise<void>;
    showSample: () => Promise<void>;
    setAutosave: (on: boolean) => void;
    compiler: () => Compiler;
    setLayout: (layout: LayoutName) => void;
  };
}
