// Git sync for one document (v0.5 step 6, part a): what the status bar, the
// Document panel and File > Sync show and do. One for each document shown,
// kept with its session, so it lasts through the reload a merge causes (the
// window and its editor are made again then).
//
// - Its place in Git: asked when it opens and after each save. A document
//   QuTeX has synced before is also looked at for changes there when it
//   opens and every 5 minutes, without merging (his pick of 2026-12-15); one
//   in a Git folder QuTeX hasn't synced goes online only when Sync is
//   pressed.
// - Sync: saves, writes the commit's message from the blocks that changed
//   since the last commit, and syncs (src-tauri/src/git.rs). What came in is
//   said in a notice, and each block changed there gets a tag in the margin
//   ("Changed on Overleaf") until it is edited here or Sync is pressed again
//   (his pick of 2026-12-15, whatever that sync comes to).
// - The first Sync of a document QuTeX hasn't synced, in a Git folder that
//   already has an address, asks once, naming the address (his pick of
//   2026-12-15): a stray press would commit and send to whatever repository
//   the file sits in.
// - A server that asks who it is, with no login kept for it, gets the login
//   card in the Document panel's Sync part, and the sync is tried again with
//   what is typed there.
// - Sync with a Git address…: the same, for a document not synced yet.

import type { Session } from '../file/session.ts';
import { NOT_SAVED } from '../file/session.ts';
import { fileName } from '../file/backend.ts';
import { asProblem } from './api.ts';
import type { DocGit, GitApi, Login, Problem, Synced } from './api.ts';
import { blockChanges, cameText, commitMessage, startMessage } from './changes.ts';
import { docFiles } from './files.ts';
import { readLink } from './remote.ts';
import type { Remote } from './remote.ts';
import type { SyncState } from './status.ts';
import { problemText } from './problems.ts';

export const LOOK_EVERY = 5 * 60_000;

// An address as the first Sync's question names it: without its scheme, its
// login or ".git" ("github.com/rryann0/QuTeX").
export function shownAddress(url: string): string {
  return url
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .replace(/^[^@/]+@/, '')
    .replace(/\/$/, '')
    .replace(/\.git$/, '');
}

// The remote as the window names it: Overleaf, GitHub, GitLab, or the
// server's name.
export function remoteOf(url: string): Remote {
  const read = readLink(url);
  if (read && !('problem' in read)) return read;
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    host = /^[\w.-]+@([\w.-]+):/.exec(url)?.[1] ?? '';
  }
  return { kind: 'other', url, label: host || 'the other copy', web: null, folder: 'project' };
}

// The login card: which server, whether it is Overleaf's (a token), and why
// it shows again (the last one was refused).
export interface LoginAsk {
  host: string;
  label: string;
  overleaf: boolean;
  refused: string | null;
  user?: string; // the user name typed last time, kept when the login is refused
}

// What Sync with a Git address… is showing.
export type ConnectView =
  | { step: 'address'; problem: string | null }
  | { step: 'has-files'; url: string; files: string[] }
  | { step: 'connecting'; url: string };

export interface DocSyncStatus {
  git: DocGit | null; // null: not in a Git folder, or not asked yet
  syncing: boolean;
  failed: string | null; // why the last sync failed, until the next one
  ask: LoginAsk | null; // the login card, in the Document panel's Sync part
  connect: ConnectView | null; // Sync with a Git address…'s card
  // Bumped when a sync wants the Document panel opened at its Sync part
  // (a login asked for).
  showPanel: number;
}

export interface Note {
  text: string;
  problem: boolean;
  action?: { label: string; run: () => void };
}

// For the new editor after a merge: the blocks to tag, by their place.
export interface Marks {
  blocks: { at: number; came: string }[];
}

export class DocSync {
  private git: DocGit | null = null;
  private syncing = false;
  private failed: string | null = null;
  private ask: LoginAsk | null = null;
  private connect: ConnectView | null = null;
  private showPanel = 0;
  private retry: ((login: Login) => void) | null = null;
  private status: DocSyncStatus;
  private listeners = new Set<() => void>();
  private notes: Note[] = [];
  private marks: Marks | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private refreshing: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private agreed = false; // the first Sync's question answered yes
  private lastSaved: string | null;
  private stopWatching: () => void;
  private readonly session: Session;
  private readonly api: GitApi;
  // Settings' Sync pane, from a note's action.
  openSettings: () => void = () => {};
  // The first Sync's question (a macOS dialog in the app): true to go on.
  confirmFirst: (name: string, address: string) => Promise<boolean> = async () => true;

