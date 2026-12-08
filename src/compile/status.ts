// What the toolbar and the status bar say about compiling (docs/SPEC.md:
// "whether the PDF is up to date", "which TeX is used, how long the last
// compile took", and the errors counted).

import type { CompileStatus } from './compiler.ts';
import type { PlacedError } from './place.ts';

export type StateKind = 'unknown' | 'no-tex' | 'fetching' | 'busy' | 'errors' | 'failed' | 'stale' | 'ok';

// The toolbar's word on the PDF.
export function compileState(s: CompileStatus): { kind: StateKind; text: string } {
  if (s.tex === null) return { kind: 'unknown', text: '' };
  if (!s.tex.found) return { kind: 'no-tex', text: 'No TeX found' };
  if (s.running && s.fetching !== null) return { kind: 'fetching', text: 'Getting TeX files…' };
  if (s.running) return { kind: 'busy', text: 'Compiling…' };
  if (s.errors.length) return { kind: 'errors', text: count(s.errors.length, 'error') };
  if (s.notFetched) return { kind: 'failed', text: 'Couldn’t get TeX files' };
  if (s.failure) return { kind: 'failed', text: 'Couldn’t compile' };
  if (!s.upToDate) return { kind: 'stale', text: 'PDF out of date' };
  return { kind: 'ok', text: 'PDF up to date' };
}

export const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

// "0.5 s", "1.2 s", "14 s"
export const seconds = (s: number) => `${s < 10 ? s.toFixed(1) : Math.round(s)} s`;

// The PDF compiled, but it couldn't be put next to the document: the notice,
// and the status bar's red words under the pointer.
export const placeLine = (name: string) => `The PDF couldn’t be put next to ${name}.`;

// The status bar's part on TeX.
export function texLine(s: CompileStatus): string {
  if (s.tex === null) return '';
  if (!s.tex.found) return 'No TeX found';
  if (s.tex.engine === 'tectonic') return `XeLaTeX, ${s.tex.distribution ?? 'Tectonic'}`;
  return `pdfLaTeX, ${s.tex.distribution ?? 'TeX'}`;
}

// The note the first time QuTeX's own TeX gets its files (decision of
// 2026-12-05: the app goes online for them, with a note the first time).
export const FIRST_FETCH =
  'QuTeX is getting the TeX files its own TeX needs, about 23 MB, once. After this it compiles without the internet, apart from a package no document has used yet.';

// Where an error is, for the list of errors: the block's kind or the part
// of the file, and the line.
export function whereLine(e: PlacedError, kindOf: (id: string) => string | null): string {
  const line = e.line !== null ? `line ${e.line}` : '';
  const part = (() => {
    switch (e.where.kind) {
      case 'block':
        return kindOf(e.where.id) ?? 'A block since removed';
      case 'preamble':
        return 'Preamble';
      case 'end':
        return 'End of the document';
      case 'file':
        return e.where.name;
      case 'none':
        return 'TeX gave no line';
    }
  })();
  return line ? `${part}, ${line}` : part;
}

export const NO_TEX = {
  title: 'QuTeX needs TeX to make the PDF',
  text: 'No TeX was found on this Mac. MacTeX is the usual way to install it. Once it’s installed, press Compile.',
  open: 'Open MacTeX’s Page',
  later: 'Not Now',
};
