// A window of the app: the home screen, or one document (v0.4 step 4: a
// window for each document; the back end keeps them, src-tauri/src/windows.rs,
// and src/file/windows.ts asks it). A window starts as the back end says: the
// app's first window offers back unsaved changes kept from last time or shows
// the home screen, and a window made for a file opens it. File > New… (⌘N)
// and the Home button bring the home screen's window forward, or make one;
// the document stays open. Picking a template, a Recent file or a sample on
// the home screen turns its window into that document; File > Open… (⌘O)
// does the same there, and from a document opens the file in a window of its
// own. A file already open in a window brings that window forward instead.
// The saving rules are in src/file/session.ts, the compiling rules in
// src/compile/compiler.ts. Each document opens in the layout Settings says
// (src/settings.ts).

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { TexDocument } from './latex/model.ts';
import type { FieldName } from './latex/preamble.ts';
import { mainText, preambleIn, readAll } from './latex/inputs.ts';
import type { Dialogs, Disk, MainFile, Opened, RecentFile, Recovery } from './file/backend.ts';
import { fileName, tauriDialogs, tauriDisk, textHash } from './file/backend.ts';
import { setWindowTitle } from './view/title.ts';
import { makeFake } from './file/fake.ts';
import { devImages, tauriImages } from './file/images.ts';
import { devBib, tauriBib } from './file/bib.ts';
import { devOpened } from './file/python.ts';
import { refreshPython } from './view/pythonStatus.ts';
import { withInputs } from './file/inputs.ts';
import { Session } from './file/session.ts';
import { fakeWindows, listenHere, sampleKey, tauriWindows } from './file/windows.ts';
import type { Windows } from './file/windows.ts';
import { Compiler } from './compile/compiler.ts';
import { DocSync } from './git/docSync.ts';
import { devCopied, devPages, git, setFakeDisk } from './git/api.ts';
import { openSettings } from './settings.ts';
import { devBuilder, tauriBuilder } from './compile/backend.ts';
import type { Builder } from './compile/backend.ts';
import { compileState } from './compile/status.ts';
import { Pictures } from './circuit/picture.ts';
import { pdfLink } from './pdfLink.ts';
import { autosaveSetting, hiddenSamples, hideSample, layoutMode, onAutosaveChange, onRecentChange, openingLayout } from './settings.ts';
import { fakeFiles, tauriFiles } from './file/manage.ts';
import type { FileActions } from './file/manage.ts';
import { fakeMenu, macMenu } from './view/RecentMenu.tsx';
import type { ShowMenu } from './view/RecentMenu.tsx';
import { Window, currentPlace } from './view/Window.tsx';
import type { Place, WindowActions } from './view/Window.tsx';
import type { LayoutName } from './view/TitleBar.tsx';
import { Home } from './view/Home.tsx';
import type { RowFileActions, TemplateKind } from './view/Home.tsx';
import groverSample from '../tests/fixtures/grover-sample.tex?raw';
import homeworkSample from '../tests/fixtures/homework-sample.tex?raw';
import paperTemplate from '../tests/fixtures/template-paper.tex?raw';
import homeworkTemplate from '../tests/fixtures/template-homework.tex?raw';
import arxivTemplate from '../tests/fixtures/template-arxiv.tex?raw';
import ieeeTemplate from '../tests/fixtures/template-ieee.tex?raw';
import apsTemplate from '../tests/fixtures/template-aps.tex?raw';

const SAMPLES: Record<string, string> = { 'grover-sample.tex': groverSample, 'homework-sample.tex': homeworkSample };
const TEMPLATES: Record<TemplateKind, string> = { paper: paperTemplate, homework: homeworkTemplate, arxiv: arxivTemplate, ieee: ieeeTemplate, aps: apsTemplate };

interface Shown {
  session: Session;
  compiler: Compiler;
  sync: DocSync; // Git sync (v0.5 step 6), kept through reloads as the compiler is
  doc: TexDocument; // the text shown, as blocks
  serial: number; // a new editor for every file opened or reloaded
  place: Place | null; // where the new editor puts the cursor and scrolls to
  layout: LayoutName;
  panel: FieldName | null; // the Document panel opens at this field (a new document from a template)
  main: MainFile | null; // a chapter or subfile opened by itself: the document it is part of
}

