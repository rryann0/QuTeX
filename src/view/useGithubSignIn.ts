// Sign in with GitHub (v0.5 step 6, part c), from any of its places: Open
// from Git…'s card, Put on GitHub… in the Document panel and Settings' Sync
// pane. Start asks GitHub for a code, opens GitHub's page in the browser and
// waits there (the code card); Cancel, or the card going away, stops the
// wait. `onIn` hears who signed in. A run that a newer one replaced (Cancel,
// then Sign in again before the first has stopped) changes nothing.

import { useEffect, useRef, useState } from 'react';
import { asProblem, git } from '../git/api.ts';
import type { GithubCode, GithubUser } from '../git/api.ts';
import { problemText } from '../git/problems.ts';

export function useGithubSignIn(onIn: (u: GithubUser) => void) {
  const [code, setCode] = useState<GithubCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef(true);
  const waiting = useRef(false);
  const run = useRef(0);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (waiting.current) void git.stop();
    };
  }, []);
  const start = async () => {
    const mine = ++run.current;
    const current = () => live.current && run.current === mine;
    setBusy(true);
    setProblem(null);
    setCode(null);
    waiting.current = true;
    try {
      const u = await git.signIn((c) => {
        if (!current()) return;
        setCode(c);
        git.openPage(c.page);
      });
      if (current()) onIn(u);
    } catch (e) {
      const p = asProblem(e);
      if (p.kind !== 'stopped' && current()) setProblem(p.kind === 'unreachable' ? 'QuTeX couldn’t reach GitHub. Sign in again once you’re online.' : problemText(p, 'GitHub'));
    } finally {
      if (run.current === mine) waiting.current = false;
      if (current()) {
        setBusy(false);
        setCode(null);
      }
    }
  };
  const cancel = () => void git.stop();
  const clear = () => setProblem(null);
  return { code, busy, problem, start, cancel, clear };
}
