// For the checks in scripts/: QuTeX's own Python as the app's back end gets
// it (src-tauri/src/ownpython.rs): the same list (src-tauri/python/own.json),
// fetched with macOS's curl, each file checked by its SHA-256, unpacked with
// tar and unzip, trimmed the same way and set up once by drawing a sphere.
// Never part of the app.
//
// The files fetched are kept in node_modules/.cache/qutex-own-python/, so
// they come from the internet once; each dev server keeps its own Python in a
// temporary folder of its own, taken away when the server stops. For the
// checks, the next download can fail as with no internet (`offline`), or come
// slowly from those kept files (`slow`, about 4 MB a second), so each state
// can be seen; the one downloaded can be made as if from an older list
// (`older`), and the start's update run again (`started`).

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Download {
  file: string;
  url: string;
  size: number;
  sha256: string;
}
interface Manifest {
  python: Download & { version: string };
  wheels: (Download & { name: string; version: string })[];
  trim: string[];
  size: number;
  disk: number;
}

const SCRIPTS = join(import.meta.dirname, '..', 'src-tauri', 'python');
const M: Manifest = JSON.parse(readFileSync(join(SCRIPTS, 'own.json'), 'utf8'));
const KEPT = join(import.meta.dirname, '..', 'node_modules', '.cache', 'qutex-own-python');
const [major, minor] = M.python.version.split('.');
const LIB = `lib/python${major}.${minor}`;
export const TREE_MARK = 'qutex-own.txt';
const WHOLE = 'qutex-own.json';
const STOPPED = 'stopped';
const NO_NET = 'there is no internet connection, or the server couldn’t be reached';

let data: string | null = null;
function dataDir(): string {
  if (!data) {
    data = mkdtempSync(join(tmpdir(), 'qutex-dev-own-'));
    const made = data;
    process.on('exit', () => rmSync(made, { recursive: true, force: true }));
  }
  return data;
}
const root = () => join(dataDir(), 'python');
const staging = () => join(dataDir(), 'python.part');
const aside = () => join(dataDir(), 'python.old');
export const program = () => join(root(), 'python/bin/python3');

export const test = { offline: false, slow: false };

type Phase = 'idle' | 'downloading' | 'setting-up' | 'failed';
let phase: Phase = 'idle';
let got = 0;
let problem: string | null = null;
let updating = false;
let updateProblem: string | null = null;
let stop = false;
const children = new Set<ChildProcess>();

interface Whole {
  python: string;
  qiskit: string;
  matplotlib: string;
  disk: number;
  list?: string; // as ownpython.rs's `list_id`; none in one made before updates
}
function whole(): Whole | null {
  if (!existsSync(program())) return null;
  try {
    return JSON.parse(readFileSync(join(root(), WHOLE), 'utf8')) as Whole;
  } catch {
    return null;
  }
}

const qiskit = M.wheels.find((w) => w.name === 'qiskit')?.version ?? '';
const LIST = createHash('sha256')
  .update([M.python, ...M.wheels].map((d) => `${d.sha256}\n`).join(''))
  .digest('hex');
const current = (w: Whole) => (w.list ? w.list === LIST : w.python === M.python.version && w.qiskit === qiskit);

// As ownpython.rs's `own`: what the page is told.
export function own() {
  const base = { state: 'absent', got: 0, size: M.size, disk: M.disk, python: M.python.version, qiskit, problem: null as string | null, updating: false, outdated: false };
  if (phase === 'downloading') return { ...base, state: 'downloading', got, updating };
  if (phase === 'setting-up') return { ...base, state: 'setting-up', got: M.size, updating };
  if (phase === 'failed') return { ...base, state: 'failed', problem };
  const w = whole();
  if (!w) return base;
  const outdated = !current(w);
  return { ...base, state: 'ready', got: M.size, disk: w.disk, python: w.python, qiskit: w.qiskit, outdated, problem: outdated ? updateProblem : null };
}

export function installed() {
  const w = whole();
  return w ? { path: program(), version: w.python, qiskit: w.qiskit, matplotlib: w.matplotlib, own: true } : null;
}

function sha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(path)
      .on('data', (b) => h.update(b))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject);
  });
}

