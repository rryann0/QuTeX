// Git sync's cards (v0.5 step 6): a white card under the button that opened
// it, as the Qiskit code card is (InsertMenus.tsx).
//
// - OpenCard: Open from Git… on the home screen. A link pasted (an Overleaf
//   project, a GitHub repository, any Git address), and the folder to put it
//   in. With GitHub signed in (part c), one of the person's repositories.
// - LoginCard: a server asking who it is. Overleaf wants its Git token (user
//   "git"); another server a user name and a password or token. Kept in
//   macOS's Keychain.
// - CodeCard: Sign in with GitHub, by GitHub's device flow (part c;
//   useGithubSignIn.ts).
// - GettingCard: the project coming down, with Stop.
// - ConnectCard: Sync with a Git address… for a document already on this Mac;
//   HasFilesCard when the repository there already has files.
// - PutCard: Put on GitHub…, a new repository (part c).
//
// GitCard draws any of them from a sample state, for the development look
// (src/looks/git.ts); the window uses the cards themselves.

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Copy, ExternalLink, FolderOpen, LoaderCircle, Lock, LogIn, Search } from 'lucide-react';
import { readLink } from '../git/remote.ts';
import type { Got, Login } from '../git/api.ts';

export interface Repo {
  name: string; // owner/name
  private: boolean;
  updated: string; // "Updated today"
}

// When a repository last changed, as the list says it (round 1's words).
export function updatedLine(iso: string, now: number): string {
  const day = (t: number) => new Date(t).toLocaleDateString('en-CA'); // 2026-12-17, this Mac's day
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  if (day(t) === day(now)) return 'Updated today';
  if (day(t) === day(now - 86_400_000)) return 'Updated yesterday';
  return `Updated ${day(t)}`;
}

// Signed in with GitHub, in Open from Git…'s card: the repositories (null
// while they come), the one picked, and what went wrong getting them.
export interface GithubList {
  login: string;
  repos: Repo[] | null;
  picked: string | null;
  problem?: string | null;
}

export type CardView =
  | {
      view: 'open';
      link: string;
      folder: string; // where it goes: ~/Documents
      github: GithubList | null; // signed in
    }
  | { view: 'login'; label: string; host: string; overleaf: boolean; refused?: string; typed?: boolean }
  | { view: 'code'; code: string | null }
  | { view: 'getting'; what: string; from: string; got: number; size: number }
  | { view: 'connect'; link: string; name: string }
  | { view: 'put'; name: string; owner: string; files: string[]; isPrivate: boolean };

// How much has come: KB under a megabyte, then MB to one place.
const howMuch = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);
const none = () => {};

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

// What a pasted link reads as, under its field.
function LinkSaid({ link }: { link: string }) {
  const read = readLink(link);
  if (read && 'problem' in read) return <em className="git-said warn">{read.problem}</em>;
  if (read)
    return (
      <em className="git-said">
        <Check size={13} aria-hidden /> {read.kind === 'overleaf' ? 'An Overleaf project. Overleaf’s Git needs the project owner’s paid plan.' : read.kind === 'other' ? `A Git repository on ${read.label}.` : `A repository on ${read.label}: ${read.web?.replace(/^https:\/\/[^/]+\//, '')}.`}
      </em>
    );
  return <em className="git-said">Overleaf: the project’s address from your browser. GitHub, GitLab or another server: the repository’s address.</em>;
}

function LinkField({ link, label, onLink, autoFocus }: { link: string; label: string; onLink: (l: string) => void; autoFocus?: boolean }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="text" tabIndex={0} value={link} onChange={(e) => onLink(e.target.value)} placeholder="An Overleaf project, or a Git address" spellCheck={false} autoFocus={autoFocus} />
      <LinkSaid link={link} />
    </label>
  );
}

// Whether the link can be used: it reads as a Git address.
export const linkWorks = (link: string): boolean => {
  const read = readLink(link);
  return !!read && !('problem' in read);
};

