// Which block each of TeX's errors belongs to (docs/SPEC.md, "Compiling":
// "the app knows where each block sits in the file it wrote").
//
// A block owns the lines from where its text starts to just before the next
// block's text, so the blank lines after a block are its own: TeX reports a
// paragraph that ends inside math on the blank line after it. Errors in a file
// the page shows with the document go on that file's blocks the same way.
// Errors in the preamble, at \end{document}, in any other file or with no line
// at all stay off the blocks and are listed in the toolbar.

import { lineIn } from '../latex/inputs.ts';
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
  part?: string; // the file it is in, sections/intro.tex, when the page shows it
}

// A file TeX names, from the folder the main one is in.
const fromMain = (file: string, source: string) => {
  const folder = source.slice(0, source.lastIndexOf('/') + 1);
  return (file.startsWith(folder) ? file.slice(folder.length) : file).replace(/^(?:\.\/+)+/, '');
};

// `source` is the build copy's path, as TeX names the main file.
export function placeErrors(errors: TexError[], source: string, layout: Layout): PlacedError[] {
  return errors.map((e) => {
    const part = e.file && e.file !== source ? fromMain(e.file, source) : undefined;
    const line = e.line === null ? null : lineIn(layout, e.line, part);
    return { ...e, where: whereIs(e, line, part, layout), ...(part !== undefined && line !== null && { part }) };
  });
}

function whereIs(e: TexError, line: number | null, part: string | undefined, layout: Layout): Where {
  if (e.line === null || e.file === '') return { kind: 'none' };
  if (line === null) return { kind: 'file', name: part! };
  if (line <= layout.preambleEnd) return { kind: 'preamble' };
  if (line >= layout.endLine) return { kind: 'end' };
  let owner: string | null = null;
  for (const b of layout.blocks) {
    if (b.line > line) break;
    owner = b.id;
  }
  // Between \begin{document} and the first block: the first block's.
  owner ??= layout.blocks[0]?.id ?? null;
  return owner === null ? { kind: 'end' } : { kind: 'block', id: owner };
}
