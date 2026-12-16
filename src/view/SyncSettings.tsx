// Settings' Sync pane (v0.5 step 6): the GitHub sign-in (his pick of
// 2026-12-15), the name each sync is saved under in the project's history,
// and the logins kept in macOS's Keychain for other servers.

import { LogIn } from 'lucide-react';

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
