// The saving rules for the document open in the window (docs/SPEC.md,
// "Files"):
//
// - Autosave on: the file is saved a moment after typing stops, and when the
//   window loses focus or closes. Off: ⌘S saves, and a recovery copy of
//   unsaved changes is kept a moment after typing stops.
// - Closing with unsaved changes (autosave off, a save that failed, or the
//   sample) asks Save, Don't Save or Cancel.
// - The file is looked at every second. When another app changed it, it is
//   reloaded; when there are unsaved changes here too, the person picks which
//   version to keep. Before any save the file is looked at again, so a save
//   never writes over a change it hasn't seen.
// - A file that was moved or deleted, or that another app left unreadable,
//   isn't written again until ⌘S.
//
// The session knows nothing of the editor or of Tauri. The window gives it a
// function that returns the file's text as it would be saved now; the app
// gives it the disk and the dialogs (backend.ts). Everything that touches the
// file runs one job at a time, in order.

import type { Dialogs, Disk } from './backend.ts';
import { fileName, textHash } from './backend.ts';
import { bothChanged, changedFiles, pack, saved, unpack } from '../latex/inputs.ts';
import type { FileText } from '../latex/inputs.ts';

export const DELAYS = { autosave: 1000, recovery: 2000, look: 1000, reloadedNote: 6000 };

// withFile's refusal: the document couldn't be saved first.
export const NOT_SAVED = 'not-saved';

export type Problem =
  | { kind: 'save-failed'; message: string } // the last save failed
  | { kind: 'missing' } // the file was moved or deleted
  | { kind: 'unreadable'; message: string }; // another app changed it, and it can't be read now

export interface Status {
  name: string;
  path: string | null; // null: not saved anywhere yet (the sample)
  autosave: boolean;
  dirty: boolean; // the text differs from the file's
  problem: Problem | null;
  reloaded: string | null; // just reloaded after another app changed a file: which
}

type Reason = 'auto' | 'user' | 'close';
type Look = 'same' | 'missing' | 'unreadable' | 'reloaded' | 'kept';

export interface SessionOptions {
  path: string | null;
  name: string;
  diskText: string | null; // the file's text; null when there is no file
  stamp: string | null;
  autosave: boolean;
  disk: Disk;
  dialogs: Dialogs;
  onReload: (text: string) => void; // show this text instead, keeping the scroll position
  onLook?: () => Promise<void>; // after each look at the file: the app looks at a chapter's main document
}

export class Session {
  private path: string | null;
  private name: string;
  private diskText: string | null;
  private stamp: string | null;
  private autosave: boolean;
  private problem: Problem | null = null;
  private reloaded: string | null = null;
  private quiet = false; // a reload from Sync: its own notice says what came in
  private waiting: (() => void)[] = []; // shown()'s, until an editor attaches
  private current: (() => string) | null = null;
  private coming: string | null = null; // the text reloaded, until its editor attaches
  private status: Status;
  private listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private timers: Partial<Record<'autosave' | 'recovery' | 'note', ReturnType<typeof setTimeout>>> = {};
  private looker: ReturnType<typeof setInterval> | null = null;
  private looking = false;
  private recoveryKept = false;
  private closed = false;
  private closing: Promise<boolean> | null = null;
  private readonly o: SessionOptions;

  constructor(o: SessionOptions) {
    this.o = o;
    this.path = o.path;
    this.name = o.name;
    this.diskText = o.diskText;
    this.stamp = o.stamp;
    this.autosave = o.autosave;
    if (o.path !== null && o.diskText === null) this.problem = { kind: 'missing' };
    this.status = this.snapshot();
  }

  // ---- For React ------------------------------------------------------------

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getStatus = () => this.status;

  // The file's text as last read or saved; null when there is no file.
  savedText(): string | null {
    return this.diskText;
  }

  // Is `text` what the file holds now (as last read or saved)? The PDF goes
  // next to the file only when it was made from the file's text.
  onDisk(text: string): boolean {
    return saved(text, this.diskText);
  }