function tool(program: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    children.add(child);
    let said = '';
    child.stderr.on('data', (b) => (said += String(b)));
    child.on('error', (e) => reject(new Error(`${program} couldn’t start: ${e.message}`)));
    child.on('close', (code) => {
      children.delete(child);
      if (stop) return reject(new Error(STOPPED));
      if (code === 0) return resolve();
      if (program.endsWith('curl')) return reject(new Error(code === 6 || code === 7 ? NO_NET : code === 28 ? 'the download stalled' : code === 22 ? 'the server refused a file' : `curl stopped with code ${code}`));
      reject(new Error(`${program} stopped: ${said.trim()}`));
    });
  });
}

// From the kept file, about 1 MB a second each (four at a time): slow enough
// for the checks to see it coming and stop it.
async function slowCopy(from: string, to: string) {
  const src = await open(from, 'r');
  const dst = await open(to, 'w');
  try {
    const buf = Buffer.alloc(256 * 1024);
    for (;;) {
      if (stop) throw new Error(STOPPED);
      const { bytesRead } = await src.read(buf, 0, buf.length, null);
      if (!bytesRead) break;
      await dst.write(buf, 0, bytesRead);
      await new Promise((r) => setTimeout(r, 250));
    }
  } finally {
    await src.close();
    await dst.close();
  }
}

async function fetchOne(d: Download, to: string) {
  if (test.offline) throw new Error(NO_NET);
  const kept = join(KEPT, d.file);
  if (!(existsSync(kept) && statSync(kept).size === d.size)) {
    mkdirSync(KEPT, { recursive: true });
    await tool('/usr/bin/curl', ['-fL', '--silent', '--show-error', '--retry', '2', '--retry-delay', '1', '--connect-timeout', '15', '--speed-time', '30', '--speed-limit', '1024', '-o', `${kept}.part`, d.url]);
    renameSync(`${kept}.part`, kept);
  }
  if (test.slow) await slowCopy(kept, to);
  else copyFileSync(kept, to);
  if (stop) throw new Error(STOPPED);
  if (statSync(to).size !== d.size || (await sha256(to)) !== d.sha256) throw new Error(`${d.file} wasn’t the file QuTeX expects`);
}

async function fetchAll(dir: string) {
  const queue = [M.python, ...M.wheels].reverse();
  let failed: Error | null = null;
  const sum = () => readdirSync(dir).reduce((n, f) => n + statSync(join(dir, f)).size, 0);
  const watch = setInterval(() => void (got = sum()), 250);
  try {
    await Promise.all(
      [0, 1, 2, 3].map(async () => {
        for (let d = queue.pop(); d && !stop; d = queue.pop()) {
          try {
            await fetchOne(d, join(dir, d.file));
          } catch (e) {
            failed ??= e as Error;
            stop = true;
          }
        }
      }),
    );
  } finally {
    clearInterval(watch);
  }
  if (failed) throw failed;
  if (stop) throw new Error(STOPPED);
  got = sum();
}

function settleData(site: string) {
  for (const name of readdirSync(site).filter((n) => n.endsWith('.data'))) {
    const d = join(site, name);
    for (const lib of ['purelib', 'platlib']) {
      if (!existsSync(join(d, lib))) continue;
      for (const entry of readdirSync(join(d, lib))) {
        if (existsSync(join(site, entry))) throw new Error(`two wheels hold ${entry}`);
        renameSync(join(d, lib, entry), join(site, entry));
      }
    }
    rmSync(d, { recursive: true });
  }
}

function trim(tree: string) {
  for (const t of M.trim) rmSync(join(tree, t), { recursive: true, force: true });
  const dynload = join(tree, LIB, 'lib-dynload');
  for (const f of readdirSync(dynload)) if (f.startsWith('_tkinter')) rmSync(join(dynload, f));
  const tests = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      if (e.name === 'tests') rmSync(join(dir, e.name), { recursive: true });
      else tests(join(dir, e.name));
    }
  };
  tests(join(tree, LIB, 'site-packages'));
}

const dirSize = (dir: string): number =>
  readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? dirSize(join(dir, e.name)) : e.isFile() ? statSync(join(dir, e.name)).size : 0), 0);

