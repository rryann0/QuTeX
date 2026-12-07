// For the checks in scripts/, which run the page in a plain browser: the Vite
// server reads image figures' files and copies images into figures/ the way
// the app's back end does (src-tauri/src/images.rs: the same search, names,
// reuse and sips conversion). The page reaches it through devImages
// (src/file/images.ts). Never part of the app.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path';

const AS_IS = ['pdf', 'png', 'jpg', 'jpeg'];
const TRIED = ['pdf', 'png', 'jpg', 'jpeg', 'PDF', 'PNG', 'JPG', 'JPEG'];
const CONVERTED = ['heic', 'heif', 'tif', 'tiff', 'gif', 'bmp', 'webp'];
const MAX_BYTES = 64 * 1024 * 1024;
const SIPS = '/usr/bin/sips';
const KPSEWHICH = ['/Library/TeX/texbin/kpsewhich', '/opt/homebrew/bin/kpsewhich', '/usr/local/bin/kpsewhich'].find((p) => existsSync(p));

const extOf = (p: string) => extname(p).slice(1).toLowerCase();
const isFile = (p: string) => existsSync(p) && statSync(p).isFile();

function findIn(base: string, name: string): string | null {
  const p = join(base, name);
  if (AS_IS.includes(extOf(p))) return isFile(p) ? p : null;
  return TRIED.map((e) => `${p}.${e}`).find(isFile) ?? null;
}

function findInTex(folder: string, name: string): string | null {
  if (!KPSEWHICH || !existsSync(folder)) return null;
  const names = extname(name) ? [name] : TRIED.slice(0, 4).map((e) => `${name}.${e}`);
  for (const n of names) {
    try {
      const found = execFileSync(KPSEWHICH, [n], { cwd: folder, encoding: 'utf8' }).trim();
      const p = isAbsolute(found) ? found : join(folder, found);
      if (found && AS_IS.includes(extOf(p)) && isFile(p)) return p;
    } catch {
      // kpsewhich exits 1 when it finds nothing.
    }
  }
  return null;
}

export function readImage(doc: string, path: string, search: string[]): Buffer {
  const folder = dirname(doc);
  const found = [folder, ...search.map((s) => join(folder, s))].map((b) => findIn(b, path)).find(Boolean) ?? findInTex(folder, path);
  if (!found) throw new Error('missing');
  if (statSync(found).size > MAX_BYTES) throw new Error(`${found.split(sep).pop()} is over 64 MB, too big for a figure.`);
  return readFileSync(found);
}

function inside(folder: string, path: string): string | null {
  try {
    const rel = relative(realpathSync(folder), realpathSync(path));
    return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.split(sep).join('/') : null;
  } catch {
    return null;
  }
}

function convert(input: string, work: string): Buffer {
  const out = join(work, `.qutex-converting-${process.pid}.png`);
  try {
    execFileSync(SIPS, ['-s', 'format', 'png', input, '--out', out], { stdio: 'pipe' });
    if (!isFile(out)) throw new Error('sips stopped without saying why.');
    return readFileSync(out);
  } catch (e) {
    const said = (e as { stderr?: Buffer }).stderr?.toString().trim().split('\n').pop();
    throw new Error(`macOS couldn't make ${input.split(sep).pop()} into a PNG: ${said || 'sips stopped without saying why.'}`, { cause: e });
  } finally {
    rmSync(out, { force: true });
  }
}

export type Source = { file: string } | { bytes: Buffer; kind: string };

// The path the figure names, and whether that file was already there.
export interface Imported {
  path: string;
  existing: boolean;
}

export function importImage(doc: string, source: Source, stem: string, ext: string, numbered: boolean): Imported {
  const folder = dirname(doc);
  if (!/^[a-z0-9-]{1,120}$/.test(stem) || !AS_IS.includes(ext)) throw new Error(`Not a name for a figure's file: ${stem}.${ext}`);
  const sourceExt = 'file' in source ? extOf(source.file) : source.kind.toLowerCase();
  const converting = CONVERTED.includes(sourceExt);
  if (!converting && !AS_IS.includes(sourceExt)) throw new Error(`QuTeX can't put a .${sourceExt} file in a figure.`);
  if ('file' in source && !converting) {
    const rel = inside(folder, source.file);
    if (rel) return { path: rel, existing: true };
  }
  const figures = join(folder, 'figures');
  mkdirSync(figures, { recursive: true });
  let bytes: Buffer;
  if ('file' in source) bytes = converting ? convert(source.file, figures) : readFileSync(source.file);
  else if (!converting) bytes = source.bytes;
  else {
    const input = join(figures, `.qutex-pasted-${process.pid}.${sourceExt}`);
    writeFileSync(input, source.bytes);
    try {
      bytes = convert(input, figures);
    } finally {
      rmSync(input, { force: true });
    }
  }
  if (bytes.length > MAX_BYTES) throw new Error('The image is over 64 MB, too big for a figure.');
  for (let n = numbered ? 1 : 0; n < 10_000; n++) {
    if (n === 1 && !numbered) continue;
    const name = n === 0 ? `${stem}.${ext}` : `${stem}-${n}.${ext}`;
    const path = join(figures, name);
    if (existsSync(path)) {
      if (isFile(path) && readFileSync(path).equals(bytes)) return { path: `figures/${name}`, existing: true };
      continue;
    }
    writeFileSync(path, bytes);
    return { path: `figures/${name}`, existing: false };
  }
  throw new Error('Too many images with that name in figures/.');
}