function Folder({ folder, name, onName, onChoose }: { folder: string; name: string; onName: (n: string) => void; onChoose: () => void }) {
  return (
    <div className="field">
      <span>Put it in</span>
      <div className="git-folder">
        <FolderOpen size={15} aria-hidden />
        <span className="git-path">{folder}/</span>
        <input type="text" tabIndex={0} value={name} onChange={(e) => onName(e.target.value)} aria-label="Folder name" spellCheck={false} />
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={onChoose}>
          Choose…
        </button>
      </div>
    </div>
  );
}

// The repositories, one Tab stop: ↑ and ↓ move the pick, as a list box does.
function RepoList({ github, onPick, onOpen }: { github: GithubList; onPick: (name: string) => void; onOpen: () => void }) {
  const [find, setFind] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const shown = (github.repos ?? []).filter((r) => r.name.toLowerCase().includes(find.trim().toLowerCase()));
  const at = shown.findIndex((r) => r.name === github.picked);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [github.picked]);
  const key = (e: React.KeyboardEvent) => {
    const to = e.key === 'ArrowDown' ? Math.min(shown.length - 1, at + 1) : e.key === 'ArrowUp' ? Math.max(0, at - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? shown.length - 1 : null;
    if (to !== null && shown.length) {
      e.preventDefault();
      onPick(shown[to].name);
    }
    if (e.key === 'Enter' && github.picked) {
      e.preventDefault();
      onOpen();
    }
  };
  return (
    <div className="field">
      <span>Or one of your repositories on GitHub, signed in as {github.login}</span>
      <div className="git-find">
        <Search size={14} aria-hidden />
        <input type="text" tabIndex={0} placeholder="Find" aria-label="Find a repository" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={key} spellCheck={false} />
      </div>
      {github.problem ? (
        <p className="git-note warn">{github.problem}</p>
      ) : github.repos === null ? (
        <p className="git-wait">
          <LoaderCircle size={14} className="spin" aria-hidden /> Getting your repositories…
        </p>
      ) : shown.length === 0 ? (
        <p className="git-note muted">{find.trim() ? 'None of your repositories has that in its name.' : 'You have no repositories on GitHub yet.'}</p>
      ) : (
        <ul ref={list} className="git-repos" role="listbox" tabIndex={0} aria-label="Your repositories" aria-activedescendant={at >= 0 ? `git-repo-${at}` : undefined} onKeyDown={key}>
          {shown.map((r, i) => (
            <li key={r.name} id={`git-repo-${i}`} role="option" aria-selected={github.picked === r.name} onClick={() => onPick(r.name)} onDoubleClick={onOpen}>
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
      )}
    </div>
  );
}

export function OpenCard(props: {
  link: string;
  onLink: (l: string) => void;
  folder: string; // shown, with ~ for the home folder
  name: string;
  onName: (n: string) => void;
  onChoose: () => void;
  problem: string | null;
  github: GithubList | null; // signed in (part c)
  onPick?: (repo: string) => void;
  signIn: boolean; // show "Sign in with GitHub…" (part c)
  onSignIn?: () => void;
  onCancel: () => void;
  onOpen: () => void;
  className?: string;
}) {
  const { github } = props;
  // No folder yet: Documents is still being asked for as the card opens.
  const ready = !!props.folder && !!props.name.trim() && (linkWorks(props.link) || !!github?.picked);
  return (
    <Card title="Open from Git" className={props.className}>
      <LinkField link={props.link} label="Link to the project" onLink={props.onLink} autoFocus />
      {github ? (
        <RepoList github={github} onPick={props.onPick ?? none} onOpen={() => ready && props.onOpen()} />
      ) : (
        props.signIn && (
          <div className="git-or">
            <span>Or pick from your repositories:</span>
            <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onSignIn}>
              <LogIn size={14} aria-hidden /> Sign in with GitHub…
            </button>
          </div>
        )
      )}
      <Folder folder={props.folder} name={props.name} onName={props.onName} onChoose={props.onChoose} />
      {props.problem && <p className="git-note warn">{props.problem}</p>}
      <Actions>
        <span className="spacer" />
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onCancel}>
          Cancel
        </button>
        <button type="button" tabIndex={0} className="text-btn primary" disabled={!ready} onClick={props.onOpen}>
          Open
        </button>
      </Actions>
    </Card>
  );
}

export const OVERLEAF_SETTINGS = 'https://www.overleaf.com/user/settings';

export function LoginCard(props: {
  label: string;
  host: string;
  overleaf: boolean;
  refused: string | null;
  user?: string; // typed last time: kept when the login was refused
  typed?: boolean; // the look: a token as if typed
  onOpenOverleaf: () => void;
  onCancel: () => void;
  onContinue: (login: Login) => void;
  className?: string;
}) {
  const [user, setUser] = useState(props.user ?? '');
  const [secret, setSecret] = useState(props.typed ? 'sample, as typed' : '');
  const ready = !!secret && (props.overleaf || !!user.trim());
  const go = () => ready && props.onContinue({ user: props.overleaf ? 'git' : user.trim(), secret });
  const enter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      go();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      props.onCancel();
    }
  };
  return (
    <Card title={props.overleaf ? 'Overleaf’s Git token' : `Sign in to ${props.label}`} className={props.className}>
      {props.refused && <p className="git-note warn">{props.refused}</p>}
      {props.overleaf ? (
        <>
          <p className="git-note">Overleaf asks for a Git token. Make one in Overleaf: Account settings, Git integration, Generate token. One token works for all your projects for a year.</p>
          <label className="field">
            <span>Token</span>
            <input type="password" tabIndex={0} value={secret} onChange={(e) => setSecret(e.target.value)} onKeyDown={enter} spellCheck={false} autoFocus />
          </label>
        </>
      ) : (
        <>
          <p className="git-note">{props.host} asks who you are.</p>
          <div className="field-row">
            <label className="field">
              <span>User name</span>
              <input type="text" tabIndex={0} value={user} onChange={(e) => setUser(e.target.value)} onKeyDown={enter} spellCheck={false} autoFocus={!props.user} />
            </label>
            <label className="field">
              <span>Password or token</span>
              <input type="password" tabIndex={0} value={secret} onChange={(e) => setSecret(e.target.value)} onKeyDown={enter} autoFocus={!!props.user} />
            </label>
          </div>
        </>
      )}
      <p className="code-card-note">Kept in macOS’s Keychain, for {props.host}. Settings’ Sync pane can forget it.</p>
      <Actions>
        {props.overleaf && (
          <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onOpenOverleaf}>
            <ExternalLink size={14} aria-hidden /> Open Overleaf’s settings
          </button>
        )}
        <span className="spacer" />
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onCancel}>
          Cancel
        </button>
        <button type="button" tabIndex={0} className="text-btn primary" disabled={!ready} onClick={go}>
          Continue
        </button>
      </Actions>
    </Card>
  );
}

