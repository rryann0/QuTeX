// Builds QuTeX's two downloads (his ask, 2026-12-07): the app with its own
// TeX, Tectonic, inside (about 66 MiB), and the same app without it for Macs
// that have TeX already. Both are one app, the same name and bundle id; the
// smaller one simply has no QuTeX's own TeX (src-tauri/src/tectonic.rs,
// `program`). Each goes into release/ as its .app and a zip of it:
//
//   npm run apps
//
// The copy without Tectonic is built with src-tauri/tauri.no-tex.conf.json
// merged over tauri.conf.json, which drops the bundled program.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchTectonic } from './tectonic.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const conf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
const built = join(root, 'src-tauri/target/release/bundle/macos', `${conf.productName}.app`);
const out = join(root, 'release');

const COPIES = [
  { name: `${conf.productName}-${conf.version}-with-TeX`, args: [] as string[] },
  { name: `${conf.productName}-${conf.version}`, args: ['--config', 'src-tauri/tauri.no-tex.conf.json'] },
];

function size(path: string): number {
  return Number(execFileSync('/usr/bin/du', ['-sk', path], { encoding: 'utf8' }).split('\t')[0]) * 1024;
}
const mib = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

await fetchTectonic();
mkdirSync(out, { recursive: true });
for (const copy of COPIES) {
  console.log(`building ${copy.name}`);
  execFileSync('npx', ['tauri', 'build', ...copy.args], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  const folder = join(out, copy.name);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
  const app = join(folder, `${conf.productName}.app`);
  // ditto keeps the app's signature and links as macOS expects.
  execFileSync('/usr/bin/ditto', [built, app]);
  const zip = join(out, `${copy.name}.zip`);
  rmSync(zip, { force: true });
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, zip]);
  const tectonic = statSync(join(app, 'Contents/MacOS/tectonic'), { throwIfNoEntry: false });
  console.log(`  ${app}: ${mib(size(app))}, ${tectonic ? 'with' : 'without'} Tectonic; ${zip}: ${mib(statSync(zip).size)}`);
}
// target/ is left with the smaller copy, built last.
