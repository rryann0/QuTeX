// Git sync (v0.5 step 6): the calls the window makes, to the app's back end
// (src-tauri/src/gitapp.rs) or, in a plain browser, to the dev server, which
// runs the same Rust code (scripts/dev-git.ts). A failed call rejects with a
// Problem the window puts in words (problemText).
//
// In a plain browser the documents live on the in-memory disk (fake.ts),
// and Git on the real one: each call that reads a document first writes its
// text to the real file, and a call that may change it puts the real file's
// text back on the in-memory disk, where the session sees it as a reload.

import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import type { Fake } from '../file/fake.ts';
import type { Touch } from './merge.ts';

export interface DocGit {
  root: string; // the repository's folder
  url: string | null; // the address it syncs with; null: a Git folder with no remote
  branch: string | null;
  changed: boolean; // changes here not sent
  incoming: boolean; // changes there (as last looked) not brought in
  synced: number | null; // when QuTeX last synced it; null: never from here
  merging: boolean; // a merge waits for versions to be picked (part b)
}

export interface Synced {
  came: string[]; // files the merge changed, from the repository's folder
  before: string | null; // the document's text before, when the merge changed it
  sent: boolean;
  clash?: boolean; // the window's own: the merge waits for picks (docSync.ts)
  merged?: boolean; // the window's own: the picks were sent
}

// A merge waiting for versions to be picked (part b; src-tauri/src/git.rs).
export interface Side {
  text: string | null; // null: not text (an image)
  size: number;
}
export interface ClashFile {
  path: string; // from the repository's folder
  base: Side | null; // where the two sides parted; null where the file isn't
  ours: Side | null;
  theirs: Side | null;
  now: Side | null; // in the folder now
  history: Touch[]; // the commits there that changed it, newest first
  shown: string | null; // their version of a file that isn't text, where it can be shown
}
export interface ClashData {
  root: string;
  theirs: string; // the commit there
  files: ClashFile[];
  came: string[]; // the other files the merge changed
  picks: string | null; // the record kept with keepPicks; null before the first
}

export interface Got {
  objects: number;
  total: number;
  bytes: number;
}

export interface Login {
  user: string;
  secret: string;
}

export interface WhoAndLogins {
  name: string;
  email: string;
  gitName: string | null; // Git's own, from ~/.gitconfig
  gitEmail: string | null;
  logins: { host: string; user: string }[];
  github: { login: string; noreply: string } | null; // signed in with GitHub (part c)
  githubReady: boolean; // this copy can sign in with GitHub
}

// GitHub (part c; src-tauri/src/github.rs).
export interface GithubCode {
  code: string; // to type on GitHub's page
  page: string;
}
export interface GithubUser {
  login: string;
  id: number;
}
export interface GithubRepo {
  name: string; // owner/name
  private: boolean;
  updated: string; // as GitHub writes it: 2026-12-17T09:30:00Z
  url: string; // its Git address
}

export type Problem =
  | { kind: 'login-needed'; host: string }
  | { kind: 'login-refused'; host: string }
  | { kind: 'unreachable'; host: string; why: string }
  | { kind: 'not-found'; host: string }
  | { kind: 'clash'; files: string[] }
  | { kind: 'in-the-way'; files: string[] }
  | { kind: 'has-files'; files: string[] }
  | { kind: 'no-name' }
  | { kind: 'not-here'; why: string }
  | { kind: 'stopped' }
  | { kind: 'other'; message: string };

export interface GitApi {
  state(path: string, files: string[]): Promise<DocGit | null>;
  look(path: string, files: string[]): Promise<DocGit | null>; // fetches with the logins kept; never asks
  headText(path: string): Promise<string | null>;
  sync(path: string, files: string[], message: string, label: string, login: Login | null, resolved?: boolean): Promise<Synced>;
  clash(path: string): Promise<ClashData | null>;
  writeFile(path: string, rel: string, text: string | null): Promise<void>; // a picked version; null deletes the file
  take(path: string, rel: string, side: 'ours' | 'theirs'): Promise<void>; // a file taken whole from one side
  keepPicks(path: string, picks: string): Promise<void>;
  connect(path: string, url: string, files: string[], message: string, label: string, beside: boolean, login: Login | null): Promise<Synced>;
  clone(url: string, into: string, login: Login | null, got: (g: Got) => void): Promise<string[]>; // the documents in it
  stop(): Promise<void>;
  settings(): Promise<WhoAndLogins>;
  setWho(name: string, email: string): Promise<void>;
  forget(host: string): Promise<void>;
  documentsFolder(): Promise<string>;
  openPage(url: string): void;
  pickFolder(start: string): Promise<string | null>; // Open from Git…'s Choose…
  copy(text: string): Promise<void>; // onto the pasteboard
  // GitHub (part c). stop() ends a sign-in's wait.
  signIn(code: (c: GithubCode) => void): Promise<GithubUser>;
  signOut(): Promise<void>;
  repos(): Promise<GithubRepo[]>;
  put(path: string, name: string, isPrivate: boolean, files: string[], message: string, label: string, login: Login | null): Promise<Synced>;
}

