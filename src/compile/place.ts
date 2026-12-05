// Which block each of TeX's errors belongs to (docs/SPEC.md, "Compiling":
// "the app knows where each block sits in the file it wrote").
//
// A block owns the lines from where its text starts to just before the next
// block's text, so the blank lines after a block are its own: TeX reports a
// paragraph that ends inside math on the blank line after it. Errors in the
// preamble, at \end{document}, in another file (one read with \input) or with
// no line at all stay off the blocks and are listed in the toolbar.

import type { Layout } from '../latex/write.ts';
import type { TexError } from './log.ts';

export type Where =
  | { kind: 'block'; id: string }
  | { kind: 'preamble' }
  | { kind: 'end' } // \end{document} and after
  | { kind: 'file'; name: string } // another file
  | { kind: 'none' }; // TeX named no line

export interface PlacedError extends TexError {
  where: Where;
}

// `source` is the build copy's path, as TeX names the main file.
export function placeErrors(errors: TexError[], source: string, layout: Layout): PlacedError[] {
  return errors.map((e) => ({ ...e, where: whereIs(e, source, layout) }));
}

function whereIs(e: TexError, source: string, layout: Layout): Where {
  if (e.line === null || e.file === '') return { kind: 'none' };
  if (e.file !== source) return { kind: 'file', name: e.file.replace(/^\.\//, '') };
  if (e.line <= layout.preambleEnd) return { kind: 'preamble' };
  if (e.line >= layout.endLine) return { kind: 'end' };
  let owner: string | null = null;
  for (const b of layout.blocks) {
    if (b.line > e.line) break;
    owner = b.id;
  }
  // Between \begin{document} and the first block: the first block's.
  owner ??= layout.blocks[0]?.id ?? null;
  return owner === null ? { kind: 'end' } : { kind: 'block', id: owner };
}
