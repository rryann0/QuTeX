// Lines of the written file and the blocks they belong to (v0.5 step 3),
// from the layout of the compile whose PDF is shown (src/latex/write.ts).
// A block owns the lines from where its text starts to just before the next
// block's, as for errors (src/compile/place.ts); a theorem's own blocks
// share out its lines the same way, the last one keeping its \end line.

import { lineIn } from '../latex/inputs.ts';
import type { Layout } from '../latex/write.ts';
import type { Keep, SyncNode, Synctex } from './synctex.ts';

// The record with every line of a file the document brings in given as the
// main file's (`tag`), in the layout's count (src/latex/inputs.ts), so all
// else here sees one file. `source`: the main file's path, as TeX has it.
// What TeX set from a list it made (`lists`, from listsIn) is the block's
// that asked for it.
export function asOneFile(sync: Synctex, tag: number, source: string, layout: Layout, lists = new Map<string, number>()): Synctex {
  const listed = new Map([...sync.inputs].flatMap(([t, path]) => (lists.has(path.split('.').pop()!) ? [[t, lists.get(path.split('.').pop()!)!]] : [])));
  if (!layout.runs && !listed.size) return sync;
  const folder = source.slice(0, source.lastIndexOf('/') + 1);
  const files = new Map<number, string | undefined>([[tag, undefined]]);
  for (const [t, path] of sync.inputs) {
    const clean = path.replace(/\/(?:\.\/)+/g, '/');
    if (t !== tag && clean.startsWith(folder)) files.set(t, clean.slice(folder.length));
  }
  const move = (t: number, line: number): [number, number] => {
    const to = listed.has(t) ? listed.get(t)! : layout.runs && files.has(t) ? lineIn(layout, line, files.get(t)) : null;
    return to === null ? [t, line] : [tag, to];
  };
  const visit = (n: SyncNode) => {
    [n.tag, n.line] = move(n.tag, n.line);
    [n.ownerTag, n.owner] = move(n.ownerTag, n.owner);
    n.kids?.forEach(visit);
  };
  for (const p of sync.pages.values()) p.roots.forEach(visit);
  return sync;
}

// The files TeX writes its lists to, by the command that sets one, and the
// line of the block that has it: a contents list is set from the .toc.
const LISTS: [RegExp, string][] = [
  [/\\tableofcontents(?![A-Za-z])/, 'toc'],
  [/\\listoffigures(?![A-Za-z])/, 'lof'],
  [/\\listoftables(?![A-Za-z])/, 'lot'],
  [/\\printindex(?![A-Za-z])/, 'ind'],
];
export function listsIn(blocks: { id: string; latex: string }[], layout: Layout): Map<string, number> {
  const out = new Map<string, number>();
  for (const { id, latex } of blocks)
    for (const [command, ext] of LISTS) {
      const own = command.test(latex) && linesOf(layout, id);
      if (own) out.set(ext, own.from);
    }
  return out;
}

export interface Lines {
  from: number;
  to: number;
}

// The innermost block line `line` belongs to, or null in the preamble or
// after \end{document}.
export function blockAtLine(layout: Layout, line: number): string | null {
  if (line <= layout.preambleEnd || line >= layout.endLine || !layout.blocks.length) return null;
  let top = layout.blocks[0];
  for (const b of layout.blocks) {
    if (b.line > line) break;
    top = b;
  }
  let inner: string | null = null;
  for (const b of layout.inner ?? []) if (b.parent === top.id && b.line <= line) inner = b.id;
  return inner ?? top.id;
}

// The lines block `id` owns, or null when the layout doesn't have it (a
// block put in since that compile).
export function linesOf(layout: Layout, id: string): Lines | null {
  const end = (i: number) => (i + 1 < layout.blocks.length ? layout.blocks[i + 1].line : layout.endLine) - 1;
  const i = layout.blocks.findIndex((b) => b.id === id);
  if (i !== -1) return { from: layout.blocks[i].line, to: Math.max(layout.blocks[i].line, end(i)) };
  const inner = layout.inner ?? [];
  const j = inner.findIndex((b) => b.id === id);
  if (j === -1) return null;
  const own = inner[j];
  const next = inner[j + 1];
  const to = next && next.parent === own.parent ? next.line - 1 : end(layout.blocks.findIndex((b) => b.id === own.parent));
  return { from: own.line, to: Math.max(own.line, to) };
}

// The lines a click may land on: the main file's, between \begin{document}
// and \end{document}.
export const keepFor =
  (layout: Layout, tag: number): Keep =>
  (t, line) =>
    t === tag && line > layout.preambleEnd && line < layout.endLine;