async function install(warmUp: (python: string) => Promise<{ version: string; qiskit: string; matplotlib: string }>) {
  const part = staging();
  rmSync(part, { recursive: true, force: true });
  const downloads = join(part, 'downloads');
  mkdirSync(downloads, { recursive: true });
  await fetchAll(downloads);
  await tool('/usr/bin/tar', ['-xzf', join(downloads, M.python.file), '-C', part]);
  const tree = join(part, 'python');
  writeFileSync(join(tree, TREE_MARK), "QuTeX's own Python (scripts/dev-own-python.ts)\n");
  const site = join(tree, LIB, 'site-packages');
  for (const w of M.wheels) await tool('/usr/bin/unzip', ['-q', '-o', join(downloads, w.file), '-d', site]);
  settleData(site);
  trim(tree);
  rmSync(downloads, { recursive: true });
  // The one before, if any, aside for the setup, as ownpython.rs does.
  rmSync(aside(), { recursive: true, force: true });
  if (whole()) renameSync(root(), aside());
  else rmSync(root(), { recursive: true, force: true });
  try {
    renameSync(part, root());
    phase = 'setting-up';
    const found = await warmUp(program());
    const w: Whole = { python: found.version, qiskit: found.qiskit, matplotlib: found.matplotlib, disk: dirSize(root()), list: LIST };
    writeFileSync(join(root(), WHOLE), JSON.stringify(w, null, 2));
  } catch (e) {
    putBack();
    throw e;
  }
  rmSync(aside(), { recursive: true, force: true });
}

function putBack() {
  if (existsSync(aside()) && !whole()) {
    rmSync(root(), { recursive: true, force: true });
    renameSync(aside(), root());
  }
}

// Download Python: in the background; the page asks the status meanwhile.
export function download(warmUp: (python: string) => Promise<{ version: string; qiskit: string; matplotlib: string }>) {
  if (phase === 'downloading' || phase === 'setting-up') throw new Error('QuTeX’s own Python is already on its way.');
  phase = 'downloading';
  got = 0;
  problem = updateProblem = null;
  updating = !!whole();
  stop = false;
  void install(warmUp).then(
    () => void ([phase, updating] = ['idle', false]),
    (e: Error) => {
      rmSync(staging(), { recursive: true, force: true });
      if (!whole()) rmSync(root(), { recursive: true, force: true });
      const why = e.message === STOPPED ? null : e.message;
      // An update that failed leaves the one before in use.
      phase = why && !updating ? 'failed' : 'idle';
      [problem, updateProblem] = updating ? [null, why] : [why, null];
      got = 0;
      updating = false;
    },
  );
}

// As QuTeX's start: what was cut short tidied, then the update if the one
// downloaded is from another list.
export function started(warmUp: Parameters<typeof download>[0]) {
  if (phase !== 'idle') return;
  rmSync(staging(), { recursive: true, force: true });
  putBack();
  rmSync(aside(), { recursive: true, force: true });
  const w = whole();
  if (w && !current(w)) download(warmUp);
}

// For the checks: the one downloaded as if made from an older list.
export function makeOlder() {
  const w = whole();
  if (!w) throw new Error('QuTeX’s own Python isn’t downloaded.');
  writeFileSync(join(root(), WHOLE), JSON.stringify({ ...w, qiskit: '2.5.0', list: 'older' }, null, 2));
}

export function stopIt() {
  stop = true;
  for (const c of children) c.kill('SIGKILL');
}

export async function remove() {
  if (phase === 'setting-up') throw new Error('QuTeX’s own Python is being set up: wait a moment, then remove it.');
  stopIt();
  for (let i = 0; i < 100 && phase === 'downloading'; i++) await new Promise((r) => setTimeout(r, 50));
  rmSync(staging(), { recursive: true, force: true });
  rmSync(aside(), { recursive: true, force: true });
  rmSync(root(), { recursive: true, force: true });
  if (phase === 'failed') [phase, problem] = ['idle', null];
  updateProblem = null;
}

// For the checks: as a Mac that never had it (its kept files stay).
export async function fresh() {
  await remove();
  [phase, problem] = ['idle', null];
}
