// Git sync's cards (v0.5 step 6): a white card under the button that opened
// it, as the Qiskit code card is (InsertMenus.tsx).
//
// - open: Open from Git… on the home screen. A link pasted (an Overleaf
//   project, a GitHub repository, any Git address), or with GitHub signed in
//   one of the person's repositories picked; the folder to put it in.
// - login: a server asking who it is. Overleaf wants its Git token (user
//   "git"); another server a user name and a password or token. Kept in
//   macOS's Keychain.
// - code: Sign in with GitHub, by GitHub's device flow: a code to type on
//   github.com/login/device, which QuTeX opens in the browser.
// - getting: the project coming down.
// - connect: Sync with a Git address… for a document already on this Mac.
// - put: Put on GitHub…, a new repository for a document on this Mac.

import { useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Copy, ExternalLink, FolderOpen, LoaderCircle, Lock, LogIn, Search } from 'lucide-react';
import { readLink } from '../git/remote.ts';

export interface Repo {
  name: string; // owner/name
  private: boolean;
  updated: string; // "Updated today"
}

export type CardView =
  | {
      view: 'open';
      link: string;
      folder: string; // where it goes: ~/Documents
      github: { login: string; repos: Repo[]; picked: string | null } | null; // signed in
    }
  | { view: 'login'; label: string; host: string; overleaf: boolean; refused?: string; typed?: boolean }
  | { view: 'code'; code: string }
  | { view: 'getting'; what: string; from: string; got: number; size: number }
  | { view: 'connect'; link: string; name: string }
  | { view: 'put'; name: string; owner: string; files: string[]; isPrivate: boolean };

const megabytes = (n: number) => `${(n / 1e6).toFixed(1)} MB`;

