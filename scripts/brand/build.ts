// Rebuilds QuTeX's approved logo and app icon (decisions of 2026-12-05):
// TeX typesets the pieces, Blender renders icon option 1 (the bold |Q> in
// white on #2563EB), and `tauri icon` makes the app's icon set from it.
//
//   node scripts/brand/build.ts
//
// Two renders of the same icon:
// - rounded, with its shadow, on Apple's 824-in-1024 grid: the picture for
//   the README and docs, and the Windows and Linux icon files;
// - full-bleed (the blue fills the square): the macOS .icns. macOS 26 and
//   later round a full-bleed icon themselves, but put an icon that arrives
//   already rounded, with transparent margins, on a gray plate at about
//   two-thirds size (checked on macOS 27.2, 2026-12-05).
//
// Writes docs/brand/qutex-icon-1024.png, docs/brand/qutex-icon-full-bleed-1024.png,
// docs/brand/qutex-wordmark.svg and the six icon files src-tauri/tauri.conf.json lists.

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender';
const FROM_ROUNDED = ['32x32.png', '128x128.png', '128x128@2x.png', 'icon.ico', 'icon.png'];
const FROM_FULL_BLEED = ['icon.icns'];

const work = mkdtempSync(join(tmpdir(), 'qutex-brand-build-'));
const svg = join(work, 'svg');
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'] });

mkdirSync('docs/brand', { recursive: true });
run('node', ['scripts/brand/typeset.ts', svg]);
copyFileSync(join(svg, 'wordmark-roman.svg'), 'docs/brand/qutex-wordmark.svg');

const renders = { rounded: 'docs/brand/qutex-icon-1024.png', fullBleed: 'docs/brand/qutex-icon-full-bleed-1024.png' };
const icon = ['--kind', 'ket', '--svg', join(svg, 'ket-q-bold.svg'), '--tile', '2563eb', '--glyph', 'ffffff'];
const blender = ['--background', '--factory-startup', '--python', 'scripts/brand/icon.py', '--'];
run(BLENDER, [...blender, ...icon, '--out', renders.rounded]);
run(BLENDER, [...blender, ...icon, '--full-bleed', '--out', renders.fullBleed]);

for (const [png, files] of [
  [renders.rounded, FROM_ROUNDED],
  [renders.fullBleed, FROM_FULL_BLEED],
] as const) {
  const sets = mkdtempSync(join(work, 'icons-'));
  run('npx', ['tauri', 'icon', png, '-o', sets]);
  for (const f of files) copyFileSync(join(sets, f), join('src-tauri/icons', f));
}
rmSync(work, { recursive: true, force: true }); // a failure above leaves it
console.log(`wrote ${renders.rounded}, ${renders.fullBleed}, docs/brand/qutex-wordmark.svg and src-tauri/icons/`);
