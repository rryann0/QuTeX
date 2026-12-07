// For the checks in scripts/, which run the page in a plain browser: the Vite
// server finds the user's Python with Qiskit, draws Bloch spheres and runs
// Qiskit code the way the app's back end does (src-tauri/src/python.rs: the
// same places looked in, the same two scripts from src-tauri/python/, run in
// a folder of their own). The page reaches it through devPython
// (src/file/python.ts). Never part of the app.
//
// For the checks, the server can also act as a Mac without Python
// (`python-off`) and hold a picked Python in memory, as Settings would.

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, normalize } from 'node:path';

const SCRIPTS = join(import.meta.dirname, '..', 'src-tauri', 'python');
const LIMIT_MS = 60_000;
const HOME = homedir();

export interface Python {
  path: string;
  version: string;
  qiskit: string;
  matplotlib: string;
}

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory();
const isFile = (p: string) => existsSync(p) && statSync(p).isFile();
const folders = (p: string) => (isDir(p) ? readdirSync(p).sort().map((n) => join(p, n)).filter(isDir) : []);

const CONDA_HOME = ['anaconda3', 'miniconda3', 'miniforge3', 'mambaforge', 'opt/anaconda3', 'opt/miniconda3', 'micromamba'];
const CONDA_ELSEWHERE = ['/opt/anaconda3', '/opt/miniconda3', '/opt/homebrew/anaconda3', '/opt/homebrew/Caskroom/miniconda/base', '/opt/homebrew/Caskroom/miniforge/base', '/usr/local/anaconda3'];

function candidates(): string[] {
  const found: string[] = [];
  const add = (p: string) => {
    if (isFile(p) && !found.includes(p)) found.push(p);
  };
  for (const root of [...CONDA_HOME.map((r) => join(HOME, r)), ...CONDA_ELSEWHERE]) {
    for (const env of folders(join(root, 'envs'))) add(join(env, 'bin/python'));
    add(join(root, 'bin/python'));
  }
  for (const v of folders(join(HOME, '.pyenv/versions'))) add(join(v, 'bin/python'));
  for (const venv of ['.venv', 'venv', '.virtualenvs']) {
    add(join(HOME, venv, 'bin/python'));
    for (const inner of folders(join(HOME, venv))) add(join(inner, 'bin/python'));
  }
  add('/opt/homebrew/bin/python3');
  add('/usr/local/bin/python3');
  for (const v of folders('/Library/Frameworks/Python.framework/Versions').reverse()) add(join(v, 'bin/python3'));
  return found;
}

function hasPackages(python: string): boolean {
  const prefix = dirname(dirname(python));
  const sites = [...folders(join(prefix, 'lib')).map((l) => join(l, 'site-packages')), ...folders(join(HOME, 'Library/Python')).map((v) => join(v, 'lib/python/site-packages'))];
  const holds = (name: string) => sites.some((s) => isFile(join(s, name, '__init__.py')));
  return holds('qiskit') && holds('matplotlib');
}

// Runs `python` with `args` in a new folder of its own, holding `files`.
function run(python: string, args: string[], files: Record<string, string>): Promise<{ answer: string; said: string; dir: string; done: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), 'qutex-dev-python-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const done = () => rmSync(dir, { recursive: true, force: true });
  return new Promise((resolve, reject) => {
    execFile(
      python,
      args,
      { cwd: dir, timeout: LIMIT_MS, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, MPLBACKEND: 'Agg', PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } },
      (error, stdout, stderr) => {
        if (error && (error as { killed?: boolean }).killed) {
          done();
          return reject(new Error(`Python ran for ${LIMIT_MS / 1000} seconds without finishing, so QuTeX stopped it.`));
        }
        if (error && (error as { code?: string }).code === 'ENOENT') {
          done();
          return reject(new Error(`Couldn't start ${python}.`));
        }
        const answer = stdout.split('\n').reverse().find((l) => l.trim()) ?? '';
        resolve({ answer, said: stderr.trim(), dir, done });
      },
    );
  });
}

const lastSaid = (said: string) => said.split('\n').reverse().find((l) => l.trim()) ?? 'Python stopped without saying why.';

const CHECK =
  "import json, platform, qiskit, matplotlib; print(json.dumps({'version': platform.python_version(), 'qiskit': qiskit.__version__, 'matplotlib': matplotlib.__version__}))";