function Card({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={`popover git-card${className ? ` ${className}` : ''}`} role="dialog" aria-label={title}>
      <div className="code-card-h">{title}</div>
      {children}
    </div>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="code-card-actions git-actions">{children}</div>;
}

function LinkField({ link, label }: { link: string; label: string }) {
  const [text, setText] = useState(link);
  const read = readLink(text);
  return (
    <label className="field">
      <span>{label}</span>
      <input type="text" tabIndex={0} value={text} onChange={(e) => setText(e.target.value)} placeholder="An Overleaf project, or a Git address" spellCheck={false} />
      {read && 'problem' in read ? (
        <em className="git-said warn">{read.problem}</em>
      ) : read ? (
        <em className="git-said">
          <Check size={13} aria-hidden /> {read.kind === 'overleaf' ? 'An Overleaf project. Overleaf’s Git needs the project owner’s paid plan.' : read.kind === 'other' ? `A Git repository on ${read.label}.` : `A repository on ${read.label}: ${read.web?.replace(/^https:\/\/[^/]+\//, '')}.`}
        </em>
      ) : (
        <em className="git-said">Overleaf: the project’s address from your browser. GitHub, GitLab or another server: the repository’s address.</em>
      )}
    </label>
  );
}

function Folder({ folder, name }: { folder: string; name: string }) {
  return (
    <div className="field">
      <span>Put it in</span>
      <div className="git-folder">
        <FolderOpen size={15} aria-hidden />
        <span className="git-path">{folder}/</span>
        <input type="text" tabIndex={0} defaultValue={name} aria-label="Folder name" spellCheck={false} />
        <button type="button" tabIndex={0} className="text-btn bordered">
          Choose…
        </button>
      </div>
    </div>
  );
}

export function GitCard({ card, className }: { card: CardView; className?: string }) {
  switch (card.view) {
    case 'open': {
      const read = readLink(card.link);
      const name = card.github?.picked?.split('/')[1] ?? (read && !('problem' in read) ? read.folder : '');
      return (
        <Card title="Open from Git" className={className}>
          <LinkField link={card.link} label="Link to the project" />
          {card.github ? (
            <div className="field">
              <span>Or one of your repositories on GitHub, signed in as {card.github.login}</span>
              <div className="git-find">
                <Search size={14} aria-hidden />
                <input type="text" tabIndex={0} placeholder="Find" aria-label="Find a repository" />
              </div>
              <ul className="git-repos" role="listbox" aria-label="Your repositories">
                {card.github.repos.map((r) => (
                  <li key={r.name} role="option" tabIndex={0} aria-selected={card.github!.picked === r.name}>
                    <span className="git-repo">{r.name}</span>
                    {r.private && (
                      <span className="tag">
                        <Lock size={10} aria-hidden /> Private
                      </span>
                    )}
                    <span className="spacer" />
                    <span className="muted">{r.updated}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="git-or">
              <span>Or pick from your repositories:</span>
              <button type="button" tabIndex={0} className="text-btn bordered">
                <LogIn size={14} aria-hidden /> Sign in with GitHub…
              </button>
            </div>
          )}
          <Folder folder={card.folder} name={name} />
          <Actions>
            <span className="spacer" />
            <button type="button" tabIndex={0} className="text-btn bordered">
              Cancel
            </button>
            <button type="button" tabIndex={0} className="text-btn primary" disabled={!name}>
              Open
            </button>
          </Actions>
        </Card>
      );
    }
    case 'login':
      return (
        <Card title={card.overleaf ? 'Overleaf’s Git token' : `Sign in to ${card.label}`} className={className}>
          {card.refused && <p className="git-note warn">{card.refused}</p>}
          {card.overleaf ? (
            <>
              <p className="git-note">
                Overleaf asks for a Git token. Make one in Overleaf: Account settings, Git integration, Generate token. One token works for all your projects for a year.
              </p>
              <label className="field">
                <span>Token</span>
                <input type="password" tabIndex={0} defaultValue={card.typed ? 'sample, as typed' : ''} spellCheck={false} />
              </label>
            </>
          ) : (
            <>
              <p className="git-note">{card.host} asks who you are.</p>
              <div className="field-row">
                <label className="field">
                  <span>User name</span>
                  <input type="text" tabIndex={0} spellCheck={false} />
                </label>
                <label className="field">
                  <span>Password or token</span>
                  <input type="password" tabIndex={0} />
                </label>
              </div>
            </>
          )}
          <p className="code-card-note">Kept in macOS’s Keychain, for {card.host}. Settings’ Sync pane can forget it.</p>
          <Actions>
            {card.overleaf && (
              <button type="button" tabIndex={0} className="text-btn bordered">
                <ExternalLink size={14} aria-hidden /> Open Overleaf’s settings
              </button>
            )}
            <span className="spacer" />
            <button type="button" tabIndex={0} className="text-btn bordered">
              Cancel
            </button>
            <button type="button" tabIndex={0} className="text-btn primary">
              Continue
            </button>
          </Actions>
        </Card>
      );
    case 'code':
      return (
        <Card title="Sign in with GitHub" className={className}>
          <p className="git-note">QuTeX opened GitHub’s sign-in page in your browser. Type this code there:</p>
          <div className="git-code">
            <span className="git-code-text" aria-label={`Code ${card.code.split('').join(' ')}`}>
              {card.code}
            </span>
            <button type="button" tabIndex={0} className="text-btn bordered">
              <Copy size={14} aria-hidden /> Copy
            </button>
          </div>
          <p className="git-wait">
            <LoaderCircle size={14} className="spin" aria-hidden /> Waiting for GitHub…
          </p>
          <p className="code-card-note">GitHub then asks whether QuTeX may reach your repositories. The sign-in is kept in macOS’s Keychain; Settings’ Sync pane signs out.</p>
          <Actions>
            <button type="button" tabIndex={0} className="text-btn bordered">
              <ExternalLink size={14} aria-hidden /> Open the page again
            </button>
            <span className="spacer" />
            <button type="button" tabIndex={0} className="text-btn bordered">
              Cancel
            </button>
          </Actions>
        </Card>
      );
    case 'getting':
      return (
        <Card title="Open from Git" className={className}>
          <p className="git-note">
            Getting {card.what} from {card.from}: {megabytes(card.got)} of {megabytes(card.size)}.
          </p>
          <progress className="own-progress" max={card.size} value={card.got} aria-label={`${card.what} downloaded`} />
          <Actions>
            <span className="spacer" />
            <button type="button" tabIndex={0} className="text-btn bordered">
              Stop
            </button>
          </Actions>
        </Card>
      );
    case 'connect':
      return (
        <Card title="Sync with a Git address" className={className}>
          <LinkField link={card.link} label="Address" />
          <p className="code-card-note">
            An empty repository gets {card.name} and the files it uses. One that already has files: QuTeX shows what is there and asks first.
          </p>
          <Actions>
            <span className="spacer" />
            <button type="button" tabIndex={0} className="text-btn bordered">
              Cancel
            </button>
            <button type="button" tabIndex={0} className="text-btn primary">
              Connect
            </button>
          </Actions>
        </Card>
      );
    case 'put':
      return (
        <Card title="Put on GitHub" className={className}>
          <label className="field">
            <span>Repository name</span>
            <div className="git-owner">
              <span className="git-path">{card.owner}/</span>
              <input type="text" tabIndex={0} defaultValue={card.name} spellCheck={false} />
            </div>
          </label>
          <div className="git-who" role="radiogroup" aria-label="Who can see it">
            <label className="settings-choice">
              <input type="radio" tabIndex={0} name="git-private" defaultChecked={card.isPrivate} />
              <span>
                <span className="settings-label">Private</span>
                <span className="settings-about">Only you, and the people you add on GitHub.</span>
              </span>
            </label>
            <label className="settings-choice">
              <input type="radio" tabIndex={0} name="git-private" defaultChecked={!card.isPrivate} />
              <span>
                <span className="settings-label">Public</span>
                <span className="settings-about">Anyone can read it.</span>
              </span>
            </label>
          </div>
          <p className="code-card-note">
            Sends {card.files.length === 1 ? card.files[0] : `${card.files.length} files: ${card.files.join(', ')}`}. Compile’s PDF stays on this Mac.
          </p>
          <Actions>
            <span className="spacer" />
            <button type="button" tabIndex={0} className="text-btn bordered">
              Cancel
            </button>
            <button type="button" tabIndex={0} className="text-btn primary">
              Put on GitHub
            </button>
          </Actions>
        </Card>
      );
  }
}
