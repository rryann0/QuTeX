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
// - A merge whose changes clash (part b) waits in Git's own merge state.
//   The files are merged again here (merge.ts), block by block for a .tex,
//   and written with their changes that don't clash in. What's left is a
//   Pick: on the page for the document's blocks, in the Document panel's
//   Sync part for its preamble and for other files, under its figure for a
//   picture. Each pick is kept in a record beside Git's merge state, so a
//   window closed meanwhile shows the rest again. Once every version is
//   picked, Sync makes the merge commit and sends it.

import type { Session } from '../file/session.ts';
import { NOT_SAVED } from '../file/session.ts';
import { fileName } from '../file/backend.ts';
import { asProblem } from './api.ts';
import type { DocGit, GitApi, Login, Problem, Synced } from './api.ts';
import { blockChanges, cameText, commitMessage, startMessage } from './changes.ts';
import { applyPick, changedBy, mergeFile } from './merge.ts';
import type { Choice, Part } from './merge.ts';
import { readAll, unpack } from '../latex/inputs.ts';
import { counted } from './status.ts';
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

// What Sync with a Git address… is showing, or Put on GitHub… (part c).
export type ConnectView =
  | { step: 'address'; problem: string | null }
  | { step: 'has-files'; url: string; files: string[] }
  | { step: 'connecting'; url: string }
  | { step: 'put'; problem: string | null }
  | { step: 'putting' };

// Something to pick in a merge waiting (part b).
export interface Pick {
  id: string; // from the file and its versions, the same each time the merge is read
  file: string; // from the repository's folder
  part: Part; // for a file that isn't text, its kind (yours and theirs empty)
  // Where it shows: on the page (the document's blocks), the Document
  // panel's Sync part (the preamble, other files), or under its figure.
  place: 'page' | 'preamble' | 'card' | 'figure';
  // A file that isn't text: each side's, from the document's folder, and
  // its size in bytes.
  picture: { ours: string | null; theirs: string | null; oursSize: number | null; theirsSize: number | null } | null;
  figure: string | null; // for a picture under its figure: the path the figure names
  by: { who: string; when: number } | null; // the commit there that made it so
  picked: Choice | null;
}

type Picker = (p: Pick, choice: Choice) => boolean;

export interface Picking {
  label: string; // the other side: "Overleaf"
  items: Pick[];
}