  constructor(session: Session, api: GitApi) {
    this.session = session;
    this.api = api;
    this.status = this.snapshot();
    this.lastSaved = session.savedText();
    // After each save, the state again (whether there are changes to send).
    this.stopWatching = session.subscribe(() => {
      const saved = session.savedText();
      if (saved === this.lastSaved) return;
      this.lastSaved = saved;
      clearTimeout(this.refreshing);
      this.refreshing = setTimeout(() => void this.refresh(), 400);
    });
    void this.start();
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  getStatus = () => this.status;

  dispose() {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.refreshing);
    this.stopWatching();
  }

  // The status bar's state.
  syncState(): SyncState {
    const g = this.git;
    if (!g?.url) return { state: 'off' };
    const remote = remoteOf(g.url);
    if (this.syncing) return { state: 'syncing', remote };
    if (this.failed) return { state: 'failed', remote, problem: this.failed };
    return { state: 'idle', remote, synced: g.synced, changed: g.changed, incoming: g.incoming };
  }

  // Notices and marks wait here for the window, which may be made again by
  // the time a sync ends.
  takeNotes(): Note[] {
    const n = this.notes;
    this.notes = [];
    return n;
  }
  takeMarks(): Marks | null {
    const m = this.marks;
    this.marks = null;
    return m;
  }
  hasWaiting(): boolean {
    return this.notes.length > 0 || this.marks !== null;
  }

  // ---- Asked by the window ------------------------------------------------------

  // Sync (the status bar, the Document panel, File > Sync).
  async sync(login: Login | null = null): Promise<void> {
    if (this.syncing || !this.git?.url) return;
    if (this.git.synced === null && !this.agreed) {
      const url = this.git.url;
      if (!(await this.confirmFirst(this.session.getStatus().name, shownAddress(url)))) return;
      this.agreed = true;
      if (this.syncing || this.closed || this.git?.url !== url) return;
    }
    const label = remoteOf(this.git.url).label;
    return this.run(label, login, (l) => void this.sync(l), async (path, text) => {
      const head = await this.api.headText(path);
      const message = head === null ? startMessage(fileName(path)) : commitMessage(blockChanges(head, text));
      return this.api.sync(path, docFiles(path, text), message, label, login);
    });
  }

  // Sync with a Git address…: Connect, or Put beside them.
  connectTo(url: string, beside: boolean, login: Login | null = null): Promise<void> {
    if (this.syncing) return Promise.resolve();
    const label = remoteOf(url).label;
    this.connect = { step: 'connecting', url };
    return this.run(label, login, (l) => void this.connectTo(url, beside, l), async (path, text) => {
      const head = await this.api.headText(path);
      const message = head === null ? startMessage(fileName(path)) : commitMessage(blockChanges(head, text));
      return this.api.connect(path, url, docFiles(path, text), message, label, beside, login);
    });
  }

  openConnect() {
    this.connect = { step: 'address', problem: null };
    this.update();
  }
  closeConnect() {
    this.connect = null;
    this.update();
  }

  // The login card's Continue, and its Cancel.
  answerLogin(login: Login) {
    const again = this.retry;
    this.ask = null;
    this.retry = null;
    this.update();
    again?.(login);
  }
  cancelLogin() {
    this.ask = null;
    this.retry = null;
    if (this.connect?.step === 'connecting') this.connect = { step: 'address', problem: null };
    this.update();
  }

  // ---- Inside -------------------------------------------------------------------

  private async start() {
    await this.refresh();
    if (this.closed || this.git?.synced == null || !this.git.url) return;
    void this.look();
    this.timer = setInterval(() => void this.look(), LOOK_EVERY);
  }

  private files(path: string): string[] {
    return docFiles(path, this.session.savedText() ?? '');
  }

  async refresh() {
    const path = this.session.getStatus().path;
    if (path === null || this.closed) return;
    try {
      this.git = await this.api.state(path, this.files(path));
    } catch {
      return;
    }
    this.update();
  }

