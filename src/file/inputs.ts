// The disk, with a document and the files it brings in read and saved as one
// text (src/latex/inputs.ts): the session and the window see one file. Only
// files whose text changed are written. A document that brings in none is
// read, saved and looked at exactly as before.

import type { Disk } from './backend.ts';
import { fileName } from './backend.ts';
import { inputsOf, pack, packagesOf, unpack } from '../latex/inputs.ts';

const MAX_FILES = 300; // a book's worth; more are left as their \input lines

interface Seen {
  stamp: string; // what the session was told, for the files as they are in `files`
  // Each file by its path from the document's folder, '' for the document's
  // own. text null: not there, or changed since, so a save writes it.
  files: Map<string, { text: string | null; stamp: string | null }>;
}

export function withInputs(disk: Disk): Disk {
  const seen = new Map<string, Seen>();
  const full = (doc: string, rel: string) => (rel ? doc.slice(0, doc.length - fileName(doc).length) + rel : doc);
  // One stamp for them all; a document alone keeps its own.
  const joined = (stamps: (string | null)[]) => stamps.map((s) => s ?? '-').join(' ');

  return {
    ...disk,
    async read(path) {
      const main = await disk.read(path);
      const files: Seen['files'] = new Map([['', main]]);
      let next = [main.text];
      while (next.length && files.size < MAX_FILES) {
        const found = await Promise.all(
          [...new Set(next.flatMap((t) => [...inputsOf(t), ...packagesOf(t)]))]
            .filter((rel) => !files.has(rel) && rel !== fileName(path))
            .slice(0, MAX_FILES - files.size)
            .map(async (rel) => [rel, await disk.read(full(path, rel)).catch(() => null)] as const),
        );
        // A .tex that isn't there is looked for again, since it may come; a
        // package that isn't is TeX's own.
        for (const [rel, got] of found) if (got || rel.endsWith('.tex')) files.set(rel, got ?? { text: null, stamp: await disk.stamp(full(path, rel)).catch(() => null) });
        next = found.flatMap(([, got]) => (got ? [got.text] : []));
      }
      const stamp = joined([...files.values()].map((f) => f.stamp));
      seen.set(path, { stamp, files });
      return { text: pack({ main: main.text, files: [...files].flatMap(([rel, f]) => (rel && f.text !== null ? [{ path: rel, text: f.text }] : [])) }), stamp };
    },

    async stamp(path) {
      const was = seen.get(path);
      if (!was) return disk.stamp(path);
      const now = await Promise.all([...was.files.keys()].map((rel) => disk.stamp(full(path, rel))));
      let same = true;
      [...was.files.values()].forEach((f, i) => {
        if (f.stamp === now[i]) return;
        same = false;
        f.text = null;
      });
      if (now[0] === null) return null;
      return same ? was.stamp : joined(now);
    },

    async write(path, text) {
      const { main, files } = unpack(text);
      const was = seen.get(path) ?? { stamp: '', files: new Map() as Seen['files'] };
      seen.set(path, was);
      // Kept as each is written: when one can't be, the others don't look
      // changed by another app, and only the rest are written next time.
      for (const f of [...files, { path: '', text: main }]) {
        if (files.length && was.files.get(f.path)?.text === f.text) continue;
        was.files.set(f.path, { text: f.text, stamp: await disk.write(full(path, f.path), f.text) });
      }
      return (was.stamp = joined([...was.files.values()].map((f) => f.stamp)));
    },
  };
}
