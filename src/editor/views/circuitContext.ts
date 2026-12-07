// What a circuit block needs from the window: its picture compiled, the
// layout (its toolbar sits on the block in Page only), whether the document
// has two columns (for Full width), the buttons' actions, and the circuit
// editor docked at the window's foot.

import { createContext, useContext } from 'react';
import type { Pictures } from '../../circuit/picture.ts';
import type { RunOptions } from '../histograms.ts';

export interface CircuitActions {
  copy(text: string): Promise<void>; // onto the pasteboard
  // Asks where with a Save dialog, then writes it; the file's name, or null
  // when he cancelled.
  saveFile(suggested: string, text: string): Promise<string | null>;
  note(text: string, problem?: boolean): void; // a notice at the bottom of the window
}

export interface CircuitSetting {
  pictures: Pictures;
  actions: CircuitActions;
  layout: 'page' | 'panes';
  twoColumn: boolean;
  editing: string | null; // the id of the circuit open in the circuit editor
  edit(id: string): void; // opens the circuit editor on it, with the keys in its grid
}

export const CircuitContext = createContext<CircuitSetting | null>(null);

// What a run needs from the window: whether the document has two columns
// (Full width for a wide histogram) and where to say why it can't run.
export function useRunOptions(): RunOptions {
  const ctx = useContext(CircuitContext);
  return { twoColumn: ctx?.twoColumn ?? false, note: (text, problem) => ctx?.actions.note(text, problem) };
}