// Sign in with GitHub: the code to type on GitHub's page, opened in the
// browser as it comes (useGithubSignIn.ts); before it comes, a line.
export function CodeCard(props: { code: string | null; problem?: string | null; onCopy?: () => void; onOpenPage?: () => void; onCancel?: () => void; className?: string }) {
  const { code } = props;
  const [copied, setCopied] = useState(false);
  return (
    <Card title="Sign in with GitHub" className={props.className}>
      {props.problem && <p className="git-note warn">{props.problem}</p>}
      {code ? (
        <>
          <p className="git-note">QuTeX opened GitHub’s sign-in page in your browser. Type this code there:</p>
          <div className="git-code">
            <span className="git-code-text" aria-label={`Code ${code.split('').join(' ')}`}>
              {code}
            </span>
            <button
              type="button"
              tabIndex={0}
              className="text-btn bordered"
              onClick={() => {
                props.onCopy?.();
                setCopied(true);
              }}
            >
              {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="git-wait" role="status">
            <LoaderCircle size={14} className="spin" aria-hidden /> Waiting for GitHub…
          </p>
          <p className="code-card-note">GitHub then asks whether QuTeX may reach your repositories. The sign-in is kept in macOS’s Keychain; Settings’ Sync pane signs out.</p>
        </>
      ) : (
        !props.problem && (
          <p className="git-wait" role="status">
            <LoaderCircle size={14} className="spin" aria-hidden /> Asking GitHub for a code…
          </p>
        )
      )}
      <Actions>
        {code && (
          <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onOpenPage}>
            <ExternalLink size={14} aria-hidden /> Open the page again
          </button>
        )}
        <span className="spacer" />
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onCancel}>
          {props.problem ? 'Close' : 'Cancel'}
        </button>
      </Actions>
    </Card>
  );
}