const KINDS = new Set(['login-needed', 'login-refused', 'unreachable', 'not-found', 'clash', 'in-the-way', 'has-files', 'no-name', 'not-here', 'stopped', 'other']);

// A rejected call's reason as a Problem.
export function asProblem(e: unknown): Problem {
  if (e && typeof e === 'object' && KINDS.has((e as { kind?: string }).kind ?? '')) return e as Problem;
  return { kind: 'other', message: String(e).replace(/^Error: /, '') };
}

export const tauriGit: GitApi = {
  state: (path, files) => invoke('git_state', { path, files }),
  look: (path, files) => invoke('git_look', { path, files }),
  headText: (path) => invoke('git_head_text', { path }),
  sync: (path, files, message, label, login, resolved = false) => invoke('git_sync', { path, files, message, label, resolved, login }),
  clash: (path) => invoke('git_clash', { path }),
  writeFile: (path, rel, text) => invoke('git_write_file', { path, rel, text }),
  take: (path, rel, side) => invoke('git_take', { path, rel, side }),
  keepPicks: (path, picks) => invoke('git_keep_picks', { path, picks }),
  connect: (path, url, files, message, label, beside, login) => invoke('git_connect', { path, url, files, message, label, beside, login }),
  clone: (url, into, login, got) => {
    const channel = new Channel<Got>();
    channel.onmessage = got;
    return invoke('git_clone', { url, into, login, got: channel });
  },
  stop: () => invoke('git_stop'),
  settings: () => invoke('git_settings'),
  setWho: (name, email) => invoke('set_git_who', { name, email }),
  forget: (host) => invoke('git_forget', { host }),
  documentsFolder: () => invoke('git_documents_folder'),
  openPage: (url) => void invoke('open_web_page', { url }).catch(() => {}),
  pickFolder: async (start) => {
    const path = await open({ directory: true, multiple: false, title: 'Choose where to put the project', defaultPath: start });
    return typeof path === 'string' ? path : null;
  },
  copy: (text) => invoke('copy_text', { text }),
  signIn: (code) => {
    const channel = new Channel<GithubCode>();
    channel.onmessage = code;
    return invoke('github_sign_in', { code: channel });
  },
  signOut: () => invoke('github_sign_out'),
  repos: () => invoke('github_repos'),
  put: (path, name, isPrivate, files, message, label, login) => invoke('github_put', { path, name, private: isPrivate, files, message, label, login }),
};

// ---- In a plain browser ---------------------------------------------------------

let fake: Fake | null = null;
export const setFakeDisk = (f: Fake) => void (fake = f);

// Pages opened, and text copied, in a plain browser; the checks read these.
export const devPages: string[] = [];
export const devCopied: string[] = [];

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch('/__qutex/git', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw asProblem(await res.text());
  const answer = (await res.json()) as { ok?: T; problem?: Problem };
  if (answer.problem) throw answer.problem;
  return answer.ok as T;
}

// The in-memory files in the document's folder: its own and those it brings in.
const beside = (path: string) => (fake ? [...fake.files.keys()].filter((p) => p.startsWith(path.slice(0, path.lastIndexOf('/') + 1))) : []);

// Their texts from the in-memory disk onto the real one.
async function toDisk(path: string) {
  for (const p of beside(path)) await fetch('/__qutex/git-file', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: p, text: fake!.files.get(p)!.text }) });
}

