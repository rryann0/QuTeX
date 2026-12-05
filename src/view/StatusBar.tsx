// The status bar (docs/SPEC.md, "What both share"), from the approved
// mockups (mockups/src/Chrome.tsx). Step 3 has its first part: whether the
// document is saved. Which TeX, the last compile and the page count arrive
// with compiling in step 4.

import { useSyncExternalStore } from 'react';
import type { Session } from '../file/session.ts';
import { saveLine } from '../file/status.ts';

export function StatusBar({ session }: { session: Session }) {
  const status = useSyncExternalStore(session.subscribe, session.getStatus);
  const line = saveLine(status);
  return (
    <footer className="statusbar">
      <span role="status" className={line.warn ? 'warn' : undefined} title={line.detail}>
        {line.text}
      </span>
      {!status.autosave && status.path !== null && <span>Autosave off</span>}
    </footer>
  );
}
