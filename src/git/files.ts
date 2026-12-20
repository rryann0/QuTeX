// Git sync (v0.5 step 6): the files a document uses, which Sync sends with
// it (his pick of 2026-12-15): the `.tex` itself, the `.bib` files its
// \bibliography or \addbibresource names, the images \includegraphics names
// (figures and Bloch spheres), and the files \input and \include bring in.
// Read from the saved text, so raw LaTeX counts too, and from that of the
// files shown in the page with it (src/latex/inputs.ts). A name without an
// extension is given with each extension TeX would try; the back end sends
// only files that are there.

import { isSubfile, unpack } from '../latex/inputs.ts';

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const resolve = (doc: string, name: string) => (name.startsWith('/') ? name : folderOf(doc) + name.replace(/^\.\//, ''));
const hasExt = (name: string) => /\.[A-Za-z0-9]{1,5}$/.test(name.split('/').pop() ?? '');

// The text with comments taken out (a % not after a backslash, to the line's end).
const uncommented = (text: string) => text.replace(/(^|[^\\])%.*$/gm, '$1');

const IMAGE_EXTS = ['.pdf', '.png', '.jpg', '.jpeg', '.eps'];

export function docFiles(path: string, text: string): string[] {
  const { main, files } = unpack(text);
  const out = new Set<string>([path]);
  // What a \subfile chapter names, and the files it brings in, may be in its folder.
  const chapters = files.filter((f) => isSubfile(f.text)).map((f) => folderOf(f.path));
  const add = (name: string, exts: string[], folder: string) => {
    const n = name.trim();
    if (!n || n.includes('\\') || n.includes('#')) return;
    for (const e of hasExt(n) ? [''] : exts) for (const f of new Set(n.startsWith('/') ? [''] : [folder, ''])) out.add(resolve(path, f + n + e));
  };
  for (const f of [{ path: '', text: main }, ...files.filter((f) => f.path.endsWith('.tex'))]) {
    const t = uncommented(f.text);
    const folder = chapters.find((c) => f.path.startsWith(c)) ?? '';
    for (const m of t.matchAll(/\\bibliography\s*\{([^}]*)\}/g)) for (const n of m[1].split(',')) add(n.endsWith('.bib') ? n : `${n.trim()}.bib`, [], folder);
    for (const m of t.matchAll(/\\addbibresource\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g)) add(m[1], ['.bib'], folder);
    for (const m of t.matchAll(/\\includegraphics\s*\*?\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g)) add(m[1], IMAGE_EXTS, folder);
    for (const m of t.matchAll(/\\(?:input|include|subfile|subfileinclude)\s*\{([^}]*)\}/g)) add(m[1], ['.tex'], folder);
  }
  return [...out];
}