// The real files' texts onto the in-memory disk, where they differ.
async function fromDisk(path: string) {
  for (const p of new Set([path, ...beside(path)])) {
    const res = await fetch('/__qutex/git-file', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: p }) });
    if (!res.ok || !fake) return;
    const { text } = (await res.json()) as { text: string | null };
    if (text !== null && fake.files.get(p)?.text !== text) fake.put(p, text);
  }
}

// The files on the in-memory disk at `rel` from some folder, from the real one.
async function fromDiskEnding(rel: string) {
  for (const p of fake ? [...fake.files.keys()] : []) if (p.endsWith(`/${rel}`)) await fromDisk(p);
}

// The calls on a document, one at a time with their moves between the
// disks: a state asked after a save mustn't put the text from before a
// merge back on the real disk while Sync runs (the app's own Rust takes
// them one at a time too).
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const done = queue.then(job, job);
  queue = done.catch(() => undefined);
  return done;
}

export const devGit: GitApi = {
  state: (path, files) => inTurn(async () => (await toDisk(path), call({ call: 'state', path, files }))),
  look: (path, files) => inTurn(async () => (await toDisk(path), call({ call: 'look', path, files }))),
  headText: (path) => inTurn(() => call({ call: 'head-text', path })),
  sync: (path, files, message, label, login, resolved = false) =>
    inTurn(async () => {
      await toDisk(path);
      try {
        return await call<Synced>({ call: 'sync', path, files, message, label, login, resolved });
      } finally {
        await fromDisk(path);
      }
    }),
  clash: (path) => inTurn(async () => (await toDisk(path), call<ClashData | null>({ call: 'clash', path }))),
  // A file written or taken: onto the in-memory disk too, if it is there.
  writeFile: (path, rel, text) => inTurn(async () => (await call({ call: 'write-file', path, rel, text }), await fromDiskEnding(rel))),
  take: (path, rel, side) => inTurn(async () => (await call({ call: 'take', path, rel, side }), await fromDiskEnding(rel))),
  keepPicks: (path, picks) => inTurn(() => call({ call: 'keep-picks', path, picks })),
  connect: (path, url, files, message, label, beside, login) =>
    inTurn(async () => {
      await toDisk(path);
      try {
        return await call<Synced>({ call: 'connect', path, url, files, message, label, beside, login });
      } finally {
        await fromDisk(path);
      }
    }),
  clone: async (url, into, login, got) => {
    const done = hearGot(got);
    try {
      const docs = await call<string[]>({ call: 'clone', url, into, login });
      for (const d of docs) await fromDisk(d);
      return docs;
    } finally {
      done();
    }
  },
  stop: () => call({ call: 'stop' }),
  settings: () => call({ call: 'settings' }),
  setWho: (name, email) => call({ call: 'set-who', name, email }),
  forget: (host) => call({ call: 'forget', host }),
  documentsFolder: () => call({ call: 'documents-folder' }),
  openPage: (url) => void devPages.push(url),
  pickFolder: async () => {
    fake?.asked.push('Choose a folder');
    return fake?.answers.shift() || null;
  },
  copy: async (text) => void devCopied.push(text),
  signIn: async (code) => {
    let said = '';
    const done = hearGot<GithubCode>((c) => c.code !== said && ((said = c.code), code(c)));
    try {
      return await call<GithubUser>({ call: 'github-sign-in' });
    } finally {
      done();
    }
  },
  signOut: () => call({ call: 'github-sign-out' }),
  repos: () => call({ call: 'github-repos' }),
  put: (path, name, isPrivate, files, message, label, login) =>
    inTurn(async () => {
      await toDisk(path);
      try {
        return await call<Synced>({ call: 'github-put', path, name, private: isPrivate, files, message, label, login });
      } finally {
        await fromDisk(path);
      }
    }),
};

// What the running call has said so far (a clone's progress, a sign-in's
// code): the dev server keeps the last, asked every 100 ms until `done()`.
function hearGot<T = Got>(heard: (g: T) => void): () => void {
  let done = false;
  void (async () => {
    while (!done) {
      const res = await fetch('/__qutex/git-got').catch(() => null);
      const g = res?.ok ? ((await res.json()) as T | null) : null;
      if (g && !done) heard(g);
      await new Promise((r) => setTimeout(r, 100));
    }
  })();
  return () => void (done = true);
}

export const git: GitApi = isTauri() ? tauriGit : devGit;
