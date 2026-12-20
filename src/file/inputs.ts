// The disk, with a document and the files it brings in read and saved as one
// text (src/latex/inputs.ts): the session and the window see one file. Only
// files whose text changed are written. A document that brings in none is
// read, saved and looked at exactly as before.

import type { Disk, MainFile } from './backend.ts';
import { fileName } from './backend.ts';
import { folderFor, inputPath, inputsOf, isSubfile, pack, packagesOf, preambleIn, rootNamed, unpack, wholePreamble } from '../latex/inputs.ts';
import type { FileText } from '../latex/inputs.ts';

const MAX_FILES = 300; // a book's worth; more are left as their \input lines

interface Seen {
  stamp: string; // what the session was told, for the files as they are in `files`
  // Each file by its path from the document's folder, '' for the document's
  // own. text null: not there, or changed since, so a save writes it.
  files: Map<string, { text: string | null; stamp: string | null }>;
  // The file whose folder their paths start from, as TeX's do: the document's
  // own, or for a chapter opened by itself its main one.
  base: string;
}

export function withInputs(disk: Disk): Disk {
  const seen = new Map<string, Seen>();
  const beside = (doc: string, rel: string) => doc.slice(0, doc.length - fileName(doc).length) + rel;
  const full = (doc: string, rel: string) => (rel ? beside(seen.get(doc)?.base ?? doc, rel) : doc);
  // One stamp for them all; a document alone keeps its own.
  const joined = (stamps: (string | null)[]) => stamps.map((s) => s ?? '-').join(' ');

  // Reads into `files` those `text` brings in, and those they bring in.
  const gather = async (path: string, files: Seen['files'], text: string, base = path) => {
    // Each text with the folder its names are looked for in first.
    let next = [{ text, folder: '' }];
    while (next.length && files.size < MAX_FILES) {
      const found = await Promise.all(
        [...new Map(next.flatMap((t) => [...inputsOf(t.text, t.folder), ...packagesOf(t.text)].map((rel) => [rel, t.folder] as const)))]
          .filter(([rel]) => !files.has(rel) && beside(base, rel) !== path)
          .slice(0, MAX_FILES - files.size)
          .map(async ([rel, folder]) => [rel, await disk.read(beside(base, rel)).catch(() => null), folder] as const),
      );
      // A .tex that isn't there is looked for again, since it may come; a
      // package that isn't is TeX's own.
      for (const [rel, got] of found) if (got || rel.endsWith('.tex')) files.set(rel, got ?? { text: null, stamp: await disk.stamp(beside(base, rel)).catch(() => null) });
      next = found.flatMap(([rel, got, folder]) => (got ? [{ text: got.text, folder: folderFor(rel, got.text, folder) }] : []));
    }
  };

  const mainOf = async (path: string, text: string): Promise<MainFile | null> => {
    const subfile = isSubfile(text);
    if (!subfile && preambleIn(text) !== null) return null; // a document of its own
    const root = rootNamed(path, text);
    const near = await disk.near(path).catch(() => []);
    for (const main of near.sort((a, b) => Number(b.path === root) - Number(a.path === root))) {
      if (main.path !== root) {
        if (subfile) continue;
        const files: Seen['files'] = new Map();
        await gather(main.path, files, main.text);
        const folder = beside(main.path, '');
        if (!path.startsWith(folder) || files.get(path.slice(folder.length))?.text == null) continue;
      }
      const now = await disk.read(main.path).catch(() => null);
      const preamble = now && preambleIn(now.text);
      if (!now || preamble === null) continue;
      const files: Seen['files'] = new Map();
      await gather(main.path, files, preamble);
      const own = [...files].flatMap(([rel, f]) => (f.text !== null ? [{ path: rel, text: f.text }] : []));
      const from = new Map([[main.path, now.stamp], ...[...files].map(([rel, f]) => [beside(main.path, rel), f.stamp] as const)]);
      return { path: main.path, preamble, whole: wholePreamble(preamble, own)!, subfile, from };
    }
    return null;
  };

  return {
    ...disk,
    mainOf,
    async read(path) {
      const main = await disk.read(path);
      const files: Seen['files'] = new Map([['', main]]);
      const part = await mainOf(path, main.text);
      const base = part && !part.subfile ? part.path : path;
      await gather(path, files, main.text, base);
      const stamp = joined([...files.values()].map((f) => f.stamp));
      seen.set(path, { stamp, files, base });
      return { text: pack({ main: main.text, files: [...files].flatMap(([rel, f]) => (rel && f.text !== null ? [{ path: rel, text: f.text }] : [])) }), stamp };
    },

    async bring(path, name) {
      const was = seen.get(path);
      const rel = inputPath(name);
      if (!was || rel === null) return { files: [], stamp: was?.stamp ?? null };
      if (was.files.get(rel)?.text === null) was.files.delete(rel); // not there before: read again
      await gather(path, was.files, `\\input{${rel}}`, was.base);
      const files = new Map<string, FileText>();
      const take = (p: string, folder = '') => {
        const text = was.files.get(p)?.text ?? null;
        if (text === null || files.has(p)) return;
        files.set(p, { path: p, text });
        const own = folderFor(p, text, folder);
        inputsOf(text, own).forEach((f) => take(f, own));
      };
      take(rel);
      return { files: [...files.values()], stamp: (was.stamp = joined([...was.files.values()].map((f) => f.stamp))) };
    },

    async missing(path, name) {
      const rel = inputPath(name);
      return rel !== null && (await disk.stamp(full(path, rel))) === null;
    },

    async make(path, name) {
      const rel = name === undefined ? '' : inputPath(name);
      if (rel === null) throw `${name} isn’t a .tex file in the document’s folder.`;
      await disk.make(full(path, rel));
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
      const was = seen.get(path) ?? { stamp: '', files: new Map() as Seen['files'], base: path };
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
