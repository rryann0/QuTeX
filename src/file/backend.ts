// What saving needs from the disk and from the person at the keyboard. The
// saving rules (session.ts) take them as arguments: the app passes the Tauri
// versions below, and the tests and the checks in scripts/ pass the ones held
// in memory (fake.ts).

import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { message, open, save } from '@tauri-apps/plugin-dialog';
import { NO_TEX } from '../compile/status.ts';
import type { FileText } from '../latex/inputs.ts';
import { pickImageFile } from './images.ts';
import { pickPythonFile } from './python.ts';
import { pickBibFile } from './bib.ts';

const startFolder = () => invoke<string | null>('start_folder').catch(() => null);

export interface Opened {
  text: string;
  stamp: string; // when the file last changed, its size and its file number
}

export interface Recovery {
  path: string;
  saved: number; // when the copy was made, in milliseconds since 1970
  base: string; // textHash() of the file's text the changes were made on
  text: string;
}

// A document in the home screen's Recent.
export interface RecentFile {
  path: string;
  folder: string; // with ~ for the home folder
  modified: number | null; // when the file last changed, in milliseconds since 1970
}

// The document a chapter opened by itself is part of: its preamble as it is
// written, and with its own files' text in it (`whole`).
export interface MainFile {
  path: string;
  preamble: string;
  whole: string;
  // The chapter is a document too, by the subfiles package: TeX reads it as
  // it is, from its own folder, and takes this preamble for it.
  subfile: boolean;
  // The files that preamble is in, as they were read, by full path.
  from: Map<string, string | null>;
}

export interface Disk {
  read(path: string): Promise<Opened>;
  write(path: string, text: string): Promise<string>; // the saved file's stamp
  stamp(path: string): Promise<string | null>; // null: there is no file
  // The file a line typed in the document at `path` brings in, with those it
  // brings in itself, and the stamp of them all (src/file/inputs.ts).
  bring?(path: string, name: string): Promise<{ files: FileText[]; stamp: string | null }>;
  // Is there no file yet where a line in the document at `path` looks for one?
  missing?(path: string, name: string): Promise<boolean>;
  // Makes that file, empty (with `name`), or the new file at `path`; throws
  // when there is one.
  make(path: string, name?: string): Promise<void>;
  // The whole documents in a file's folder and the two above it.
  near(path: string): Promise<{ path: string; text: string }[]>;
  // The document that brings in the file at `path`, a chapter holding `text`
  // (src/file/inputs.ts).
  mainOf?(path: string, text: string): Promise<MainFile | null>;
  keepRecovery(copy: Omit<Recovery, 'saved'>): Promise<void>;
  discardRecovery(path: string): Promise<void>;
  recoveries(): Promise<Recovery[]>; // newest first
  recent(): Promise<RecentFile[]>; // newest first, files that are still there
  remember(path: string): Promise<void>; // puts a document first in Recent
}

export interface Dialogs {
  saveBeforeClosing(name: string): Promise<'save' | 'dont-save' | 'cancel'>;
  changedElsewhere(name: string): Promise<'keep' | 'reload'>;
  restore(name: string, saved: number, changedSince: boolean): Promise<'restore' | 'discard'>;
  pickToOpen(): Promise<string | null>;
  pickImage(): Promise<string | null>; // Image… and Replace…
  pickPython(): Promise<string | null>; // Choose Python…
  pickBib(): Promise<string | null>; // Import .bib…
  pickToSave(name: string): Promise<string | null>;
  problem(title: string, text: string): Promise<void>;
  noTex(): Promise<boolean>; // true: open MacTeX's page
  // Move to Trash… in a Recent row's menu; `pdf`, the PDF beside the file:
  // both go, the .tex alone, or nothing.
  confirmTrash(name: string, pdf: string | null): Promise<'both' | 'tex' | 'cancel'>;
  // The first Sync of a document in a Git folder QuTeX hasn't synced
  // (v0.5 step 6): true to go on.
  firstSync(name: string, address: string): Promise<boolean>;
}

export const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

// A short hash of a text, to tell later whether a file still holds it
// (cyrb53, public domain).
export function textHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

