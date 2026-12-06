// Round 1 of v0.3: what the looks' panels share across the window: the
// References panel (look A) and the Bloch sphere dock (look B), each open or
// not, and the reference shown. Scenes open them at load.

import { useSyncExternalStore } from 'react';
import { hasScene } from './flag.ts';

interface State {
  refs: boolean; // the References panel (look A)
  entry: string | null; // the reference open in the panel or the block
  blochDock: boolean; // the Bloch sphere dock (look B)
}

let state: State = {
  refs: hasScene('refs'),
  entry: hasScene('entry') ? 'grover1996' : null,
  blochDock: hasScene('blochdock'),
};
const listeners = new Set<() => void>();

export function setLook(change: Partial<State>) {
  state = { ...state, ...change };
  for (const l of listeners) l();
}

export function useLook(): State {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );
}
