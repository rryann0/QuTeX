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

export interface DocGit {
  root: string; // the repository's folder
  url: string | null; // the address it syncs with; null: a Git folder with no remote
  branch: string | null;
  changed: boolean; // changes here not sent
  incoming: boolean; // changes there (as last looked) not brought in
  synced: number | null; // when QuTeX last synced it; null: never from here
}

export interface Synced {
  came: string[]; // files the merge changed, from the repository's folder
  before: string | null; // the document's text before, when the merge changed it
  sent: boolean;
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
  sync(path: string, files: string[], message: string, label: string, login: Login | null): Promise<Synced>;
  connect(path: string, url: string, files: string[], message: string, label: string, beside: boolean, login: Login | null): Promise<Synced>;
  clone(url: string, into: string, login: Login | null, got: (g: Got) => void): Promise<string[]>; // the documents in it
  stop(): Promise<void>;
  settings(): Promise<WhoAndLogins>;
  setWho(name: string, email: string): Promise<void>;
  forget(host: string): Promise<void>;
  documentsFolder(): Promise<string>;
  openPage(url: string): void;
  pickFolder(start: string): Promise<string | null>; // Open from Git…'s Choose…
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
  sync: (path, files, message, label, login) => invoke('git_sync', { path, files, message, label, login }),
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
};

// ---- In a plain browser ---------------------------------------------------------

let fake: Fake | null = null;
export const setFakeDisk = (f: Fake) => void (fake = f);

// Pages opened in a plain browser; the checks read this.
export const devPages: string[] = [];

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch('/__qutex/git', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw asProblem(await res.text());
  const answer = (await res.json()) as { ok?: T; problem?: Problem };
  if (answer.problem) throw answer.problem;
  return answer.ok as T;
}

// The document's text from the in-memory disk onto the real one.
async function toDisk(path: string) {
  const f = fake?.files.get(path);
  if (f) await fetch('/__qutex/git-file', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path, text: f.text }) });
}

// The real file's text onto the in-memory disk, when it differs.
async function fromDisk(path: string) {
  const res = await fetch('/__qutex/git-file', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path }) });
  if (!res.ok || !fake) return;
  const { text } = (await res.json()) as { text: string | null };
  if (text !== null && fake.files.get(path)?.text !== text) fake.put(path, text);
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
  sync: (path, files, message, label, login) =>
    inTurn(async () => {
      await toDisk(path);
      try {
        return await call<Synced>({ call: 'sync', path, files, message, label, login });
      } finally {
        await fromDisk(path);
      }
    }),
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
    // The dev server keeps how far the clone has come; asked every 100 ms.
    let done = false;
    const ask = async () => {
      while (!done) {
        const res = await fetch('/__qutex/git-got').catch(() => null);
        const g = res?.ok ? ((await res.json()) as Got | null) : null;
        if (g && !done) got(g);
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    void ask();
    try {
      const docs = await call<string[]>({ call: 'clone', url, into, login });
      for (const d of docs) await fromDisk(d);
      return docs;
    } finally {
      done = true;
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
};

export const git: GitApi = isTauri() ? tauriGit : devGit;