// In a plain browser (the checks in scripts/) the disk and the dialogs are
// held in memory.
const tauri = isTauri();
const fake = import.meta.env.DEV && !tauri ? makeFake() : null;
const oneFile: Disk = fake ? fake.disk : tauriDisk; // each file by itself
const disk: Disk = withInputs(oneFile);
const dialogs: Dialogs = fake ? fake.dialogs : tauriDialogs;
const builder: Builder = fake ? devBuilder(fake.placed) : tauriBuilder;
const windows: Windows = fake ? fakeWindows(fake.windows, fake.elsewhere) : tauriWindows;
const files: FileActions = fake ? fakeFiles(fake) : tauriFiles;
if (fake) setFakeDisk(fake);
const showMenu: ShowMenu = fake ? fakeMenu(fake) : macMenu;
const readPdf = (path: string) => builder.readPdf(path);
// Circuits' pictures, kept while the app runs, whichever document shows them.
const pictures = new Pictures((text) => builder.circuitPdf(text));

const settings = { autosave: true };
let serial = 0;
let started = false; // React runs effects twice in development; start-up runs once
// The document shown, or about to be; null for the home screen. Set when it
// is chosen, before React draws it, so an open that follows at once closes
// the right one.
let latest: Shown | null = null;
let show: (next: Shown | null) => void = () => {};
let setOpening: (opening: Opening | null) => void = () => {};

// A paper this long (blocks) puts up the little window while it opens. In
// WebKit, with React's production build, the window can't draw for 0.8 s
// while a paper of 323 blocks opens, 1.6 s for 403 and 2.7 s for 554; his
// paper (66) opens in 0.45 s.
const LONG_PAPER = 250;

// Shows a document just opened. A long paper keeps the window from drawing
// while its blocks are made, and only a slide WebKit runs by itself can move
// meanwhile: so the little window at the centre is up first (his answer,
// 2026-12-20; OpeningWindow), cleared on the first frame after. A window not
// on screen draws no frames: the timers stand in.
async function showOpened(next: Shown) {
  if (next.doc.blocks.length < LONG_PAPER) return show(next);
  const clear = () => setOpening(null);
  setOpening({ name: next.session.getStatus().name, blocks: next.doc.blocks.length });
  await new Promise<void>((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()));
    setTimeout(done, 100);
  });
  show(next);
  requestAnimationFrame(clear);
  setTimeout(clear, 1000);
}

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
      if (latest?.session === session) show({ ...latest, doc: readAll(text, latest.doc.within), serial: ++serial, place: currentPlace(), panel: null });
    },
    onLook: () => lookAtMain(session),
  });
  return session;
}

// The document a chapter is part of, changed since it was read: the chapter
// is drawn and compiled by its preamble as it is now. The editor is made
// again, as by a reload, only when the blocks read differently. A main
// document that is gone, or no longer has the chapter, stays as it was read.
async function lookAtMain(session: Session) {
  const shown = latest;
  if (shown?.session !== session || !shown.main) return;
  const { from } = shown.main;
  const now = await Promise.all([...from.keys()].map((p) => oneFile.stamp(p).catch(() => null)));
  if ([...from.values()].every((stamp, i) => stamp === now[i])) return;
  [...from.keys()].forEach((p, i) => from.set(p, now[i])); // looked at once for each change
  const { path } = session.getStatus();
  const text = session.text();
  const main = path === null ? null : await disk.mainOf!(path, mainText(text)).catch(() => null);
  if (!main || latest?.session !== session) return;
  const { whole } = shown.main;
  latest = { ...latest, main };
  if (main.whole === whole) return show(latest);
  const blocks = (within: string) => JSON.stringify(readAll(text, within).blocks, (key, value: unknown) => (key === 'id' ? undefined : value));
  if (blocks(whole) === blocks(main.whole)) {
    // In the same object: the text blocks were read from is kept by it (convert.ts).
    latest.doc.within = main.whole;
    show(latest);
  } else {
    session.remade(text);
    show({ ...latest, doc: readAll(text, main.whole), serial: ++serial, place: currentPlace(), panel: null });
  }
  latest.compiler.setMain(main);
}

