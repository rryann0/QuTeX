// Keeps a Bloch sphere's PDF in step with its vector (docs/SPEC.md, "Bloch
// sphere"). QuTeX draws the PDF with Qiskit when it isn't there, when it is
// one QuTeX drew (its Subject says "QuTeX Bloch vector x y z") for another
// vector, and when the vector has changed since the document opened. A PDF
// someone else made under that name is left alone, until the state changes.
// A copied sphere whose name another file in the folder has takes a free one
// (`rename`).
//
// One drawing at a time for each file: a change made while one is drawn
// waits for it, then finds the file out of step and draws again.

import { useContext, useEffect, useRef, useState } from 'react';
import type { Vec3 } from '../../latex/model.ts';
import { sameVector } from '../../latex/bloch.ts';
import { MISSING } from '../../file/images.ts';
import { NO_PYTHON } from '../../file/python.ts';
import { refreshPython, usePythonStatus } from '../../view/pythonStatus.ts';
import { namedByCopy } from '../copies.ts';
import { CircuitContext } from './circuitContext.ts';

// The vector a PDF QuTeX drew shows, or null for any other file.
export function drawnVector(bytes: Uint8Array): Vec3 | null {
  const text = new TextDecoder('latin1').decode(bytes);
  const m = /\/Subject\s*\(QuTeX Bloch vector (\S+) (\S+) (\S+?)\)/.exec(text);
  if (!m) return null;
  const v = [m[1], m[2], m[3]].map(Number);
  return v.every(Number.isFinite) ? (v as Vec3) : null;
}

export type Drawing =
  | { state: 'checking' } // reading the file
  | { state: 'shown' } // the file is in step (or isn't QuTeX's): show it
  | { state: 'drawing'; old: boolean } // old: there is a picture from before
  | { state: 'no-python'; problem: string | null } // problem: the Python picked can't be used
  | { state: 'unsaved' } // the sample, with no folder to draw into
  | { state: 'failed'; error: string };

const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(path: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(path) ?? Promise.resolve()).then(job, job);
  queues.set(path, next.catch(() => {}));
  return next;
}

export function useBlochDrawing(path: string, vector: Vec3, rename: (path: string) => void): { drawing: Drawing; again: number; retry: () => void } {
  const ctx = useContext(CircuitContext);
  const status = usePythonStatus();
  const [drawing, setDrawing] = useState<Drawing>({ state: 'checking' });
  const [again, setAgain] = useState(0);
  const [tries, setTries] = useState(0);
  const key = vector.join(',');
  // The vector as the document opened (or the block was made): once it
  // changes, the sphere is drawn even over a PDF that isn't QuTeX's.
  const first = useRef(key);
  const read = ctx?.images.read;
  const saved = ctx?.images.saved ?? false;
  const seen = ctx?.images.seen ?? 0;
  const draw = ctx?.bloch.draw;
  const free = ctx?.bloch.free;
  const toName = useRef(rename);
  useEffect(() => void (toName.current = rename));
  const python = status ? (status.python?.path ?? '') : null; // null: not known yet
  const problem = status?.problem ?? null;

  useEffect(() => {
    if (!read || !draw || !free || !saved) return;
    let live = true;
    const set = (d: Drawing) => live && setDrawing(d);
    const v = key.split(',').map(Number) as Vec3;
    void inTurn(path, async () => {
      if (!live) return;
      let bytes: Uint8Array | null = null;
      try {
        bytes = await read(path);
      } catch (e) {
        if (!String(e).includes(MISSING)) return set({ state: 'failed', error: `Couldn’t read ${path}: ${String(e)}` });
      }
      const copied = namedByCopy.delete(path);
      if (bytes) {
        const shows = drawnVector(bytes);
        if (copied && !(shows && sameVector(shows, v))) {
          try {
            const name = await free(path);
            if (live) toName.current(name);
          } catch (e) {
            set({ state: 'failed', error: String(e).replace(/^Error: /, '') });
          }
          return;
        }
        if (shows ? sameVector(shows, v) : key === first.current) return set({ state: 'shown' });
      }
      if (python === null) return set({ state: 'checking' });
      if (python === '') return set({ state: 'no-python', problem });
      set({ state: 'drawing', old: !!bytes });
      try {
        await draw(path, v);
        setAgain((n) => n + 1);
        set({ state: 'shown' });
      } catch (e) {
        const error = String(e).replace(/^Error: /, '');
        if (error === NO_PYTHON) {
          void refreshPython(true);
          return set({ state: 'no-python', problem: null });
        }
        set({ state: 'failed', error });
      }
    });
    return () => {
      live = false;
    };
  }, [read, draw, free, saved, seen, path, key, python, problem, tries]);

  return { drawing: saved ? drawing : { state: 'unsaved' }, again, retry: () => setTries((n) => n + 1) };
}
