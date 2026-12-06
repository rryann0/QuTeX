// What a circuit block needs from the window: its picture compiled, the
// layout (its toolbar sits on the block in Page only), whether the document
// has two columns (for Full width), and the buttons' actions.

import { createContext } from 'react';
import type { Pictures } from '../../circuit/picture.ts';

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
}

export const CircuitContext = createContext<CircuitSetting | null>(null);