// The layout a document opens in: as Settings says, by default the one it
// was last switched to (kept in the app's settings, by path; a sample's for
// as long as the app runs). Documents with a circuit will open in Three
// panes once circuits are blocks (v0.2).
const sampleLayouts = new Map<string, LayoutName>();
const devLayouts = new Map<string, LayoutName>(); // in a plain browser
async function layoutFor(path: string | null, name: string): Promise<LayoutName> {
  let kept: string | null;
  if (path === null) kept = sampleLayouts.get(name) ?? null;
  else if (tauri) kept = await invoke<string | null>('layout_for', { path }).catch(() => null);
  else kept = devLayouts.get(path) ?? null;
  return openingLayout(await layoutMode(), kept === 'panes' || kept === 'page' ? kept : null);
}

function docSync(session: Session): DocSync {
  const s = new DocSync(session, git);
  s.openSettings = () => openSettings('sync');
  s.confirmFirst = (name, address) => dialogs.firstSync(name, address);
  return s;
}

const shownFor = (session: Session, text: string, layout: LayoutName, panel: FieldName | null = null, main: MainFile | null = null): Shown => ({
  session,
  compiler: new Compiler(builder, session, undefined, main),
  sync: docSync(session),
  doc: readAll(text, main?.whole),
  serial: ++serial,
  place: null,
  layout,
  panel,
  main,
});

// The document that a chapter or subfile at `path` is part of.
const mainFor = (path: string, text: string) => disk.mainOf!(path, mainText(text)).catch(() => null);

// The document shown, closed (which may ask about its unsaved changes);
// false when the person chose to stay.
const closeShown = async () => !latest || (await latest.session.close());

// What the back end keeps this window as showing.
function shownKey(): string | null {
  if (!latest) return null;
  const { path, name } = latest.session.getStatus();
  return path ?? sampleKey(name);
}

// Shows `key` in this window, once the document shown now is closed. False
// when another window shows it (that one came forward) or the person chose
// to stay.
async function takeOver(key: string): Promise<boolean> {
  if (!(await windows.shows(key))) return false;
  if (await closeShown()) return true;
  void windows.shows(shownKey());
  return false;
}

const discard = (path: string) => disk.discardRecovery(path).catch(() => {});

// ---- The home screen's Recent menu (v0.4 step 4's follow-up) ----------------

// Move to Trash… from the home screen: asked first, the PDF beside the file
// offered too. A window that shows the file closes first (trashHere).
async function trashFromHome(path: string) {
  const pdf = await files.pdfBeside(path).catch(() => null);
  const choice = await dialogs.confirmTrash(fileName(path), pdf);
  if (choice === 'cancel') return;
  await files.trash(path, choice === 'both').catch((e) => dialogs.problem('Couldn’t move the file to the Trash', String(e)));
}

// Rename… from the home screen, for the file this window shows: this window
// renames it, so nothing it saves or looks at goes to the old name.
async function renameHere(name: string) {
  const session = latest?.session;
  if (!session) return;
  try {
    await session.rename(async (path) => {
      const done = await files.rename(path, name);
      if (done.kind !== 'done') throw 'Another window shows the file.';
      return done.path;
    });
  } catch (e) {
    await dialogs.problem('Couldn’t rename the file', String(e));
  }
}

// Move to Trash… from the home screen, for the file this window shows: the
// window closes, asking about unsaved changes as closing does, then the file
// goes. Cancel keeps both.
async function trashHere(withPdf: boolean) {
  const path = latest?.session.getStatus().path;
  if (!path || !(await closeShown())) return;
  await files.trash(path, withPdf).catch((e) => dialogs.problem('Couldn’t move the file to the Trash', String(e)));
  if (tauri) await getCurrentWindow().destroy();
  else {
    show(null);
    void windows.shows(null);
  }
}

