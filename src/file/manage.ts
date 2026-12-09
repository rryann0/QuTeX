// The home screen's Recent menu (v0.4 step 4's follow-up, his picks of
// 2026-12-08): what it does with a document's file, through the back end in
// the app (src-tauri/src/manage.rs), and on the disk held in memory in a
// plain browser (fake.ts), where what it would ask of Finder and of other
// windows is logged.

import { invoke } from '@tauri-apps/api/core';
import type { Fake } from './fake.ts';
import { fileName } from './backend.ts';

// Done, with the file's path now; or asked of the window that shows the
// file, which does it once it has the file in hand.
export type Done = { kind: 'done'; path: string } | { kind: 'elsewhere' };

export interface FileActions {
  reveal(path: string): Promise<void>; // Show in Finder
  pdfBeside(path: string): Promise<string | null>; // the PDF Compile put beside it: its name
  rename(path: string, name: string): Promise<Done>; // throws why the name can't be used
  duplicate(path: string): Promise<string>; // the copy's path
  trash(path: string, withPdf: boolean): Promise<Done>;
  forget(path: string): Promise<void>; // Remove from Recent
}

export const tauriFiles: FileActions = {
  reveal: (path) => invoke('reveal_file', { path }),
  pdfBeside: (path) => invoke<string | null>('pdf_beside', { path }),
  rename: (path, name) => invoke<Done>('rename_file', { path, name }),
  duplicate: (path) => invoke<string>('duplicate_file', { path }),
  trash: (path, withPdf) => invoke<Done>('trash_file', { path, withPdf }),
  forget: (path) => invoke('forget_recent', { path }),
};

const pdfOf = (path: string) => path.replace(/\.tex$/i, '.pdf');
const texName = (name: string) => (name.toLowerCase().endsWith('.tex') ? name : `${name}.tex`);

// The same rules on the fake disk. `fake.actions` gets "reveal <path>" and
// "trash <path>"; a file in `fake.elsewhere` is asked of its window
// ("rename-asked <path>", "trash-asked <path>" in `fake.windows`).
export function fakeFiles(fake: Fake): FileActions {
  const elsewhere = (what: string, path: string): Done | null => {
    if (!fake.elsewhere.has(path)) return null;
    fake.windows.push(`${what}-asked ${path}`);
    return { kind: 'elsewhere' };
  };
  const move = (from: string, to: string) => {
    const f = fake.files.get(from);
    if (!f) return;
    fake.files.delete(from);
    fake.files.set(to, f);
    fake.changed.set(to, fake.changed.get(from) ?? Date.now());
  };
  return {
    async reveal(path) {
      fake.actions.push(`reveal ${path}`);
    },
    async pdfBeside(path) {
      return fake.files.has(pdfOf(path)) ? fileName(pdfOf(path)) : null;
    },
    async rename(path, name) {
      const n = name.trim();
      if (!n) throw 'A name can’t be empty.';
      if (/[/:]/.test(n)) throw `A name can’t have a ${n.match(/[/:]/)![0]} in it.`;
      if (n.startsWith('.')) throw 'A name can’t start with a dot: Finder would hide the file.';
      const to = path.slice(0, path.lastIndexOf('/') + 1) + texName(n);
      if (to !== path && fake.files.has(to)) throw `There’s already a file called ${texName(n)} in that folder. Pick another name.`;
      const asked = elsewhere('rename', path);
      if (asked) return asked;
      move(path, to);
      if (!fake.files.has(pdfOf(to))) move(pdfOf(path), pdfOf(to));
      const at = fake.recent.indexOf(path);
      if (at >= 0) fake.recent[at] = to;
      return { kind: 'done', path: to };
    },
    async duplicate(path) {
      const stem = path.replace(/\.tex$/i, '');
      let to = `${stem} copy.tex`;
      for (let n = 2; fake.files.has(to); n++) to = `${stem} copy ${n}.tex`;
      fake.put(to, fake.files.get(path)?.text ?? '');
      fake.recent.unshift(to);
      return to;
    },
    async trash(path, withPdf) {
      const asked = elsewhere('trash', path);
      if (asked) return asked;
      fake.files.delete(path);
      fake.actions.push(`trash ${path}`);
      if (withPdf && fake.files.delete(pdfOf(path))) fake.actions.push(`trash ${pdfOf(path)}`);
      const at = fake.recent.indexOf(path);
      if (at >= 0) fake.recent.splice(at, 1);
      return { kind: 'done', path };
    },
    async forget(path) {
      const at = fake.recent.indexOf(path);
      if (at >= 0) fake.recent.splice(at, 1);
    },
  };
}
