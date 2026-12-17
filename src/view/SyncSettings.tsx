// Settings' Sync pane (v0.5 step 6): the GitHub sign-in (his pick of
// 2026-12-15; part c), the name each sync is saved under in the project's
// history, and the logins kept in macOS's Keychain for other servers.
// SyncSettings draws round 1's sample states (src/looks/git.ts); SyncPane is
// the pane as it works.

import { useCallback, useEffect, useState } from 'react';
import { LogIn } from 'lucide-react';
import { git } from '../git/api.ts';
import type { WhoAndLogins } from '../git/api.ts';
import { CodeCard } from './GitCard.tsx';
import { useGithubSignIn } from './useGithubSignIn.ts';

export interface SyncSettingsState {
  github: { login: string; noreply: string } | null; // signed in
  name: string;
  email: string;
  logins: { host: string; what: string }[]; // kept in the Keychain
}

export function SyncSettings({ state }: { state: SyncSettingsState }) {
  const gh = state.github;
  return (
    <>
      <fieldset className="settings-group">
        <legend>GitHub</legend>
        {gh ? (
          <>
            <p className="settings-about git-set-line">
              Signed in as <b>{gh.login}</b>. QuTeX can open your repositories and put documents on GitHub.
            </p>
            <div className="insp-actions">
              <button type="button" tabIndex={0} className="text-btn bordered">
                Sign out
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="settings-about git-set-line">Sign in to open your repositories and put documents on GitHub. Without it, a GitHub repository syncs with a token, as any Git address does.</p>
            <div className="insp-actions">
              <button type="button" tabIndex={0} className="text-btn bordered">
                <LogIn size={14} aria-hidden /> Sign in with GitHub…
              </button>
            </div>
          </>
        )}
      </fieldset>
      <fieldset className="settings-group">
        <legend>Your name in the history</legend>
        <div className="git-set-fields">
          <label className="field">
            <span>Name</span>
            <input type="text" tabIndex={0} defaultValue={state.name} />
          </label>
          <label className="field">
            <span>Email</span>
            <input type="text" tabIndex={0} defaultValue={state.email} readOnly={!!gh} />
          </label>
        </div>
        <p className="settings-about">
          {gh
            ? 'Each sync is saved under this name. Signed in to GitHub, QuTeX uses GitHub’s private address, so your own email stays out of the history.'
            : 'Each sync is saved under this name and email, which your co-authors see in the project’s history.'}
        </p>
      </fieldset>
      <fieldset className="settings-group">
        <legend>Logins kept in macOS’s Keychain</legend>
        {state.logins.length === 0 ? (
          <p className="settings-about">None yet. QuTeX asks the first time a server wants one.</p>
        ) : (
          <ul className="git-logins">
            {state.logins.map((l) => (
              <li key={l.host}>
                <span>
                  <span className="settings-label">{l.host}</span>
                  <span className="settings-about">{l.what}</span>
                </span>
                <span className="spacer" />
                <button type="button" tabIndex={0} className="text-btn bordered">
                  Forget
                </button>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
    </>
  );
}

// The pane itself: the GitHub sign-in (part c; only where this copy can
// sign in), the name for the history and the logins kept.
export function SyncPane() {
  const [s, setS] = useState<WhoAndLogins | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(
    () =>
      void git.settings().then(
        (v) => {
          setS(v);
          setName(v.name);
          setEmail(v.email);
        },
        (e) => setProblem(String(e)),
      ),
    [],
  );
  useEffect(load, [load]);
  const [signing, setSigning] = useState(false);
  const signIn = useGithubSignIn(() => {
    setSigning(false);
    load();
  });
  const startSignIn = () => {
    setSigning(true);
    void signIn.start();
  };
  const gh = s?.github ?? null;
  const save = () => {
    if (s && (name.trim() !== s.name || email.trim() !== s.email)) void git.setWho(name, email).then(load, (e) => setProblem(String(e)));
  };
  const enter = (e: React.KeyboardEvent) => e.key === 'Enter' && save();
  const own = !!(s?.gitName || s?.gitEmail);
  return (
    <>
      {s?.githubReady && (
        <fieldset className="settings-group">
          <legend>GitHub</legend>
          {gh ? (
            <>
              <p className="settings-about git-set-line">
                Signed in as <b>{gh.login}</b>. QuTeX can open your repositories and put documents on GitHub.
              </p>
              <div className="insp-actions">
                <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => void git.signOut().then(load, (e) => setProblem(String(e)))}>
                  Sign out
                </button>
              </div>
            </>
          ) : signing ? (
            <CodeCard
              code={signIn.code?.code ?? null}
              problem={signIn.problem}
              onCopy={() => signIn.code && void git.copy(signIn.code.code)}
              onOpenPage={() => signIn.code && git.openPage(signIn.code.page)}
              onCancel={() => {
                if (signIn.problem) signIn.clear();
                else signIn.cancel();
                setSigning(false);
              }}
              className="dp-card"
            />
          ) : (
            <>
              <p className="settings-about git-set-line">Sign in to open your repositories and put documents on GitHub. Without it, a GitHub repository syncs with a token, as any Git address does.</p>
              <div className="insp-actions">
                <button type="button" tabIndex={0} className="text-btn bordered" onClick={startSignIn}>
                  <LogIn size={14} aria-hidden /> Sign in with GitHub…
                </button>
              </div>
            </>
          )}
        </fieldset>
      )}
      <fieldset className="settings-group">
        <legend>Your name in the history</legend>
        <div className="git-set-fields">
          <label className="field">
            <span>Name</span>
            <input type="text" tabIndex={0} value={name} placeholder={s?.gitName ?? ''} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={enter} />
          </label>
          <label className="field">
            <span>Email</span>
            {gh ? (
              <input type="text" tabIndex={0} value={gh.noreply} readOnly />
            ) : (
              <input type="text" tabIndex={0} value={email} placeholder={s?.gitEmail ?? ''} onChange={(e) => setEmail(e.target.value)} onBlur={save} onKeyDown={enter} />
            )}
          </label>
        </div>
        <p className="settings-about">
          {gh ? (
            'Each sync is saved under this name. Signed in to GitHub, QuTeX uses GitHub’s private address, so your own email stays out of the history.'
          ) : (
            <>
              Each sync is saved under this name and email, which your co-authors see in the project’s history.
              {own ? ' Left empty, the name and email in Git’s own settings are used, shown in grey.' : ''}
            </>
          )}
        </p>
      </fieldset>
      <fieldset className="settings-group">
        <legend>Logins kept in macOS’s Keychain</legend>
        {!s || s.logins.length === 0 ? (
          <p className="settings-about">None yet. QuTeX asks the first time a server wants one.</p>
        ) : (
          <ul className="git-logins">
            {s.logins.map((l) => (
              <li key={l.host}>
                <span>
                  <span className="settings-label">{l.host}</span>
                  <span className="settings-about">{l.host === 'git.overleaf.com' ? 'Overleaf’s Git token' : `As ${l.user}`}</span>
                </span>
                <span className="spacer" />
                <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => void git.forget(l.host).then(load, (e) => setProblem(String(e)))}>
                  Forget
                </button>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
      {problem && <p className="settings-about warn">{problem}</p>}
    </>
  );
}
