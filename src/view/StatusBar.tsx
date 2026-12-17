// The status bar (docs/SPEC.md, "What both share"), from the approved
// mockups (mockups/src/Chrome.tsx): whether the document is saved (step 3),
// then which TeX is used, how long the last compile took, the errors counted,
// and the PDF's page count (step 4). What just happened, and problems as
// they start, pop up as notices above it (Notices.tsx); a problem stays here
// in a few red words, whole under the pointer.

import { useSyncExternalStore } from 'react';
import type { Session } from '../file/session.ts';
import { saveLine } from '../file/status.ts';
import type { Compiler } from '../compile/compiler.ts';
import { count, placeLine, seconds, texLine } from '../compile/status.ts';
import { DocSyncStatus, SyncStatus } from './SyncStatus.tsx';
import { LOOK_NOW, gitScene, lookSync } from '../looks/git.ts';
import type { DocSync } from '../git/docSync.ts';

export function StatusBar({ session, compiler, sync, pages }: { session: Session; compiler: Compiler; sync: DocSync; pages: number | null }) {
  const status = useSyncExternalStore(session.subscribe, session.getStatus);
  const compile = useSyncExternalStore(compiler.subscribe, compiler.getStatus);
  const line = saveLine(status);
  const tex = texLine(compile);
  return (
    <footer className="statusbar">
      <span role="status" className={line.warn ? 'warn' : undefined} title={line.short ? line.text : line.detail}>
        {line.short ?? line.text}
      </span>
      {/* Git sync (v0.5 step 6); round 1's sample states with ?git= (src/looks/git.ts). */}
      {gitScene ? <SyncStatus status={lookSync()} now={LOOK_NOW} onSync={() => {}} /> : <DocSyncStatus sync={sync} />}
      {!status.autosave && status.path !== null && <span>Autosave off</span>}
      {tex && (
        <span className={`sb-cut sb-tex${compile.tex?.found ? '' : ' warn'}`} title={tex}>
          {tex}
        </span>
      )}
      {compile.seconds !== null && (
        <span className="sb-cut" title={`Last compile ${seconds(compile.seconds)}`}>
          Last compile {seconds(compile.seconds)}
        </span>
      )}
      {compile.errors.length > 0 && <span className="warn">{count(compile.errors.length, 'error')}</span>}
      {compile.placeProblem && (
        <span className="warn" title={placeLine(status.name)}>
          PDF not put next to the file
        </span>
      )}
      <div className="spacer" />
      {pages !== null && <span>{count(pages, 'page')}</span>}
    </footer>
  );
}