// As python.rs's why_not: a package it lacks, Python's last line, or that it
// doesn't seem to be Python.
function whyNot(said: string): string {
  const last = lastSaid(said);
  const missing = /^ModuleNotFoundError: No module named ['"]?([\w.]+)/.exec(last);
  if (missing) return `it has no ${missing[1]} package.`;
  if (said.includes('Traceback (most recent call last)')) return last;
  return "it didn't run as Python does, so it may not be one.";
}

export async function check(python: string): Promise<Python> {
  if (!isFile(python)) throw new Error("it isn't there.");
  const r = await run(python, ['-c', CHECK], {});
  r.done();
  try {
    return { path: python, ...JSON.parse(r.answer) };
  } catch {
    throw new Error(whyNot(r.said), { cause: r.said });
  }
}

// What Settings would hold, while the dev server runs, and the checks' switch.
let picked: string | null = null;
let off = false;
let found: Python | null | undefined;
let checked: Python | null = null; // the one picked, once seen to work

export async function status(again: boolean): Promise<{ python: Python | null; picked: string | null; problem: string | null; home: string }> {
  if (off) return { python: null, picked: null, problem: null, home: HOME };
  if (picked) {
    try {
      if (again || checked?.path !== picked || !isFile(picked)) checked = await check(picked);
      return { python: checked, picked, problem: null, home: HOME };
    } catch (e) {
      return { python: null, picked, problem: `The Python picked in Settings, ${picked}, can't be used: ${(e as Error).message}`, home: HOME };
    }
  }
  if (again || found === undefined) {
    found = null;
    const all = candidates();
    for (const p of [...all.filter(hasPackages), ...all.filter((p) => !hasPackages(p))]) {
      try {
        found = await check(p);
        break;
      } catch {
        // the next one
      }
    }
  }
  return { python: found, picked: null, problem: null, home: HOME };
}

export async function pick(path: string): Promise<Python> {
  const p = await check(path);
  picked = path;
  checked = p;
  off = false;
  return p;
}

export function forget() {
  picked = null;
}

export function setOff(on: boolean) {
  off = on;
}

async function current(): Promise<string> {
  const s = await status(false);
  if (!s.python) throw new Error(s.problem ?? 'no-python');
  return s.python.path;
}

function inside(doc: string, figure: string): string {
  const plain = figure.split('/').every((p) => p && p !== '.' && p !== '..') && !figure.startsWith('/');
  if (!plain || !figure.endsWith('.pdf')) throw new Error(`QuTeX draws a Bloch sphere only as a PDF in the document's folder, not as ${figure}.`);
  return normalize(join(dirname(doc), ...figure.split('/')));
}

export async function drawBloch(doc: string, figure: string, v: [number, number, number]): Promise<void> {
  const target = inside(doc, figure);
  if (v.some((x) => !Number.isFinite(x)) || Math.hypot(...v) > 1 + 1e-5) throw new Error('A Bloch vector is at most 1 long.');
  const python = await current();
  const r = await run(python, ['bloch.py', 'out.pdf', ...v.map(String)], { 'bloch.py': readFileSync(join(SCRIPTS, 'bloch.py'), 'utf8') });
  try {
    let answer: { ok?: boolean; error?: string };
    try {
      answer = JSON.parse(r.answer);
    } catch {
      throw new Error(lastSaid(r.said), { cause: r.said });
    }
    if (answer.error) throw new Error(answer.error);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(join(r.dir, 'out.pdf')));
  } finally {
    r.done();
  }
}

export async function runQiskit(code: string): Promise<unknown> {
  const python = await current();
  const r = await run(python, ['qiskit_code.py', 'pasted.py'], { 'qiskit_code.py': readFileSync(join(SCRIPTS, 'qiskit_code.py'), 'utf8'), 'pasted.py': code });
  r.done();
  try {
    return JSON.parse(r.answer);
  } catch {
    throw new Error(lastSaid(r.said), { cause: r.said });
  }
}

export function freeFigure(doc: string, stem: string, taken: string[]): string {
  if (!/^[a-z0-9-]+$/.test(stem)) throw new Error(`Not a name for a figure's file: ${stem}`);
  for (let n = 1; n < 10_000; n++) {
    const name = n === 1 ? `figures/${stem}.pdf` : `figures/${stem}-${n}.pdf`;
    if (!taken.includes(name) && !existsSync(join(dirname(doc), ...name.split('/')))) return name;
  }
  throw new Error('Too many figures with that name in figures/.');
}