// 2026-12-05 23:14, in the Mac's time zone.
export function dateTime(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// The questions the dialogs ask, here so the Tauri dialogs and the ones in
// memory say the same.
export const wording = {
  saveBeforeClosing: (name: string) => ({
    title: `Do you want to save the changes to ${name}?`,
    text: 'Your changes will be lost if you don’t save them.',
  }),
  changedElsewhere: (name: string) => ({
    title: `${name} was changed in another app`,
    text: 'You also have changes here that aren’t saved. Keep the version in QuTeX, or open the changed file? The version you don’t keep is lost.',
    keep: 'Keep QuTeX’s Version',
    reload: 'Open the Changed File',
  }),
  restore: (name: string, saved: number, changedSince: boolean) => ({
    title: `QuTeX has unsaved changes to ${name}`,
    text:
      `They’re from ${dateTime(saved)}, when QuTeX closed without saving them.` +
      (changedSince ? ' The file has changed since then; restoring replaces that.' : ''),
    restore: 'Restore Changes',
    discard: 'Throw Away',
  }),
  firstSync: (name: string, address: string) => ({
    title: `Sync ${name} with ${address}?`,
    text: `${name} is in a Git project that syncs with ${address}. Sync puts your changes in that project’s history and sends them there. QuTeX asks this once.`,
    sync: 'Sync',
  }),
  trash: (name: string, pdf: string | null) => ({
    title: `Move ${name} to the Trash?`,
    text: pdf
      ? `${pdf}, the PDF made from it, is beside it. You can take them back out of the Trash in Finder.`
      : 'You can take it back out of the Trash in Finder.',
    both: 'Move Both',
    tex: `Move ${name} Only`,
    one: 'Move to Trash',
  }),
};

const TEX = [{ name: 'LaTeX', extensions: ['tex'] }];

export const tauriDisk: Disk = {
  read: (path) => invoke<Opened>('read_tex', { path }),
  write: (path, text) => invoke<string>('write_tex', { path, contents: text }),
  stamp: (path) => invoke<string | null>('file_stamp', { path }),
  make: (path) => invoke('make_tex', { path }),
  near: (path) => invoke<{ path: string; text: string }[]>('documents_near', { path }),
  keepRecovery: (copy) => invoke('keep_recovery', { ...copy }),
  discardRecovery: (path) => invoke('discard_recovery', { path }),
  recoveries: () => invoke<Recovery[]>('recoveries'),
  recent: () => invoke<RecentFile[]>('recent_files'),
  remember: (path) => invoke('remember_recent', { path }),
};

export const tauriDialogs: Dialogs = {
  async saveBeforeClosing(name) {
    // Quitting asks each window in turn (v0.4 step 4): the one asking comes
    // forward, so its question shows over it.
    const win = getCurrentWindow();
    await win.unminimize().catch(() => {});
    await win.setFocus().catch(() => {});
    const w = wording.saveBeforeClosing(name);
    // macOS puts the first button on the right: Save, then Cancel, then
    // Don't Save on the left, as in every Mac app.
    const answer = await message(w.text, { title: w.title, kind: 'warning', buttons: { yes: 'Save', no: 'Cancel', cancel: 'Don’t Save' } });
    return answer === 'Save' ? 'save' : answer === 'Don’t Save' ? 'dont-save' : 'cancel';
  },
  async changedElsewhere(name) {
    const w = wording.changedElsewhere(name);
    const answer = await message(w.text, { title: w.title, kind: 'warning', buttons: { ok: w.keep, cancel: w.reload } });
    return answer === w.reload ? 'reload' : 'keep';
  },
  async restore(name, saved, changedSince) {
    const w = wording.restore(name, saved, changedSince);
    const answer = await message(w.text, { title: w.title, kind: 'info', buttons: { ok: w.restore, cancel: w.discard } });
    return answer === w.discard ? 'discard' : 'restore';
  },
  // Open… and Save start where the last document is (start_folder in
  // lib.rs), not in the folder the app's last dialog was in.
  async pickToOpen() {
    const folder = await startFolder();
    const path = await open({ multiple: false, directory: false, filters: TEX, ...(folder && { defaultPath: folder }) });
    return typeof path === 'string' ? path : null;
  },
  pickToSave: async (name) => {
    const folder = await startFolder();
    return save({ defaultPath: folder ? `${folder}/${name}` : name, filters: TEX });
  },
  pickImage: pickImageFile,
  pickPython: () => pickPythonFile(null),
  pickBib: pickBibFile,
  async problem(title, text) {
    await message(text, { title, kind: 'error' });
  },
  async noTex() {
    const answer = await message(NO_TEX.text, { title: NO_TEX.title, kind: 'info', buttons: { ok: NO_TEX.open, cancel: NO_TEX.later } });
    return answer === NO_TEX.open;
  },
  async confirmTrash(name, pdf) {
    const w = wording.trash(name, pdf);
    if (pdf === null) {
      const answer = await message(w.text, { title: w.title, kind: 'warning', buttons: { ok: w.one, cancel: 'Cancel' } });
      return answer === w.one ? 'tex' : 'cancel';
    }
    // As the save question: the first button on the right, Cancel beside
    // it, the third on the left.
    const answer = await message(w.text, { title: w.title, kind: 'warning', buttons: { yes: w.both, no: 'Cancel', cancel: w.tex } });
    return answer === w.both ? 'both' : answer === w.tex ? 'tex' : 'cancel';
  },
  async firstSync(name, address) {
    const w = wording.firstSync(name, address);
    const answer = await message(w.text, { title: w.title, kind: 'info', buttons: { ok: w.sync, cancel: 'Cancel' } });
    return answer === w.sync;
  },
};
