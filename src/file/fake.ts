// A disk and dialogs held in memory, for the tests and for the page in a
// plain browser, where the checks in scripts/ drive it: files are texts in a
// map, and each dialog takes the next answer queued, or a default. Every
// question asked is logged.

import type { Dialogs, Disk, Recovery } from './backend.ts';
import { fileName, wording } from './backend.ts';
import { NO_TEX } from '../compile/status.ts';

export interface Fake {
  disk: Disk;
  dialogs: Dialogs;
  files: Map<string, { text: string; stamp: string }>;
  kept: Map<string, Recovery>; // recovery copies
  answers: string[]; // answers for the next dialogs, in order
  asked: string[]; // each dialog's title, in order
  failing: Set<string>; // paths that can't be saved (as if write-protected)
  unreadable: Set<string>; // paths that can't be read (as if not UTF-8)
  put(path: string, text: string): void; // another app saves the file
  remove(path: string): void; // another app moves or deletes it
  placed: { pdf: string; tex: string }[]; // PDFs put next to a document (src/compile/)
  recent: string[]; // Recent, newest first
  changed: Map<string, number>; // when each file last changed
  copied: string[]; // text put on the pasteboard (Copy as quantikz)
  windows: string[]; // what the page asked of other windows: "home", "open <path>", "front <key>" (src/file/windows.ts)
  elsewhere: Set<string>; // files (and sample:<name>) the check says other windows show
  actions: string[]; // what the Recent menu asked of Finder and the Trash: "reveal <path>", "trash <path>" (manage.ts)
  menu: { items: string[]; pick: (label: string) => void } | null; // the Recent menu macOS would show now (RecentMenu.tsx)
}

export function makeFake(): Fake {
  let n = 0;
  const files = new Map<string, { text: string; stamp: string }>();
  const kept = new Map<string, Recovery>();
  const answers: string[] = [];
  const asked: string[] = [];
  const failing = new Set<string>();
  const unreadable = new Set<string>();
  const answer = <T extends string>(fallback: T) => (answers.shift() as T | undefined) ?? fallback;
  const recent: string[] = [];
  const changed = new Map<string, number>();

  const disk: Disk = {
    async read(path) {
      const f = files.get(path);
      if (!f) throw `Couldn’t open ${fileName(path)}: No such file or directory (os error 2).`;
      if (unreadable.has(path)) throw `${fileName(path)} isn’t saved as UTF-8 text, so it can’t be opened here.`;
      return { ...f };
    },
    async write(path, text) {
      if (failing.has(path)) throw `Couldn’t save ${fileName(path)}: Permission denied (os error 13).`;
      const stamp = `s${++n}`;
      files.set(path, { text, stamp });
      changed.set(path, Date.now());
      return stamp;
    },
    async stamp(path) {
      return files.get(path)?.stamp ?? null;
    },
    async make(path) {
      if (files.has(path)) throw `${fileName(path)} is there already.`;
      await disk.write(path, '\n');
    },
    async near(path) {
      const folders = [1, 2, 3].map((up) => path.split('/').slice(0, -up).join('/'));
      const at = (p: string) => folders.indexOf(p.slice(0, p.lastIndexOf('/')));
      return [...files]
        .filter(([p, f]) => p !== path && p.endsWith('.tex') && at(p) >= 0 && f.text.includes('\\begin{document}'))
        .map(([p, f]) => ({ path: p, text: f.text }))
        .sort((a, b) => at(a.path) - at(b.path) || (a.path < b.path ? -1 : 1));
    },
    async keepRecovery(copy) {
      kept.set(copy.path, { ...copy, saved: Date.now() + n++ });
    },
    async discardRecovery(path) {
      kept.delete(path);
    },
    async recoveries() {
      return [...kept.values()].sort((a, b) => b.saved - a.saved);
    },
    async recent() {
      return recent
        .filter((p) => files.has(p))
        .map((path) => ({ path, folder: path.slice(0, path.lastIndexOf('/')) || '/', modified: changed.get(path) ?? null }));
    },
    async remember(path) {
      const at = recent.indexOf(path);
      if (at >= 0) recent.splice(at, 1);
      recent.unshift(path);
    },
  };

  const dialogs: Dialogs = {
    async saveBeforeClosing(name) {
      asked.push(wording.saveBeforeClosing(name).title);
      return answer('dont-save');
    },
    async changedElsewhere(name) {
      asked.push(wording.changedElsewhere(name).title);
      return answer('keep');
    },
    async restore(name, saved, changedSince) {
      asked.push(wording.restore(name, saved, changedSince).title);
      return answer('discard');
    },
    async pickToOpen() {
      asked.push('Open');
      return answers.shift() ?? null;
    },
    async pickImage() {
      asked.push('Pick an image');
      return answers.shift() || null;
    },
    async pickPython() {
      asked.push('Choose Python');
      return answers.shift() || null;
    },
    async pickBib() {
      asked.push('Import a .bib');
      return answers.shift() || null;
    },
    async pickToSave(name) {
      asked.push(`Save ${name}`);
      return answers.shift() ?? null;
    },
    async problem(title) {
      asked.push(title);
    },
    async noTex() {
      asked.push(NO_TEX.title);
      return answer<'open' | 'later'>('later') === 'open';
    },
    async confirmTrash(name, pdf) {
      asked.push(wording.trash(name, pdf).title);
      return answer<'both' | 'tex' | 'cancel'>('cancel');
    },
    async firstSync(name, address) {
      asked.push(wording.firstSync(name, address).title);
      return answer<'sync' | 'cancel'>('sync') === 'sync';
    },
  };

  return {
    disk,
    dialogs,
    files,
    kept,
    answers,
    asked,
    failing,
    unreadable,
    put: (path, text) => {
      files.set(path, { text, stamp: `s${++n}` });
      changed.set(path, Date.now());
    },
    remove: (path) => void files.delete(path),
    placed: [],
    recent,
    changed,
    copied: [],
    windows: [],
    elsewhere: new Set(),
    actions: [],
    menu: null,
  };
}