  // ---- From the window ------------------------------------------------------

  // The editor's text as it would be saved. Looking at the file every second
  // starts here, once there is an editor to compare it with.
  attach(current: () => string): () => void {
    this.current = current;
    this.coming = null;
    for (const shown of this.waiting.splice(0)) shown();
    if (!this.closed && this.path !== null && this.looker === null) this.looker = setInterval(() => void this.look(), DELAYS.look);
    this.schedule(); // a restored text is unsaved from the start
    return () => {
      if (this.current !== current) return;
      this.current = null;
      this.stopLooking();
    };
  }

  // Called on every change to the document.
  edited() {
    this.reloaded = null;
    this.schedule();
  }

  // The window lost focus: save now (or keep a recovery copy now).
  blurred() {
    if (this.closed || this.path === null || !this.status.dirty) return;
    if (this.autosave && !this.held()) void this.save('auto');
    else {
      this.clear('recovery');
      void this.run(() => this.keepRecovery());
    }
  }

  // ---- From the app ---------------------------------------------------------

  setAutosave(on: boolean) {
    if (this.autosave === on) return;
    this.autosave = on;
    this.schedule();
  }

  // ⌘S, or autosave. Resolves true when the text is on disk afterwards.
  save(reason: Reason = 'user'): Promise<boolean> {
    this.clear('autosave');
    return this.run(async () => {
      if (this.closed) return false;
      if (this.path === null) {
        if (reason === 'auto') return false;
        const path = await this.o.dialogs.pickToSave(this.name);
        return path ? this.write(path, this.text()) : false;
      }
      const seen = await this.lookAtFile();
      if (seen === 'reloaded' && saved(this.text(), this.diskText)) return true;
      if ((seen === 'missing' || seen === 'unreadable') && reason !== 'user') return false;
      const text = this.text();
      if (saved(text, this.diskText) && seen !== 'missing' && seen !== 'unreadable') {
        if (this.problem?.kind === 'save-failed') this.problem = null;
        await this.discardRecovery();
        this.update();
        return true;
      }
      return this.write(this.path, text);
    });
  }

  // The file was renamed from the home screen's Recent menu while this window
  // shows it (v0.4 step 4's follow-up): `rename` renames it on disk and gives
  // its new path. Nothing saves or looks at the file meanwhile, so nothing
  // goes to the old name or finds it gone. Throws why it couldn't.
  rename(rename: (path: string) => Promise<string>): Promise<void> {
    return this.run(async () => {
      if (this.closed || this.path === null) return;
      const to = await rename(this.path);
      this.path = to;
      this.name = fileName(to);
      this.update();
    });
  }

  // The file a line typed in the page brings in (`name`, as in its \input),
  // and those it brings in, as they are on disk: watched and saved from now
  // on as the others are.
  bring(name: string): Promise<FileText[]> {
    return this.run(async () => {
      if (this.closed || this.path === null || !this.o.disk.bring) return [];
      const { files, stamp } = await this.o.disk.bring(this.path, name);
      this.stamp = stamp;
      const { main, files: known } = unpack(this.diskText ?? '');
      this.diskText = pack({ main, files: [...known.filter((k) => !files.some((f) => f.path === k.path)), ...files] });
      this.update();
      return files;
    });
  }

  // Is there no file yet for a line that brings one in? So for a document
  // saved nowhere, which has no folder.
  missing(name: string): Promise<boolean> {
    return this.run(async () => this.path === null || !!(await this.o.disk.missing?.(this.path, name)));
  }

  // Makes that file, empty, and brings it in; a document saved nowhere asks
  // where to save it first. Rejects with why it couldn't.
  async make(name: string): Promise<FileText[]> {
    if (this.path === null && !(await this.save('user'))) return [];
    await this.run(() => this.o.disk.make(this.path!, name));
    return this.bring(name);
  }