export function App() {
  const [shown, setShown] = useState<Shown | null>(() => latest);
  const [recent, setRecent] = useState<RecentFile[] | null>(null);
  const [looked, setLooked] = useState(0); // the home window came forward: read Recent again
  const [hidden, setHidden] = useState<string[]>([]); // samples taken off the home screen
  const [gitAsk, setGitAsk] = useState(0); // File > Open from Git…: the home screen's card opens

  useEffect(() => {
    show = (next) => {
      if (latest && latest.compiler !== next?.compiler) latest.compiler.dispose();
      if (latest && latest.sync !== next?.sync) latest.sync.dispose();
      latest = next;
      setShown(next);
    };
  }, []);

  // The home screen's Recent, read each time it shows or its window comes
  // forward (other windows may have opened files since).
  useEffect(() => {
    if (shown) return;
    let stale = false;
    disk.recent().then(
      (r) => !stale && setRecent(r),
      () => !stale && setRecent([]),
    );
    void hiddenSamples().then((h) => !stale && setHidden(h));
    return () => {
      stale = true;
    };
  }, [shown, looked]);

  // Recent changed in any window (a file renamed or moved to the Trash, a
  // sample hidden or shown in Settings): read it again.
  useEffect(() => onRecentChange(() => setLooked((n) => n + 1)), []);

  // What a Recent row's menu does; Recent is read again after each.
  const rowFiles = useMemo<RowFileActions>(() => {
    const again = () => setLooked((n) => n + 1);
    const failed = (title: string) => (e: unknown) => void dialogs.problem(title, String(e));
    return {
      newWindow: (path) => void windows.open(path).catch(failed('Couldn’t open the file')),
      reveal: (path) => void files.reveal(path).catch(failed('Couldn’t show the file in Finder')),
      rename: (path, name) =>
        files.rename(path, name).then(
          () => (again(), true),
          async (e: unknown) => (await dialogs.problem('Couldn’t rename the file', String(e)), false),
        ),
      duplicate: (path) => void files.duplicate(path).then(again, failed('Couldn’t duplicate the file')),
      forget: (path) => void files.forget(path).then(again, failed('Couldn’t change Recent')),
      trash: (path) => void trashFromHome(path).then(again),
      sampleNewWindow: (name) => void windows.openSample(name).catch(failed('Couldn’t open the sample')),
      hideSample: (name) => void hideSample(name).then(again, failed('Couldn’t change Recent')),
    };
  }, []);

  // Recent puts a document first when it opens, and when the sample is
  // saved somewhere; the back end then keeps the window as showing that file.
  useEffect(() => {
    if (!shown) return;
    let remembered: string | null = null;
    const note = () => {
      const { path } = shown.session.getStatus();
      if (path === null || path === remembered) return;
      void disk.remember((remembered = path)).catch(() => {});
      void windows.shows(path);
    };
    note();
    return shown.session.subscribe(note);
  }, [shown]);

  // The toggle: switches at once, and the document remembers it.
  const onLayout = useCallback((layout: LayoutName) => {
    const now = latest;
    if (!now || now.layout === layout) return;
    show({ ...now, layout, place: null, panel: null });
    const { path, name } = now.session.getStatus();
    if (path === null) sampleLayouts.set(name, layout);
    else if (tauri) void invoke('remember_layout', { path, layout }).catch(() => {});
    else devLayouts.set(path, layout);
  }, []);

  // Page's PDF window, fed whenever what it shows changes, and when it opens.
  useEffect(() => {
    if (!shown) return;
    const { session, compiler } = shown;
    const send = () => {
      const c = compiler.getStatus();
      // The editor's document stays here: the PDF window has no use for it, and it can't be copied across.
      pdfLink.send({ name: session.getStatus().name, pdf: c.pdf && { ...c.pdf, doc: undefined }, note: { kind: compileState(c).kind, failure: c.failure } });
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

  // Opens the file at `path` in this window once the document shown now is
  // closed (which may ask about its unsaved changes), offering back unsaved
  // changes kept for it; when another window shows it, that one comes
  // forward instead. `panel`: the Document panel opens at this field.
  const openPath = useCallback(async (path: string, panel: FieldName | null = null) => {
    const read = () => disk.read(path);
    let opened: Opened;
    try {
      opened = await read();
    } catch (e) {
      await dialogs.problem('Couldn’t open the file', String(e));
      setLooked((n) => n + 1); // gone from the disk: gone from Recent
      return;
    }
    const samePath = latest?.session.getStatus().path === path;
    if (!(await takeOver(path))) return;
    if (samePath) opened = await read().catch(() => opened); // closing may have saved it
    let text = opened.text;
    const copy = (await disk.recoveries().catch(() => [] as Recovery[])).find((r) => r.path === path);
    if (copy && copy.text !== opened.text) {
      const choice = await dialogs.restore(fileName(path), copy.saved, copy.base !== textHash(opened.text));
      if (choice === 'restore') text = copy.text;
      else await discard(path);
    } else if (copy) await discard(path);
    const name = fileName(path);
    await showOpened(shownFor(newSession(path, name, opened.text, opened.stamp), text, await layoutFor(path, name), panel, await mainFor(path, text)));
  }, []);

  // ⌘N: the home screen's window, brought forward or made. The back end
  // does ⌘N itself; this is its way for the checks in a plain browser.
  const goHome = useCallback(async () => {
    await windows.home().catch((e) => dialogs.problem('Couldn’t open the home screen', String(e)));
  }, []);

  // The Home button: the home screen in this window, once the document
  // shown is closed, which may ask about its unsaved changes (his ask of
  // 2026-12-15; from v0.4 step 4 it opened the home window, as ⌘N does).
  // The back end closes the document's PDF window (window_shows).
  const homeHere = useCallback(async () => {
    if (!latest || !(await closeShown())) return;
    show(null);
    void windows.shows(null);
  }, []);

  const openSample = useCallback(async (name: string) => {
    const text = SAMPLES[name];
    if (text === undefined || !(await takeOver(sampleKey(name)))) return;
    show(shownFor(newSession(null, name, text, null), text, await layoutFor(null, name)));
  }, []);

  const pickAndOpen = useCallback(async () => {
    const path = await dialogs.pickToOpen();
    if (path) await openPath(path);
  }, [openPath]);

  // File > Open… (⌘O): on the home screen, here; from a document, in a
  // window of its own.
  const openFromMenu = useCallback(async () => {
    if (!latest) return pickAndOpen();
    const path = await dialogs.pickToOpen();
    if (!path) return;
    await windows.open(path).catch((e) => dialogs.problem('Couldn’t open the file', String(e)));
  }, [pickAndOpen]);

  // A new document from a template: asks for a name and a place, writes the
  // template there and opens it, with the Document panel at its title.
  const fromTemplate = useCallback(
    async (kind: TemplateKind) => {
      const path = await dialogs.pickToSave(kind === 'homework' ? 'homework.tex' : 'paper.tex');
      if (!path) return;
      try {
        await disk.write(path, TEMPLATES[kind]);
      } catch (e) {
        await dialogs.problem('Couldn’t make the document', String(e));
        return;
      }
      await openPath(path, 'title');
    },
    [openPath],
  );

  // At start, as the back end says: the file or sample this window was made
  // for (or reopened with, when QuTeX last quit with it open); or, in the
  // app's first window, the newest unsaved changes kept from last time, if
  // the person wants them back.
  useEffect(() => {
    if (started) return;
    started = true;
    void (async () => {
      settings.autosave = await autosaveSetting();
      const start = await windows.start();
      if (start.kind === 'open') return openPath(start.path);
      if (start.kind === 'sample') return openSample(start.name);
      if (start.kind === 'pick') return pickAndOpen();
      if (start.kind === 'git') return setGitAsk((n) => n + 1);
      if (start.kind === 'home') return;
      const [copy] = await disk.recoveries().catch(() => [] as Recovery[]);
      if (!copy) return;
      const opened = await disk.read(copy.path).catch(() => null); // null: moved, deleted or unreadable
      if (opened?.text === copy.text) return discard(copy.path);
      const choice = await dialogs.restore(fileName(copy.path), copy.saved, opened !== null && copy.base !== textHash(opened.text));
      if (choice === 'discard') return discard(copy.path);
      if (!(await takeOver(copy.path))) return;
      const name = fileName(copy.path);
      await showOpened(shownFor(newSession(copy.path, name, opened?.text ?? null, opened?.stamp ?? null), copy.text, await layoutFor(copy.path, name), null, await mainFor(copy.path, copy.text)));
    })();
  }, [openPath, openSample, pickAndOpen]);

  // Autosave changed in the File menu or the Settings window.
  useEffect(
    () =>
      onAutosaveChange((on) => {
        settings.autosave = on;
        latest?.session.setAutosave(on);
      }),
    [],
  );

  // The menus (src-tauri/src/lib.rs; the back end sends their commands to
  // the window in front alone), closing the window, and focus.
  useEffect(() => {
    if (!tauri) return;
    const win = getCurrentWindow();
    const stops = [
      listenHere('menu-open', () => void openFromMenu()),
      // File > Open from Git…: the back end sends it to the home window alone.
      listenHere('menu-open-git', () => setGitAsk((n) => n + 1)),
      listenHere('menu-save', () => void latest?.session.save('user')),
      listenHere('menu-compile', () => latest?.compiler.compileNow()),
      // From the home window's Recent menu, for the file this window shows.
      listenHere<string>('rename-asked', (e) => void renameHere(e.payload)),
      listenHere<boolean>('trash-asked', (e) => void trashHere(e.payload)),
      // macOS wants to quit (⌘Q, the Dock, logging out): the back end asks
      // each window in turn; ask as closing does, then answer
      // (src-tauri/src/quit.rs, windows.rs).
      listenHere('quit-requested', async () => {
        let quit = false;
        try {
          quit = await closeShown();
        } finally {
          await invoke('quit_reply', { quit });
        }
      }),
      win.onCloseRequested(async (e) => {
        if (!(await closeShown())) e.preventDefault();
      }),
      win.onFocusChanged(({ payload: focused }) => {
        if (focused && !latest) setLooked((n) => n + 1);
        if (focused) void latest?.session.look();
        else latest?.session.blurred();
      }),
    ];
    void Promise.all(stops).then(() => invoke('quit_ready'));
    return () => stops.forEach((stop) => void stop.then((unlisten) => unlisten()));
  }, [openFromMenu]);

  // In a plain browser, for the checks in scripts/.
  useEffect(() => {
    if (!fake) return;
    const blurred = () => latest?.session.blurred();
    const focused = () => {
      if (!latest) setLooked((n) => n + 1);
      void latest?.session.look();
    };
    addEventListener('blur', blurred);
    addEventListener('focus', focused);
    const w = window as unknown as DevHooks;
    // Shows any .tex text, as a file of that name (in memory).
    w.showTex = async (name, text) => {
      if (!(await closeShown())) return;
      fake.put(`/sample/${name}`, text);
      await openPath(`/sample/${name}`);
    };
    w.qutex = {
      fake,
      session: () => latest!.session,
      compiler: () => latest!.compiler,
      gitSync: () => latest!.sync,
      gitPages: () => [...devPages],
      gitCopied: () => [...devCopied],
      setLayout: onLayout,
      open: openPath,
      home: homeHere,
      homeWindow: goHome,
      openGitMenu: () => setGitAsk((n) => n + 1),
      openMenu: openFromMenu,
      showSample: (name = 'grover-sample.tex') => openSample(name),
      setAutosave: (on) => {
        settings.autosave = on;
        latest?.session.setAutosave(on);
      },
      opened: () => [...devOpened],
      refreshPython,
      renameAsked: renameHere,
      trashAsked: trashHere,
    };
    return () => {
      removeEventListener('blur', blurred);
      removeEventListener('focus', focused);
      delete w.showTex;
      delete w.qutex;
    };
  }, [openPath, onLayout, goHome, homeHere, openFromMenu, openSample]);

  return (
    <>
      {shown ? (
        <DocumentView shown={shown} onLayout={onLayout} onHome={() => void homeHere()} />
      ) : (
        <HomeView
          recent={recent}
          hiddenSamples={hidden}
          onTemplate={fromTemplate}
          onOpen={pickAndOpen}
          onRecent={openPath}
          onSample={openSample}
          files={rowFiles}
          showMenu={showMenu}
          gitAsk={gitAsk}
        />
      )}
      <OpeningWindow />
    </>
  );
}

interface Opening {
  name: string;
  blocks: number;
}

// The little window at the centre while a long paper opens (showOpened).
// Its own state, so putting it up doesn't draw the page again.
function OpeningWindow() {
  const [opening, set] = useState<Opening | null>(null);
  useEffect(() => {
    setOpening = set;
  }, []);
  if (!opening) return null;
  return (
    <div className="opening" role="status">
      <div className="opening-name">{opening.name}</div>
      <div>Opening {opening.blocks.toLocaleString('en-US')} blocks</div>
      <div className="opening-track">
        <div className="opening-bar" />
      </div>
    </div>
  );
}

function HomeView(props: Parameters<typeof Home>[0]) {
  useEffect(() => {
    setWindowTitle('QuTeX');
  }, []);
  return <Home {...props} />;
}

function DocumentView({ shown, onLayout, onHome }: { shown: Shown; onLayout: (l: LayoutName) => void; onHome: () => void }) {
  const status = useSyncExternalStore(shown.session.subscribe, shown.session.getStatus);
  useEffect(() => {
    setWindowTitle(status.name);
  }, [status.name]);
  return (
    <Window
      key={shown.serial}
      session={shown.session}
      compiler={shown.compiler}
      sync={shown.sync}
      doc={shown.doc}
      place={shown.place}
      layout={shown.layout}
      panel={shown.panel}
      main={shown.main}
      onLayout={onLayout}
      onHome={onHome}
      actions={actions}
    />
  );
}

const actions: WindowActions = {
  openFile: (path) => void windows.open(path).catch((e) => dialogs.problem('Couldn’t open the file', String(e))),
  async changeMain(change) {
    const main = latest?.main;
    if (!main) return false;
    try {
      const { text } = await oneFile.read(main.path);
      const preamble = preambleIn(text);
      if (preamble === null) throw `${fileName(main.path)} has no \\begin{document} now.`;
      await oneFile.write(main.path, change(preamble) + text.slice(preamble.length));
    } catch (e) {
      await dialogs.problem(`Couldn’t change ${fileName(main.path)}`, String(e));
      return false;
    }
    void latest?.session.look();
    return true;
  },
  readPdf,
  readSynctex: (pdf) => builder.readSynctex(pdf),
  focusWindow: () => {
    if (tauri) void getCurrentWindow().setFocus().catch(() => {});
    else window.focus();
  },
  pictures,
  images: fake ? devImages : tauriImages,
  pickImage: () => dialogs.pickImage(),
  pickPython: () => dialogs.pickPython(),
  bib: fake ? devBib : tauriBib,
  pickBib: () => dialogs.pickBib(),
  showMenu,
  async copyText(text) {
    if (tauri) await invoke('copy_text', { text });
    else fake!.copied.push(text);
  },
  async saveFile(suggested, text, notOver) {
    const path = await dialogs.pickToSave(suggested);
    if (!path) return null;
    if (path === notOver) {
      await dialogs.problem('Couldn’t save the figure', 'That is the document’s own file. Pick another name.');
      return null;
    }
    try {
      await disk.write(path, text);
      return path;
    } catch (e) {
      await dialogs.problem('Couldn’t save the figure', String(e));
      return null;
    }
  },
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
    open: (path: string) => Promise<void>; // here, as from the home screen
    home: () => Promise<void>; // the Home button: the home screen here, once the document is closed
    homeWindow: () => Promise<void>; // ⌘N: the home window, logged in fake.windows
    openMenu: () => Promise<void>; // File > Open…
    openGitMenu: () => void; // File > Open from Git…, as the home window hears it
    showSample: (name?: string) => Promise<void>;
    setAutosave: (on: boolean) => void;
    compiler: () => Compiler;
    gitSync: () => DocSync; // the shown document's Git sync (v0.5 step 6)
    gitPages: () => string[]; // pages Git sync would have opened in the browser
    gitCopied: () => string[]; // what Git sync's cards put on the pasteboard (GitHub's code)
    setLayout: (layout: LayoutName) => void;
    opened: () => string[]; // pages the app would have opened in the browser
    refreshPython: (again: boolean) => Promise<void>; // asks which Python again, as the window coming forward does
    renameAsked: (name: string) => Promise<void>; // the home window's Rename… for the file shown here (the back end's "rename-asked")
    trashAsked: (withPdf: boolean) => Promise<void>; // and its Move to Trash… ("trash-asked")
  };
}
