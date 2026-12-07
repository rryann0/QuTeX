// Round 1 of v0.3's looks (flag.ts): what the app's own files reach for.
// Each use in the app is one line behind `V03`, so with no ?v03= in the
// address the app is as it was.

import type { ReactNodeViewProps } from '@tiptap/react';
import { RawView } from '../../editor/views/RawView.tsx';
import { V03, lookKind } from './flag.ts';
import { LookBlock } from './Blocks.tsx';

if (V03) void import('./looks.css');

// A raw LaTeX block, or in round 1 the new block it stands for.
export function RawOrLook(props: ReactNodeViewProps) {
  return lookKind(props.node.attrs.latex as string) ? <LookBlock {...props} /> : <RawView {...props} />;
}

export { V03, lookKind } from './flag.ts';
export { citeShown } from './cites.ts';
export { BlochDock } from './Bloch.tsx';
export { CiteButton, CitePicker, InsertButtons, LOOK_ITEMS, LookInspector, ReferencesPanel } from './Panels.tsx';
export { useLook } from './store.ts';
export { LookBlock } from './Blocks.tsx';