  // Sync (v0.5 step 6): saves first (asking where for a document saved
  // nowhere), then runs `job` with nothing else reading or writing the file.
  // A file the job changed (a merge) is then shown as a reload is, without
  // the "Reloaded" note. Rejects with NOT_SAVED when the save didn't happen.
  async withFile<T>(job: (path: string) => Promise<T>): Promise<T> {
    if (!(await this.save('user')) || this.path === null) throw NOT_SAVED;
    return this.run(async () => {
      const answer = await job(this.path!);
      if (this.closed) return answer;
      this.quiet = true;
      try {
        await this.lookAtFile();
      } finally {
        this.quiet = false;
      }
      return answer;
    });
  }

  // A new editor is on its way with `text`: that is the document until it attaches.
  remade(text: string) {
    this.current = null;
    this.coming = text;
  }

  // Looks at the file now (every second, and when the window gets focus).
  look(): Promise<void> {
    if (this.closed || this.path === null || this.looking) return Promise.resolve();
    this.looking = true;
    return this.run(async () => {
      if (this.closed) return;
      const seen = await this.lookAtFile();
      if (seen === 'kept') this.schedule();
      if (!this.closed) await this.o.onLook?.();
    }).finally(() => {
      this.looking = false;
    });
  }

  // Before the window closes, the app quits or another file is shown.
  // Resolves false when the person chose Cancel, or Save and the save didn't
  // happen. Asked again while the question is up (closing the window, then
  // quitting from the Dock), it gives the same answer and asks once.
  close(): Promise<boolean> {
    this.closing ??= this.ask().finally(() => {
      this.closing = null;
    });
    return this.closing;
  }

  private async ask(): Promise<boolean> {
    if (this.closed) return true;
    this.clear('autosave');
    this.clear('recovery');
    if (this.path !== null && this.autosave) await this.save('close');
    this.update();
    if (this.status.dirty) {
      const choice = await this.run(() => this.o.dialogs.saveBeforeClosing(this.name));
      if (choice === 'cancel') return false;
      if (choice === 'save' && !(await this.save('user'))) return false;
    }
    await this.run(() => this.discardRecovery(true));
    this.dispose();
    return true;
  }

