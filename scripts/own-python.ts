// Writes src-tauri/python/own.json: the files QuTeX's own Python is made
// from (docs/SPEC.md, "QuTeX's own Python"; docs/research-python.md), each
// with its address, size and SHA-256, so the app downloads exactly these and
// checks every byte. Run it again only to move to newer versions:
//
//   node scripts/own-python.ts
//
// The Python is python-build-standalone's (Astral), stripped, for Apple
// chips; its hash comes from the release's own SHA256SUMS. The wheels are
// the ones pip picks for Python 3.14 on an Apple chip for `qiskit`,
// `qiskit-aer` and `matplotlib` (pip's `download --only-binary=:all:
// --python-version 3.14 --platform macosx_14_0_arm64 …`, 2026-12-09); their
// addresses and hashes come from PyPI's JSON for each file.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RELEASE = '20261208';
const PYTHON = '3.14.11';
const PYTHON_FILE = `cpython-${PYTHON}+${RELEASE}-aarch64-apple-darwin-install_only_stripped.tar.gz`;

const WHEELS = [
  'qiskit-2.6.3-cp310-abi3-macosx_11_0_arm64.whl',
  'qiskit_aer-0.18.4-cp314-cp314-macosx_11_0_arm64.whl',
  'matplotlib-3.11.2-cp314-cp314-macosx_11_0_arm64.whl',
  'numpy-2.5.5-cp314-cp314-macosx_14_0_arm64.whl',
  'scipy-1.18.1-cp314-cp314-macosx_14_0_arm64.whl',
  'rustworkx-0.18.1-cp310-abi3-macosx_11_0_arm64.whl',
  'pillow-13.0.0-cp314-cp314-macosx_11_0_arm64.whl',
  'fonttools-4.69.1-cp314-cp314-macosx_10_15_universal2.whl',
  'contourpy-1.4.0-cp314-cp314-macosx_11_0_arm64.whl',
  'kiwisolver-1.5.1-cp314-cp314-macosx_11_0_arm64.whl',
  'psutil-7.2.2-cp36-abi3-macosx_11_0_arm64.whl',
  'tzdata-2026.6-py2.py3-none-any.whl',
  'packaging-26.4-py3-none-any.whl',
  'pyparsing-3.3.3-py3-none-any.whl',
  'dill-0.4.1-py3-none-any.whl',
  'python_dateutil-4.0.0-py3-none-any.whl',
  'stevedore-5.10.0-py3-none-any.whl',
  'typing_extensions-4.16.0-py3-none-any.whl',
  'cycler-0.12.1-py3-none-any.whl',
];

// Taken out after unpacking (docs/research-python.md, "Sizes"): parts of
// Python that neither Qiskit nor matplotlib uses, relative to the Python's
// own folder. Every folder named `tests` inside site-packages goes too.
const TRIM = [
  'lib/python3.14/idlelib',
  'lib/python3.14/ensurepip',
  'lib/python3.14/tkinter',
  'lib/python3.14/turtledemo',
  'lib/python3.14/pydoc_data',
  'lib/python3.14/site-packages/pip',
  'lib/tcl9.0',
  'lib/tk9.0',
  'lib/itcl4.3.9',
  'lib/libtcl9.0.dylib',
  'lib/libtcl9tk9.0.dylib',
];

async function json(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const sums = await (await fetch(`https://github.com/astral-sh/python-build-standalone/releases/download/${RELEASE}/SHA256SUMS`)).text();
  const pySha = sums.split('\n').find((l) => l.endsWith(` ${PYTHON_FILE}`))?.split(/\s+/)[0];
  if (!pySha) throw new Error(`${PYTHON_FILE} isn't in the release's SHA256SUMS`);
  const pyUrl = `https://github.com/astral-sh/python-build-standalone/releases/download/${RELEASE}/${encodeURIComponent(PYTHON_FILE)}`;
  const head = await fetch(pyUrl, { method: 'HEAD' });
  const pySize = Number(head.headers.get('content-length'));
  if (!head.ok || !pySize) throw new Error(`${pyUrl}: no size`);

  const wheels = [];
  for (const file of WHEELS) {
    const [name, version] = file.split('-');
    const project = name.replace(/_/g, '-').toLowerCase();
    const info = (await json(`https://pypi.org/pypi/${project}/${version}/json`)) as { urls: { filename: string; url: string; size: number; digests: { sha256: string } }[] };
    const f = info.urls.find((u) => u.filename === file);
    if (!f) throw new Error(`${file} isn't on PyPI`);
    wheels.push({ name: project, version, file, url: f.url, size: f.size, sha256: f.digests.sha256 });
  }
  const size = pySize + wheels.reduce((n, w) => n + w.size, 0);
  const own = {
    python: { version: PYTHON, file: PYTHON_FILE, url: pyUrl, size: pySize, sha256: pySha },
    wheels,
    trim: TRIM,
    size,
    // On disk once trimmed and set up (232.6 MB), measured on 2026-12-09: shown in
    // Settings before the download (docs/research-python.md).
    disk: 233_000_000,
  };
  const out = fileURLToPath(new URL('../src-tauri/python/own.json', import.meta.url));
  writeFileSync(out, JSON.stringify(own, null, 1) + '\n');
  console.log(`wrote ${out}: ${wheels.length + 1} files, ${(size / 1e6).toFixed(1)} MB`);
}

await main();
