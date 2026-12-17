// Git sync for the dev server (v0.5 step 6): each call runs the app's own
// Rust code (src-tauri/src/gitapp.rs) through a Cargo example,
// src-tauri/examples/git_cli.rs, built on first use. Everything it keeps is
// in node_modules/.cache/qutex-dev-git/: the settings, a home folder (so Git
// reads no ~/.gitconfig of this Mac, and Open from Git… puts projects in its
// Documents), and a keychain file for logins, never the login keychain.
//
// Git works only on documents inside that home folder: the checks open test
// files from this repository (which has an address) in the page, and their
// edits must never reach the real files, nor a sync reach GitHub.
//
// The checks move all of it into their own scratch folder with POST
// /__qutex/git-test {"place":…} (its home folder is place/home), and start
// afresh there with {"fresh":true}. {"github":"http://127.0.0.1:<port>"}
// points GitHub's sign-in at a stand-in (scripts/git-server.ts --github);
// without it the sign-in talks to github.com itself, so the checks never
// press Sign in with GitHub… before setting one.

import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const TAURI = join(ROOT, 'src-tauri');
const CLI = join(TAURI, 'target', 'debug', 'examples', 'git_cli');
const KEPT = join(ROOT, 'node_modules', '.cache', 'qutex-dev-git');
let place = KEPT;
let github: string | null = null;
const home = () => join(place, 'home');

const newest = (dir: string): number =>
  readdirSync(dir, { withFileTypes: true }).reduce((t, e) => Math.max(t, e.isDirectory() ? newest(join(dir, e.name)) : statSync(join(dir, e.name)).mtimeMs), 0);

// The helper, built again when the Rust is newer than it.
function built(): void {
  const sources = Math.max(newest(join(TAURI, 'src')), newest(join(TAURI, 'examples')), statSync(join(TAURI, 'Cargo.toml')).mtimeMs);
  if (existsSync(CLI) && statSync(CLI).mtimeMs >= sources) return;
  const r = spawnSync('cargo', ['build', '--example', 'git_cli'], { cwd: TAURI, stdio: ['ignore', 'ignore', 'pipe'] });
  if (r.status !== 0) throw new Error(`Couldn’t build the Git helper: ${r.stderr.toString().slice(-2000)}`);
}

function folders() {
  for (const d of [join(place, 'settings'), join(place, 'scratch'), join(home(), 'Documents')]) mkdirSync(d, { recursive: true });
}

let running: ChildProcess | null = null;
let got: unknown = null;

// One call: the request on the helper's stdin, its answer from the last
// line out; lines before it are a clone's progress.
const inHome = (path: unknown) => typeof path === 'string' && path.startsWith(home() + '/');

export function call(req: Record<string, unknown>): Promise<unknown> {
  if (req.call === 'stop') {
    running?.stdin?.write('stop\n');
    got = null; // the next sign-in mustn't show this one's code while its helper starts
    return Promise.resolve({ ok: null });
  }
  if (req.call === 'clone' && !inHome(req.into)) return Promise.resolve({ problem: { kind: 'not-here', why: 'The dev server puts projects only in its own home folder.' } });
  if ('path' in req && !inHome(req.path)) {
    if (req.call === 'sync' || req.call === 'connect') return Promise.resolve({ problem: { kind: 'not-here', why: 'The dev server syncs only documents in its own home folder.' } });
    return Promise.resolve({ ok: null }); // as for a document in no Git folder
  }
  built();
  folders();
  return new Promise((resolve, reject) => {
    const child = spawn(CLI, [], {
      env: {
        PATH: process.env.PATH,
        HOME: home(),
        QUTEX_GIT_SETTINGS: join(place, 'settings'),
        QUTEX_GIT_HOME: home(),
        QUTEX_GIT_SCRATCH: join(place, 'scratch'),
        QUTEX_KEYCHAIN: join(place, 'logins.keychain-db'),
        ...(github ? { QUTEX_GITHUB: github } : {}),
      },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    if (req.call === 'clone' || req.call === 'github-sign-in') {
      running = child;
      got = null;
    }
    let out = '';
    let last: unknown = null;
    child.stdout!.on('data', (b: Buffer) => {
      out += b.toString();
      let at: number;
      while ((at = out.indexOf('\n')) >= 0) {
        const line = out.slice(0, at);
        out = out.slice(at + 1);
        if (!line.trim()) continue;
        const v = JSON.parse(line) as { got?: unknown };
        if (v.got) got = v.got;
        else last = v;
      }
    });
    child.on('error', reject);
    child.on('close', () => {
      if (running === child) {
        running = null;
        got = null; // a later call's progress mustn't start from this one's
      }
      if (last) resolve(last);
      else reject(new Error('The Git helper gave no answer.'));
    });
    child.stdin!.write(JSON.stringify(req) + '\n');
  });
}

export const progress = () => got;

// The document's text, moved between the in-memory disk and the real file
// (src/git/api.ts): .tex files only, by full path.
export function file(r: { path: string; text?: string }): { text: string | null } | null {
  if (!r.path.startsWith('/') || !r.path.endsWith('.tex')) throw new Error('Only a .tex, by its full path.');
  if (!inHome(r.path)) return typeof r.text === 'string' ? null : { text: null };
  if (typeof r.text === 'string') {
    writeFileSync(r.path, r.text);
    return null;
  }
  return { text: existsSync(r.path) ? readFileSync(r.path, 'utf8') : null };
}

// For the checks: everything kept in another folder (back to the usual one
// with none), made afresh there if asked.
export function test(r: { place?: string; fresh?: boolean; github?: string | null }): null {
  place = r.place ?? KEPT;
  if (r.github !== undefined) github = r.github;
  if (r.fresh) {
    rmSync(join(place, 'settings'), { recursive: true, force: true });
    rmSync(join(place, 'logins.keychain-db'), { force: true });
  }
  folders();
  return null;
}
