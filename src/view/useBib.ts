// The .bib beside the document (docs/SPEC.md, "Citations"), as the window
// holds it: read when its path is known, again when the window comes forward
// (another app may have changed it), and written at once on every change
// from the References panel (his pick of 2026-12-07).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readBib } from '../latex/bib.ts';
import type { BibEntry } from '../latex/bib.ts';
import type { BibFiles } from '../file/bib.ts';

export interface BibFile {
  path: string | null; // null: no References block of the .bib form, or no folder yet
  text: string | null; // null: no file there, or not read yet
  read: boolean; // the file at `path` has been looked for
  entries: BibEntry[];
}

export function useBib(files: BibFiles, path: string | null, seen: number, onProblem: (text: string) => void): [BibFile, (text: string, at?: string) => Promise<boolean>] {
  const [got, setGot] = useState<{ path: string | null; text: string | null; read: boolean }>({ path: null, text: null, read: false });
  // Each write counts; a read begun before the last write is out of date.
  const writes = useRef(0);
  useEffect(() => {
    if (path === null) return;
    let live = true;
    const before = writes.current;
    void files.read(path).then(
      (text) => {
        if (live && before === writes.current) setGot((now) => (now.path === path && now.text === text && now.read ? now : { path, text, read: true }));
      },
      (e) => {
        if (live) onProblem(`Couldn’t read ${path.split('/').pop()}: ${String(e)}`);
      },
    );
    return () => {
      live = false;
    };
  }, [files, path, seen, onProblem]);
  // `at`: a path other than the one shown, for the .bib made by the first
  // reference added.
  const write = useCallback(
    async (text: string, at?: string): Promise<boolean> => {
      const target = at ?? path;
      if (target === null) return false;
      writes.current++;
      try {
        await files.write(target, text);
        setGot({ path: target, text, read: true });
        return true;
      } catch (e) {
        onProblem(`Couldn’t write ${target.split('/').pop()}: ${String(e)}`);
        return false;
      }
    },
    [files, path, onProblem],
  );
  const shown = got.path === path ? got : { path, text: null, read: false };
  const entries = useMemo(() => (shown.text === null ? [] : readBib(shown.text)), [shown.text]);
  return [{ ...shown, entries }, write];
}