  // A look for changes there; quiet when it can't (no internet, no login).
  async look() {
    const path = this.session.getStatus().path;
    if (path === null || this.closed || this.syncing) return;
    try {
      const g = await this.api.look(path, this.files(path));
      if (this.closed || this.syncing) return;
      this.git = g;
      this.update();
    } catch {
      // Said when Sync is pressed.
    }
  }

  private async run(label: string, login: Login | null, again: (l: Login) => void, job: (path: string, text: string) => Promise<Synced>) {
    this.syncing = true;
    this.failed = null;
    // The tags from the sync before go now, whatever this one comes to.
    this.marks = { blocks: [] };
    this.update();
    let before: string | null = null;
    let synced: Synced;
    try {
      synced = await this.session.withFile(async (path) => {
        before = this.session.savedText();
        return job(path, before ?? '');
      });
    } catch (e) {
      this.syncing = false;
      if (e === NOT_SAVED) {
        if (this.connect?.step === 'connecting') this.connect = { step: 'address', problem: null };
        this.update();
        return;
      }
      this.failedWith(asProblem(e), label, login, again);
      return;
    }
    // A merge reloads the window: what the sync says goes to the new one.
    await this.session.shown();
    this.syncing = false;
    this.connect = null;
    if (!this.closed) {
      this.said(synced, label, before);
      await this.refresh();
      if (this.timer === undefined && !this.closed) this.timer = setInterval(() => void this.look(), LOOK_EVERY);
    }
    this.update();
  }

  private failedWith(p: Problem, label: string, login: Login | null, again: (l: Login) => void) {
    const connecting = this.connect?.step === 'connecting';
    if (p.kind === 'login-needed' || p.kind === 'login-refused') {
      const overleaf = p.host === 'git.overleaf.com';
      this.ask = {
        host: p.host,
        label,
        overleaf,
        refused: p.kind === 'login-refused' ? (overleaf ? 'Overleaf refused that token. Tokens last a year: an older one may have run out, or been deleted in Overleaf.' : `${p.host} refused that login.`) : null,
      };
      // A kept login refused, with none typed: the card says so too.
      if (p.kind === 'login-refused' && !login && !overleaf) this.ask.refused = `${p.host} refused the login kept for it. Type it again.`;
      if (login && !overleaf) this.ask.user = login.user;
      this.retry = again;
      this.showPanel++;
      this.update();
      return;
    }
    if (connecting) {
      this.connect = p.kind === 'has-files' ? { step: 'has-files', url: (this.connect as { url: string }).url, files: p.files } : { step: 'address', problem: problemText(p, label) };
      this.update();
      return;
    }
    this.failed = problemText(p, label);
    const action = p.kind === 'no-name' ? { label: 'Open Settings', run: () => this.openSettings() } : undefined;
    this.notes.push({ text: `Couldn’t sync with ${label}: ${this.failed}`, problem: true, action });
    this.update();
  }

  // The notice, and the marks for the blocks that came in.
  private said(s: Synced, label: string, before: string | null) {
    const path = this.session.getStatus().path ?? '';
    const after = this.session.savedText() ?? '';
    // The repository's folder may be named another way (/private/var for
    // /var), so the document is known by its path's end.
    const others = s.came.filter((f) => !path.endsWith(`/${f}`));
    const changes = s.before !== null && before !== null ? blockChanges(s.before, after) : [];
    const marked = changes.filter((c) => c.at !== null && c.verb !== 'removed');
    if (marked.length) this.marks = { blocks: marked.map((c) => ({ at: c.at!, came: `${c.verb === 'added' ? 'Added' : 'Changed'} on ${label}` })) };
    const came = cameText(changes, others);
    let text: string;
    if (came) text = `Synced with ${label}. Changed there: ${came}${marked.length ? ', marked in the margin' : ''}.${s.sent ? ' Yours are sent.' : ''}`;
    else if (s.sent) text = `Synced with ${label}. Your changes are sent.`;
    else text = `Synced with ${label}. Nothing new there.`;
    this.notes.push({ text, problem: false });
  }

  private snapshot(): DocSyncStatus {
    return { git: this.git, syncing: this.syncing, failed: this.failed, ask: this.ask, connect: this.connect, showPanel: this.showPanel };
  }

  private update() {
    if (this.closed) return;
    this.status = this.snapshot();
    for (const l of this.listeners) l();
  }
}