  // Resolves once an editor shows the document: after a reload, the new
  // window's (Sync's note and marks are for it, not the one going away).
  shown(): Promise<void> {
    if (this.current || this.closed) return Promise.resolve();
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  // Stops everything without asking (after close(), or for a file never shown).
  dispose() {
    this.closed = true;
    for (const shown of this.waiting.splice(0)) shown();
    this.stopLooking();
    this.clear('autosave');
    this.clear('recovery');
    this.clear('note');
  }

  // ---- Inside ---------------------------------------------------------------

  // Saves a moment from now, or keeps a recovery copy, when there are
  // unsaved changes.
  private schedule() {
    if (this.closed) return;
    this.clear('autosave');
    this.clear('recovery');
    this.update();
    if (this.path === null || !this.status.dirty) return;
    if (this.autosave && !this.held()) this.timers.autosave = setTimeout(() => void this.save('auto'), DELAYS.autosave);
    else this.timers.recovery = setTimeout(() => void this.run(() => this.keepRecovery()), DELAYS.recovery);
  }

  // The document as it would be saved now.
  text(): string {
    return this.current ? this.current() : (this.coming ?? this.diskText ?? '');
  }

  // Moved, deleted or unreadable: wait for ⌘S rather than write the file again.
  private held(): boolean {
    return this.problem?.kind === 'missing' || this.problem?.kind === 'unreadable';
  }

  private run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job);
    this.queue = next.catch(() => {});
    return next;
  }

  private clear(timer: keyof Session['timers']) {
    clearTimeout(this.timers[timer]);
    delete this.timers[timer];
  }

  private stopLooking() {
    if (this.looker !== null) clearInterval(this.looker);
    this.looker = null;
  }

  private snapshot(): Status {
    return {
      name: this.name,
      path: this.path,
      autosave: this.autosave,
      dirty: !saved(this.text(), this.diskText),
      problem: this.problem,
      reloaded: this.reloaded,
    };
  }

  // A new status for React when anything in it changed.
  private update() {
    const next = this.snapshot();
    const now = this.status;
    if ((Object.keys(next) as (keyof Status)[]).every((k) => next[k] === now[k])) return;
    this.status = next;
    for (const l of this.listeners) l();
  }

  private async write(path: string, text: string): Promise<boolean> {
    try {
      this.stamp = await this.o.disk.write(path, text);
      if (path !== this.path) {
        this.path = path;
        this.name = fileName(path);
        if (this.current && this.looker === null) this.looker = setInterval(() => void this.look(), DELAYS.look);
      }
      this.diskText = text;
      this.problem = null;
      await this.discardRecovery();
      return true;
    } catch (e) {
      this.problem = { kind: 'save-failed', message: String(e) };
      await this.keepRecovery();
      return false;
    } finally {
      this.update();
    }
  }

  // Compares the file with what was last read or saved, and takes in a change
  // made by another app.
  private async lookAtFile(): Promise<Look> {
    const path = this.path!;
    let stamp: string | null;
    try {
      stamp = await this.o.disk.stamp(path);
    } catch {
      return 'same'; // can't tell now; the next look tries again
    }
    if (stamp === null) {
      this.problem = { kind: 'missing' };
      this.update();
      return 'missing';
    }
    if (stamp === this.stamp && this.problem?.kind !== 'missing') return this.problem?.kind === 'unreadable' ? 'unreadable' : 'same';

    let text: string;
    try {
      const opened = await this.o.disk.read(path);
      text = opened.text;
      this.stamp = opened.stamp;
    } catch (e) {
      this.stamp = stamp;
      this.problem = { kind: 'unreadable', message: String(e) };
      this.update();
      return 'unreadable';
    }
    if (this.held()) this.problem = null;
    if (text === this.diskText) {
      this.update();
      return 'same';
    }

    // Another app changed the file.
    const mine = this.text();
    const unsaved = !saved(mine, this.diskText) && mine !== text;
    // Named when it is one the document brings in.
    const which = changedFiles(this.diskText ?? '', text)[0] ?? this.name;
    // Edits here to its other files stay, unsaved as they were.
    const both = unsaved ? bothChanged(this.diskText ?? '', mine, text) : text;
    const choice = both === null ? await this.o.dialogs.changedElsewhere(which) : 'reload';
    this.diskText = text;
    if (choice === 'keep') {
      this.update();
      return 'kept';
    }
    if (mine === both) {
      this.update();
      return unsaved ? 'kept' : 'same';
    }
    await this.reload(both ?? text, which);
    return 'reloaded';
  }

  private async reload(text: string, which: string) {
    this.clear('autosave');
    this.clear('recovery');
    this.remade(text);
    this.clear('note');
    if (!this.quiet) {
      this.reloaded = which;
      this.timers.note = setTimeout(() => {
        this.reloaded = null;
        this.update();
      }, DELAYS.reloadedNote);
    }
    await this.discardRecovery();
    this.update();
    this.o.onReload(text);
  }

  private async keepRecovery() {
    if (this.path === null || this.closed) return;
    const text = this.text();
    if (saved(text, this.diskText)) return;
    try {
      await this.o.disk.keepRecovery({ path: this.path, base: textHash(this.diskText ?? ''), text });
      this.recoveryKept = true;
    } catch {
      // The status bar already says what isn't saved.
    }
  }

  private async discardRecovery(always = false) {
    if (this.path === null || !(this.recoveryKept || always)) return;
    try {
      await this.o.disk.discardRecovery(this.path);
      this.recoveryKept = false;
    } catch {
      // Offered back next time; nothing is lost.
    }
  }
}
