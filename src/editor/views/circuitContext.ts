// What a figure block needs from the window: a circuit's picture compiled,
// an image's file read, the layout (its toolbar sits on the block in Page
// only), whether the document has two columns (for Full width), the buttons'
// actions, and the circuit editor docked at the window's foot.

import { createContext, useContext } from 'react';
import type { Pictures } from '../../circuit/picture.ts';
import type { RunOptions } from '../histograms.ts';
import type { DropAt } from '../images.ts';
import type { ImageSource } from '../../file/images.ts';
import type { Vec3 } from '../../latex/model.ts';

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

// What a Bloch sphere needs (docs/SPEC.md, "Bloch sphere").
export interface BlochActions {
  // Draws the vector with Qiskit into `path` beside the document; throws
  // NO_PYTHON (src/file/python.ts) when there is no Python with Qiskit.
  draw(path: string, v: Vec3): Promise<void>;
  free(path: string): Promise<string>; // a name like it that no file in the folder has
  choosePython(): void; // Choose Python…: the Open dialog, then Settings keeps it
  installPage(): void; // How to install Qiskit: its guide in the browser
}

// What the References block needs (docs/SPEC.md, "Citations").
export interface ReferencesActions {
  bibName: string | null; // the .bib's file name, "paper.bib", or "refs.bib and more.bib"; null without a folder to look in
  bibCount: number | null; // their entries; null when none is there or has been read
  bibMissing: string | null; // the first one looked for and not there: "more.bib"
  compiled: boolean; // the last compile has the document as it is now
  panelOpen: boolean;
  openPanel(): void; // the References panel, on the window's right
  // A \bibliographystyle in the preamble, for a block without its own;
  // the Style menu changes it there.
  preambleStyle: string | null;
  setPreambleStyle(style: string): void;
}

export interface CircuitSetting {
  pictures: Pictures;
  images: ImageActions;
  bloch: BlochActions;
  references: ReferencesActions;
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
