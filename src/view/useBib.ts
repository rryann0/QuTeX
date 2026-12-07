// The .bib files beside the document (docs/SPEC.md, "Citations"), as the
// window holds them: one, or several for \bibliography{refs,more}. Each is
// read when its path is known, again when the window comes forward (another
// app may have changed it), and written at once on every change from the
// References panel (his pick of 2026-12-07).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readBib } from '../latex/bib.ts';
import type { BibEntry } from '../latex/bib.ts';
import type { BibFiles } from '../file/bib.ts';

export interface BibFile {
  path: string;
  name: string; // "refs.bib"
  text: string | null; // null: no file there, or not read yet
  read: boolean; // the file at `path` has been looked for
  entries: BibEntry[];
}

// An entry and the file it is in (its index in `files`).
export interface BibEntryIn {
  entry: BibEntry;
  file: number;
}

export interface Bibs {
  // As the References block names them; none without a block of the .bib
  // form, or without a folder to look in.
  files: BibFile[];
  entries: BibEntryIn[]; // every file's, in order
  read: boolean; // every file has been looked for
}

const fileName = (path: string) => path.split('/').pop() ?? path;

export function useBib(files: BibFiles, paths: string[], seen: number, onProblem: (text: string) => void): [Bibs, (text: string, at: string) => Promise<boolean>] {
  const [got, setGot] = useState<ReadonlyMap<string, string | null>>(new Map());
  // Each write counts, per file; a read begun before the last write is out of date.
  const writes = useRef(new Map<string, number>());
  const key = paths.join('\n');
  useEffect(() => {
    let live = true;
    for (const path of key ? key.split('\n') : []) {
      const before = writes.current.get(path) ?? 0;
      void files.read(path).then(
        (text) => {
          if (!live || before !== (writes.current.get(path) ?? 0)) return;
          setGot((now) => (now.has(path) && now.get(path) === text ? now : new Map(now).set(path, text)));
        },
        (e) => {
          if (live) onProblem(`Couldn’t read ${fileName(path)}: ${String(e)}`);
        },
      );
    }
    return () => {
      live = false;
    };
  }, [files, key, seen, onProblem]);
  const write = useCallback(
    async (text: string, at: string): Promise<boolean> => {
      writes.current.set(at, (writes.current.get(at) ?? 0) + 1);
      try {
        await files.write(at, text);
        setGot((now) => new Map(now).set(at, text));
        return true;
      } catch (e) {
        onProblem(`Couldn’t write ${fileName(at)}: ${String(e)}`);
        return false;
      }
    },
    [files, onProblem],
  );
  const bibs = useMemo<Bibs>(() => {
    const list = key ? key.split('\n') : [];
    const shown: BibFile[] = list.map((path) => {
      const text = got.get(path) ?? null;
      return { path, name: fileName(path), text, read: got.has(path), entries: text === null ? [] : readBib(text) };
    });
    return {
      files: shown,
      entries: shown.flatMap((f, file) => f.entries.map((entry) => ({ entry, file }))),
      read: shown.every((f) => f.read),
    };
  }, [key, got]);
  return [bibs, write];
}
