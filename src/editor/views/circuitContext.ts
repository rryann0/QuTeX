// What a figure block needs from the window: a circuit's picture compiled,
// an image's file read, the layout (its toolbar sits on the block in Page
// only), whether the document has two columns (for Full width), the buttons'
// actions, and the circuit editor docked at the window's foot.

import { createContext, useContext } from 'react';
import type { Pictures } from '../../circuit/picture.ts';
import type { RunOptions } from '../histograms.ts';
import type { DropAt } from '../images.ts';
import type { ImageSource } from '../../file/images.ts';

export interface CircuitActions {
  copy(text: string): Promise<void>; // onto the pasteboard
  // Asks where with a Save dialog, then writes it; the file's name, or null
  // when he cancelled.
  saveFile(suggested: string, text: string): Promise<string | null>;
  note(text: string, problem?: boolean): void; // a notice at the bottom of the window
}

// What an image figure needs (docs/SPEC.md, "Figure").
export interface ImageActions {
  read(path: string): Promise<Uint8Array>; // the file the figure names; throws MISSING when it isn't there
  pick(): void; // Image…: picks an image, copies it into figures/ and puts it in at the cursor
  add(sources: ImageSource[], at: DropAt | null): void; // dropped or pasted images, the same way
  replace(id: string): void; // Replace…: picks another image for this figure
  saved: boolean; // the document has a folder (the sample has none)
  seen: number; // grows when the files may have changed: the window came forward
}

export interface CircuitSetting {
  pictures: Pictures;
  images: ImageActions;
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
