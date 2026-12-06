// The status bar (docs/SPEC.md, "What both share"), from the approved
// mockups (mockups/src/Chrome.tsx): whether the document is saved (step 3),
// then which TeX is used, how long the last compile took, the errors counted,
// and the PDF's page count (step 4). For a few seconds after, it says what
// just happened that shows nowhere else: the line added to the preamble when
// a block needed a package (step 5), a circuit figure saved, the circuits a
// paste left out (v0.2).

import { useSyncExternalStore } from 'react';
import type { Session } from '../file/session.ts';
import { saveLine } from '../file/status.ts';
import type { Compiler } from '../compile/compiler.ts';
import { count, seconds, texLine } from '../compile/status.ts';

export function StatusBar({ session, compiler, pages, note }: { session: Session; compiler: Compiler; pages: number | null; note: string | null }) {
  const status = useSyncExternalStore(session.subscribe, session.getStatus);
  const compile = useSyncExternalStore(compiler.subscribe, compiler.getStatus);
  const line = saveLine(status);
  const tex = texLine(compile);
  return (
    <footer className="statusbar">
      <span role="status" className={line.warn ? 'warn' : undefined} title={line.detail}>
        {line.text}
      </span>
      {!status.autosave && status.path !== null && <span>Autosave off</span>}
      {note && <span className="added">{note}</span>}
      {tex && <span className={compile.tex?.found ? undefined : 'warn'}>{tex}</span>}
      {compile.seconds !== null && <span>Last compile {seconds(compile.seconds)}</span>}
      {compile.errors.length > 0 && <span className="warn">{count(compile.errors.length, 'error')}</span>}
      {compile.placeProblem && (
        <span className="warn" title={compile.placeProblem}>
          The PDF couldn’t be put next to {status.name}
        </span>
      )}
      <div className="spacer" />
      {pages !== null && <span>{count(pages, 'page')}</span>}
    </footer>
  );
}
