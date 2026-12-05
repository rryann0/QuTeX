// The status bar (docs/SPEC.md, "What both share"), from the approved
// mockups (mockups/src/Chrome.tsx): whether the document is saved (step 3),
// then which TeX is used, how long the last compile took, the errors counted,
// and the PDF's page count (step 4). When a block needed a package, it says
// which line was added to the preamble (step 5).

import { useSyncExternalStore } from 'react';
import type { Session } from '../file/session.ts';
import { saveLine } from '../file/status.ts';
import type { Compiler } from '../compile/compiler.ts';
import { count, seconds, texLine } from '../compile/status.ts';

export function StatusBar({ session, compiler, pages, added }: { session: Session; compiler: Compiler; pages: number | null; added: string[] | null }) {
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
      {added && <span className="added">Added {added.map((p) => `\\usepackage{${p}}`).join(' and ')} to the preamble</span>}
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