export interface DocSyncStatus {
  git: DocGit | null; // null: not in a Git folder, or not asked yet
  syncing: boolean;
  failed: string | null; // why the last sync failed, until the next one
  ask: LoginAsk | null; // the login card, in the Document panel's Sync part
  connect: ConnectView | null; // Sync with a Git address…'s card
  // Bumped when a sync wants the Document panel opened at its Sync part
  // (a login asked for).
  showPanel: number;
  picking: Picking | null; // a merge waiting for versions to be picked
  showPick: number; // bumped by "Show it": a pick comes into view
  showPickId: string | null; // that pick; null for the first one waiting
  showNext: boolean; // with no id: the one after the pick shown last
  touched: number; // bumped when files beside the document changed (a pick)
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
  private picking: Picking | null = null;
  private showPick = 0;
  private showPickId: string | null = null;
  private showNext = false;
  private touched = 0;
  private texts = new Map<string, string>(); // other files' text as picks leave it
  // The window's own (setPickers): a pick on the page, or in the preamble.
  // False when its text in place isn't there any more.
  private onPage: Picker = () => false;
  private onPreamble: Picker = () => false;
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
    if (this.picking) {
      const left = this.picking.items.filter((p) => !p.picked);
      return left.length ? { state: 'clash', remote, kinds: left.map((p) => p.part.count) } : { state: 'picked', remote };
    }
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
    const picking = this.picking;
    if (picking && picking.items.some((p) => !p.picked)) return;
    return this.run(label, login, (l) => void this.sync(l), async (path, text) => {
      if (picking) {
        const done = await this.api.sync(path, docFiles(path, text), `Merged the changes from ${picking.label}`, label, login, true);
        this.picking = null;
        this.texts.clear();
        return { ...done, merged: true };
      }
      const head = await this.api.headText(path);
      const message = head === null ? startMessage(fileName(path)) : commitMessage(blockChanges(head, text));
      try {
        return await this.api.sync(path, docFiles(path, text), message, label, login);
      } catch (e) {
        // A clash: the merge waits for picks, the files merged again here.
        if (asProblem(e).kind !== 'clash' || !(await this.openClash(path, label))) throw e;
        return { came: [], before: text, sent: false, clash: true };
      }
    });
  }

  // A pick (a button on the page, in the Document panel or under a figure).
  async pick(id: string, choice: Choice): Promise<void> {
    const item = this.picking?.items.find((p) => p.id === id);
    const path = this.session.getStatus().path;
    if (!item || item.picked || path === null || this.syncing) return;
    let applied = true;
    try {
      if (item.place === 'page') applied = this.onPage(item, choice);
      else if (item.place === 'preamble') applied = this.onPreamble(item, choice);
      else if (item.picture) {
        if (choice === 'theirs' || choice === 'yours') await this.api.take(path, item.file, choice === 'theirs' ? 'theirs' : 'ours');
        else if (choice === 'delete') await this.api.writeFile(path, item.file, null);
      } else applied = await this.pickInFile(path, item, choice);
    } catch (e) {
      this.notes.push({ text: `Couldn’t put that version in: ${problemText(asProblem(e), this.picking?.label ?? '')}`, problem: true });
      this.update();
      return;
    }
    if (!applied) this.notes.push({ text: `${capital(item.part.what)} was changed here since, so it stays as it is now.`, problem: false });
    item.picked = applied ? choice : 'yours';
    this.touched++;
    await this.api.keepPicks(path, JSON.stringify(Object.fromEntries(this.picking!.items.filter((p) => p.picked).map((p) => [p.id, p.picked])))).catch(() => {});
    this.update();
  }

  // The window's pickers, for as long as it shows the document; gives what
  // takes them away again.
  setPickers(page: Picker, preamble: Picker): () => void {
    this.onPage = page;
    this.onPreamble = preamble;
    return () => {
      if (this.onPage !== page) return;
      this.onPage = () => false;
      this.onPreamble = () => false;
    };
  }

  // "Show it": a pick comes into view (`id`), or the first one waiting.
  showFirst(id: string | null = null) {
    this.showPickId = id;
    this.showNext = false;
    this.showPick++;
    this.update();
  }

  // The status bar's "Pick a version…": the next one waiting after the one
  // shown last, in reading order.
  showNextOne() {
    this.showPickId = null;
    this.showNext = true;
    this.showPick++;
    this.update();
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

  // Put on GitHub…: a new repository of the person's (src-tauri/src/github.rs),
  // then a sync with it, as Sync with a Git address… does.
  putOnGithub(name: string, isPrivate: boolean): Promise<void> {
    if (this.syncing) return Promise.resolve();
    this.connect = { step: 'putting' };
    // shortcut: a login typed in the card after GitHub refused the sign-in's token isn't used; Put again after signing in again.
    return this.run('GitHub', null, () => void this.putOnGithub(name, isPrivate), async (path, text) => {
      const head = await this.api.headText(path);
      const message = head === null ? startMessage(fileName(path)) : commitMessage(blockChanges(head, text));
      return this.api.put(path, name, isPrivate, docFiles(path, text), message, 'GitHub');
    });
  }

  // What Put on GitHub… sends, as its card says it.
  sends(): string {
    const { path, name } = this.session.getStatus();
    const text = this.session.savedText();
    return path && text && docFiles(path, text).length > 1 ? `${name} and the files it uses` : name;
  }

  openPut() {
    this.connect = { step: 'put', problem: null };
    this.update();
  }

  openConnect() {
    this.connect = { step: 'address', problem: null };
    this.update();
  }

  // The card back from Connecting… or Putting…, with what went wrong.
  private cardBack(problem: string | null) {
    if (this.connect?.step === 'connecting') this.connect = { step: 'address', problem };
    if (this.connect?.step === 'putting') this.connect = { step: 'put', problem };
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
    this.cardBack(null);
    this.update();
  }

  // ---- Inside -------------------------------------------------------------------

  private async start() {
    await this.refresh();
    // A merge left waiting (the window closed before every pick): shown again.
    if (this.git?.merging && this.git.url && !this.closed) {
      const label = remoteOf(this.git.url).label;
      await this.session.withFile((path) => this.openClash(path, label)).catch(() => false);
      this.update();
    }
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
        this.cardBack(null);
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
    if (!this.closed && synced.clash) {
      this.clashSaid(label, before);
      await this.refresh();
    } else if (!this.closed) {
      this.said(synced, label, before);
      await this.refresh();
      if (this.timer === undefined && !this.closed) this.timer = setInterval(() => void this.look(), LOOK_EVERY);
    }
    this.update();
  }

  private failedWith(p: Problem, label: string, login: Login | null, again: (l: Login) => void) {
    const connecting = this.connect?.step === 'connecting' || this.connect?.step === 'putting';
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
      if (p.kind === 'has-files' && this.connect?.step === 'connecting') this.connect = { step: 'has-files', url: this.connect.url, files: p.files };
      else this.cardBack(p.kind === 'unreachable' && this.connect?.step === 'putting' ? 'QuTeX couldn’t reach GitHub. Put it on GitHub once you’re online.' : problemText(p, label));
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
    if (s.merged) text = `Synced with ${label}. The versions you picked are sent${came ? `, and more came in: ${came}` : ''}.`;
    else if (came) text = `Synced with ${label}. Changed there: ${came}${marked.length ? ', marked in the margin' : ''}.${s.sent ? ' Yours are sent.' : ''}`;
    else if (s.sent) text = `Synced with ${label}. Your changes are sent.`;
    else text = `Synced with ${label}. Nothing new there.`;
    this.notes.push({ text, problem: false });
  }

  // A clash: what came in that didn't clash is tagged, and a notice says
  // what waits.
  private clashSaid(label: string, before: string | null) {
    const after = this.session.savedText() ?? '';
    const changes = before !== null ? blockChanges(before, after) : [];
    const marked = changes.filter((c) => c.at !== null && c.verb !== 'removed');
    if (marked.length) this.marks = { blocks: marked.map((c) => ({ at: c.at!, came: `${c.verb === 'added' ? 'Added' : 'Changed'} on ${label}` })) };
    const left = this.picking?.items.filter((p) => !p.picked) ?? [];
    const what = counted(left.map((p) => p.part.count));
    const was = left.length === 1 ? 'was' : 'were';
    this.notes.push({
      text: `${capital(what.replace(/^1 /, 'A '))} ${was} changed both here and on ${label}. Their other changes are in. Pick the version to keep, and Sync sends the result.`,
      problem: false,
      action: { label: 'Show it', run: () => this.showFirst() },
    });
  }

  // The merge waiting, read from Git and merged again here: the files
  // written with what doesn't clash (the first time, before any pick), and
  // a Pick for each part left. False when no merge waits.
  private async openClash(path: string, label: string): Promise<boolean> {
    const c = await this.api.clash(path);
    if (!c) return false;
    const picked: Record<string, Choice> = c.picks ? safeRecord(c.picks) : {};
    const docRel = relTo(c.root, path);
    const docDir = docRel?.includes('/') ? docRel.slice(0, docRel.lastIndexOf('/')) : '';
    const fromDoc = (rel: string) => '../'.repeat(docDir ? docDir.split('/').length : 0) + rel;
    const items: Pick[] = [];
    this.texts.clear();
    for (const f of c.files) {
      const isDoc = docRel === f.path;
      const textual = [f.base, f.ours, f.theirs].every((side) => side === null || side.text !== null);
      if (textual) {
        const merged = mergeFile(f.path, f.base?.text ?? null, f.ours?.text ?? null, f.theirs?.text ?? null);
        if (c.picks === null && (f.now?.text ?? null) !== merged.text) await this.api.writeFile(path, f.path, merged.text);
        this.texts.set(f.path, c.picks === null ? merged.text : (f.now?.text ?? ''));
        for (const part of merged.parts) {
          const id = idOf(f.path, part);
          const place = isDoc && part.region === 'blocks' ? 'page' : isDoc && part.region === 'preamble' ? 'preamble' : 'card';
          items.push({ id, file: f.path, part, place, picture: null, figure: null, by: changedBy(f.history, part), picked: picked[id] ?? null });
        }
      } else {
        // A picture, or another file that isn't text: taken whole.
        const kind = !f.ours ? 'deleted-here' : !f.theirs ? 'deleted-there' : 'changed';
        if (c.picks === null && kind === 'deleted-here') await this.api.take(path, f.path, 'theirs');
        const picture = /\.(png|jpe?g|pdf)$/i.test(f.path);
        const part: Part = { kind, yours: '', theirs: '', base: '', at: 0, region: 'whole', what: f.path, count: picture ? 'picture' : 'file' };
        const id = idOf(f.path, part, `${f.ours?.size ?? '-'}:${f.theirs?.size ?? '-'}:${c.theirs}`);
        const shown = f.shown && f.shown.startsWith(`${c.root}/`) ? f.shown.slice(c.root.length + 1) : null;
        const figure = picture && kind === 'changed' ? figureUses(this.session.savedText() ?? '', docDir, f.path) : null;
        items.push({
          id,
          file: f.path,
          part,
          place: figure ? 'figure' : 'card',
          picture: { ours: f.ours ? fromDoc(f.path) : null, theirs: shown ? fromDoc(shown) : null, oursSize: f.ours?.size ?? null, theirsSize: f.theirs?.size ?? null },
          figure,
          by: f.history[0] ? { who: f.history[0].who, when: f.history[0].when } : null,
          picked: picked[id] ?? null,
        });
      }
    }
    if (c.picks === null) await this.api.keepPicks(path, '{}');
    this.picking = { label, items };
    this.touched++;
    return true;
  }

  // A pick in a file other than the document (or the text after its last
  // block), by its text.
  private async pickInFile(path: string, item: Pick, choice: Choice): Promise<boolean> {
    const docRel = this.git ? relTo(this.git.root, path) : null;
    const isDoc = docRel === item.file;
    // A file the page shows with the document is this window's to save too.
    const saved = unpack(this.session.savedText() ?? '');
    const folder = docRel?.slice(0, docRel.lastIndexOf('/') + 1) ?? '';
    const shown = saved.files.find((f) => folder + f.path === item.file);
    const text = isDoc ? saved.main : (shown?.text ?? this.texts.get(item.file) ?? '');
    const next = applyPick(text, item.part, choice);
    if (next === null) return false;
    const gone = item.part.region === 'whole' && choice === 'delete';
    if (isDoc || shown) await this.session.withFile((p) => this.api.writeFile(p, item.file, gone ? null : next));
    else await this.api.writeFile(path, item.file, gone ? null : next);
    this.texts.set(item.file, next);
    return true;
  }

  private snapshot(): DocSyncStatus {
    return {
      git: this.git,
      syncing: this.syncing,
      failed: this.failed,
      ask: this.ask,
      connect: this.connect,
      showPanel: this.showPanel,
      picking: this.picking && { ...this.picking, items: this.picking.items.map((p) => ({ ...p })) },
      showPick: this.showPick,
      showPickId: this.showPickId,
      showNext: this.showNext,
      touched: this.touched,
    };
  }

  private update() {
    if (this.closed) return;
    this.status = this.snapshot();
    for (const l of this.listeners) l();
  }
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// A pick's name, the same each time the merge is read: from its file, its
// kind and its versions (FNV-1a).
function idOf(file: string, p: Part, more = ''): string {
  let h = 0x811c9dc5;
  for (const ch of [file, p.kind, p.region, p.yours, p.theirs, more].join('\u0000')) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `p${h.toString(36)}`;
}

function safeRecord(json: string): Record<string, Choice> {
  try {
    const r = JSON.parse(json) as unknown;
    return r && typeof r === 'object' ? (r as Record<string, Choice>) : {};
  } catch {
    return {};
  }
}

// `path` from the repository's folder, which may be named another way
// (/private/var for /var); null when it isn't inside.
export function relTo(root: string, path: string): string | null {
  for (const r of [root, root.replace(/^\/private(?=\/)/, '')]) if (path.startsWith(`${r}/`)) return path.slice(r.length + 1);
  if (`/private${path}`.startsWith(`${root}/`)) return `/private${path}`.slice(root.length + 1);
  return null;
}

// The path a figure of the document names for the file `rel` (from the
// repository's folder), read from the document's folder `dir`; null when
// no figure shows it.
function figureUses(text: string, dir: string, rel: string): string | null {
  if (!text) return null;
  const norm = (p: string) => {
    const out: string[] = [];
    for (const seg of p.split('/')) {
      if (seg === '..') out.pop();
      else if (seg && seg !== '.') out.push(seg);
    }
    return out.join('/');
  };
  for (const b of readAll(text).blocks) {
    if (b.kind !== 'image') continue;
    const at = norm(dir ? `${dir}/${b.path}` : b.path);
    if (rel === at || rel.startsWith(`${at}.`)) return b.path;
  }
  return null;
}
