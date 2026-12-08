// Puts the Tectonic the app ships (docs/SPEC.md, "Compiling") where Tauri
// bundles it from: src-tauri/binaries/tectonic-<target>, which git ignores
// (54 MB). Downloads the pinned release from Tectonic's GitHub releases and
// checks it byte for byte against the hashes below, so every build ships the
// same program. Run it once before `npx tauri build`, `tauri dev` or
// `cargo test`:
//
//   npm run tectonic
//
// Does nothing when the right file is already there.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION = '0.17.0';

// Apple chips only for now, as the app's own build (his pick, 2026-12-07).
const TARGETS: Record<string, { archive: string; archiveSha: string; binarySha: string }> = {
  'aarch64-apple-darwin': {
    archive: `tectonic-${VERSION}-aarch64-apple-darwin.tar.gz`,
    archiveSha: 'a3f1cac7c5678f01661a92212f58480ae3b0634115d880dbc59e2953ded45667',
    binarySha: 'b52b5a730e2b0b33087304f7720f649603953f270a6b1c88bb031e1ae01f7f9c',
  },
};

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export const binariesDir = fileURLToPath(new URL('../src-tauri/binaries/', import.meta.url));
export const target = 'aarch64-apple-darwin';
export const binaryPath = join(binariesDir, `tectonic-${target}`);

export async function fetchTectonic(): Promise<string> {
  const t = TARGETS[target];
  if (existsSync(binaryPath) && sha256(readFileSync(binaryPath)) === t.binarySha) return binaryPath;
  const url = `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${VERSION}/${t.archive}`;
  console.log(`downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't download Tectonic: HTTP ${res.status}.`);
  const archive = new Uint8Array(await res.arrayBuffer());
  if (sha256(archive) !== t.archiveSha) throw new Error('The Tectonic download is not the expected file (its SHA-256 differs).');
  const work = mkdtempSync(join(tmpdir(), 'qutex-tectonic-'));
  try {
    writeFileSync(join(work, t.archive), archive);
    execFileSync('/usr/bin/tar', ['-xzf', t.archive, 'tectonic'], { cwd: work });
    const binary = readFileSync(join(work, 'tectonic'));
    if (sha256(binary) !== t.binarySha) throw new Error('The Tectonic program in the download is not the expected file.');
    mkdirSync(binariesDir, { recursive: true });
    renameSync(join(work, 'tectonic'), binaryPath);
    chmodSync(binaryPath, 0o755);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  console.log(`wrote ${binaryPath}`);
  return binaryPath;
}

// ---- Its cache, as the app prepares it (src-tauri/src/tectonic.rs) ----

// The cache the dev server and `npm run test:tex` share, which lasts, so its
// TeX files are fetched once.
export const devCache = fileURLToPath(new URL('../node_modules/.cache/qutex-dev-builds/tectonic', import.meta.url));

const BUNDLE = 'https,58,,47,,47,relay.fullyjustified.net,47,default_bundle_v33.tar';
const texFiles = fileURLToPath(new URL('../src-tauri/tex/', import.meta.url));

// quantikz2's library in extra/, the list of files to fetch ahead, and the
// weekly check kept from coming due. Returns extra/, for -Z search-path.
export function prepareCache(root: string): string {
  const extra = join(root, 'extra');
  mkdirSync(extra, { recursive: true });
  const lib = 'tikzlibraryquantikz2.code.tex';
  if (!existsSync(join(extra, lib)) || !readFileSync(join(extra, lib)).equals(readFileSync(join(texFiles, lib)))) copyFileSync(join(texFiles, lib), join(extra, lib));
  const list = join(root, 'bundles', 'data', `${BUNDLE}.prefetch`);
  if (!existsSync(list)) {
    mkdirSync(dirname(list), { recursive: true });
    copyFileSync(join(texFiles, 'prefetch.txt'), list);
  }
  const hashes = join(root, 'bundles', 'hashes');
  if (existsSync(join(hashes, BUNDLE))) writeFileSync(join(hashes, BUNDLE.replace(/\.tar$/, '.lock')), String(Math.floor(Date.now() / 1000)));
  return extra;
}

// It has made its LaTeX format: it has its TeX files.
export const cacheReady = (root: string) => existsSync(join(root, 'formats')) && readdirSync(join(root, 'formats')).some((f) => f.endsWith('.fmt'));

if (import.meta.url === `file://${process.argv[1]}`) {
  fetchTectonic().catch((e) => {
    console.error(String(e instanceof Error ? e.message : e));
    process.exit(1);
  });
}
