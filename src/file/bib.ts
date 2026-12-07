// The .bib beside a document (docs/SPEC.md, "Citations"): read when the
// document opens and when the window comes forward, and written at once on
// every change in the References panel, whatever Autosave says (his pick of
// 2026-12-07), so the next compile's BibTeX reads it.
//
// The app reads and writes it with the back end's own file commands
// (read_tex, write_tex: any UTF-8 file, written in one step). The checks in
// scripts/, in a plain browser, use the Vite server's copy on the real disk
// (scripts/dev-compile.ts), as BibTeX reads the file there.

import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import type { Opened } from './backend.ts';

export interface BibFiles {
  read(path: string): Promise<string | null>; // null: no file there
  write(path: string, text: string): Promise<void>;
}

export const tauriBib: BibFiles = {
  async read(path) {
    if ((await invoke<string | null>('file_stamp', { path })) === null) return null;
    return (await invoke<Opened>('read_tex', { path })).text;
  },
  write: async (path, text) => void (await invoke<string>('write_tex', { path, contents: text })),
};

export const devBib: BibFiles = {
  async read(path) {
    const res = await fetch(`/__qutex/bib?path=${encodeURIComponent(path)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(await res.text());
    return res.text();
  },
  async write(path, text) {
    const res = await fetch('/__qutex/bib', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path, text }) });
    if (!res.ok) throw new Error(await res.text());
  },
};

// The Open dialog for Import .bib….
export async function pickBibFile(): Promise<string | null> {
  const path = await open({ multiple: false, directory: false, filters: [{ name: 'BibTeX', extensions: ['bib'] }] });
  return typeof path === 'string' ? path : null;
}