// The project coming down: the line says how much has come so far.
export function GettingCard({ what, from, got, onStop, className }: { what: string; from: string; got: Got | null; onStop: () => void; className?: string }) {
  return (
    <Card title="Open from Git" className={className}>
      <p className="git-note" role="status">
        Getting {what} from {from}
        {got && got.bytes > 0 ? `: ${howMuch(got.bytes)} so far.` : '…'}
      </p>
      {/* Git doesn't say the size before it's all down, and counting its
          objects misleads (one large figure is one object): a bar that
          moves, without a fill. */}
      <progress className="own-progress" aria-label={`${what} downloading`} />
      <Actions>
        <span className="spacer" />
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={onStop}>
          Stop
        </button>
      </Actions>
    </Card>
  );
}

export function ConnectCard(props: {
  link: string;
  onLink: (l: string) => void;
  name: string; // the document's file name
  problem: string | null;
  busy: boolean;
  onCancel: () => void;
  onConnect: () => void;
  className?: string;
}) {
  return (
    <Card title="Sync with a Git address" className={props.className}>
      <LinkField link={props.link} label="Address" onLink={props.onLink} autoFocus />
      {props.problem && <p className="git-note warn">{props.problem}</p>}
      <p className="code-card-note">
        An empty repository gets {props.name} and the files it uses. One that already has files: QuTeX shows what is there and asks first.
      </p>
      <Actions>
        {props.busy && (
          <span className="git-wait">
            <LoaderCircle size={14} className="spin" aria-hidden /> Connecting…
          </span>
        )}
        <span className="spacer" />
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onCancel} disabled={props.busy}>
          Cancel
        </button>
        <button type="button" tabIndex={0} className="text-btn primary" disabled={props.busy || !linkWorks(props.link)} onClick={props.onConnect}>
          Connect
        </button>
      </Actions>
    </Card>
  );
}

// Sync with a Git address… found files there: what they are, and whether to
// put this document beside them.
export function HasFilesCard(props: { label: string; files: string[]; name: string; busy: boolean; onCancel: () => void; onBeside: () => void; className?: string }) {
  const shown = props.files.slice(0, 8);
  return (
    <Card title="Sync with a Git address" className={props.className}>
      <p className="git-note">That repository on {props.label} already has files:</p>
      <ul className="git-there">
        {shown.map((f) => (
          <li key={f}>{f}</li>
        ))}
        {props.files.length > shown.length && <li className="muted">and {props.files.length - shown.length} more</li>}
      </ul>
      <p className="code-card-note">
        Put {props.name} and the files it uses beside them? A file with the same name as one there isn’t replaced: Sync stops and says which.
      </p>
      <Actions>
        <span className="spacer" />
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onCancel} disabled={props.busy}>
          Cancel
        </button>
        <button type="button" tabIndex={0} className="text-btn primary" onClick={props.onBeside} disabled={props.busy}>
          Put beside them
        </button>
      </Actions>
    </Card>
  );
}

// Put on GitHub…: a new repository of the person's, private unless they
// pick Public, then a sync with it.
export function PutCard(props: {
  owner: string;
  name: string;
  onName: (n: string) => void;
  isPrivate: boolean;
  onPrivate: (p: boolean) => void;
  sends: string; // "grover.tex", or "grover.tex and the files it uses"
  busy: boolean;
  problem: string | null;
  onCancel: () => void;
  onPut: () => void;
  className?: string;
}) {
  const ready = !props.busy && !!props.name && !nameProblem(props.name);
  const said = props.name ? nameProblem(props.name) : null;
  return (
    <Card title="Put on GitHub" className={props.className}>
      <label className="field">
        <span>Repository name</span>
        <div className="git-owner">
          <span className="git-path">{props.owner}/</span>
          <input
            type="text"
            tabIndex={0}
            value={props.name}
            onChange={(e) => props.onName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && ready && (e.preventDefault(), props.onPut())}
            spellCheck={false}
            autoFocus
          />
        </div>
        {said && <em className="git-said warn">{said}</em>}
      </label>
      <div className="git-who" role="radiogroup" aria-label="Who can see it">
        <label className="settings-choice">
          <input type="radio" tabIndex={0} name="git-private" checked={props.isPrivate} onChange={() => props.onPrivate(true)} />
          <span>
            <span className="settings-label">Private</span>
            <span className="settings-about">Only you, and the people you add on GitHub.</span>
          </span>
        </label>
        <label className="settings-choice">
          <input type="radio" tabIndex={0} name="git-private" checked={!props.isPrivate} onChange={() => props.onPrivate(false)} />
          <span>
            <span className="settings-label">Public</span>
            <span className="settings-about">Anyone can read it.</span>
          </span>
        </label>
      </div>
      {props.problem && <p className="git-note warn">{props.problem}</p>}
      <p className="code-card-note">Sends {props.sends}. Compile’s PDF stays on this Mac.</p>
      <Actions>
        {props.busy && (
          <span className="git-wait">
            <LoaderCircle size={14} className="spin" aria-hidden /> Putting it on GitHub…
          </span>
        )}
        <span className="spacer" />
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onCancel} disabled={props.busy}>
          Cancel
        </button>
        <button type="button" tabIndex={0} className="text-btn primary" disabled={!ready} onClick={props.onPut}>
          Put on GitHub
        </button>
      </Actions>
    </Card>
  );
}

// A repository's name as GitHub takes it: letters, digits, - _ and .,
// 100 at most (GitHub's new-repository page).
export function nameProblem(name: string): string | null {
  if (name.length > 100) return 'GitHub takes names of up to 100 characters.';
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return 'GitHub takes letters, digits, - _ and . in a name.';
  if (name === '.' || name === '..') return 'GitHub doesn’t take that name.';
  return null;
}

// A name GitHub takes, from a document's file name: grover.tex is
// "grover", "My notes.tex" is "My-notes".
export const repoNameFor = (file: string): string =>
  file
    .replace(/\.tex$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100) || 'paper';

// A card from a sample state, for the development look (src/looks/git.ts).
export function GitCard({ card, className }: { card: CardView; className?: string }) {
  switch (card.view) {
    case 'open': {
      const read = readLink(card.link);
      const name = card.github?.picked?.split('/')[1] ?? (read && !('problem' in read) ? read.folder : '');
      return <OpenCard link={card.link} onLink={none} folder={card.folder} name={name} onName={none} onChoose={none} problem={null} github={card.github} signIn onCancel={none} onOpen={none} className={className} />;
    }
    case 'login':
      return <LoginCard label={card.label} host={card.host} overleaf={card.overleaf} refused={card.refused ?? null} typed={card.typed} onOpenOverleaf={none} onCancel={none} onContinue={none} className={className} />;
    case 'code':
      return <CodeCard code={card.code} className={className} />;
    case 'getting':
      return <GettingCard what={card.what} from={card.from} got={{ objects: card.got, total: card.size, bytes: card.got }} onStop={none} className={className} />;
    case 'connect':
      return <ConnectCard link={card.link} onLink={none} name={card.name} problem={null} busy={false} onCancel={none} onConnect={none} className={className} />;
    case 'put':
      return <PutCard owner={card.owner} name={card.name} onName={none} isPrivate={card.isPrivate} onPrivate={none} sends={card.files.join(' and ')} busy={false} problem={null} onCancel={none} onPut={none} className={className} />;
  }
}
