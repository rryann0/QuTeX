// How a document prints its footnotes' numbers (docs/SPEC.md, "Footnotes";
// checked against the PDFs on 2026-12-18): raised, 1, 2, 3 or as
// \thefootnote is set; in REVTeX's journals that number their cites, as
// cites, the text an entry of the reference list ("Note1" to BibTeX).

import { citeText, revtexOf } from './cites.ts';
import type { CiteStyle } from './cites.ts';
import type { ReferencesData } from './model.ts';
import type { Printing } from './references.ts';
import { documentClass } from './front.ts';
import { roman } from './roman.ts';

// \fnsymbol, in order.
export const FOOTNOTE_MARKS = ['∗', '†', '‡', '§', '¶', '‖', '∗∗', '††', '‡‡'];

export interface Footnotes {
  inList: boolean;
  floats: boolean; // REVTeX letters those in a figure or table, a and b in each
  print: (n: number) => string;
}

export const letter = (n: number) => String.fromCharCode(96 + n);
const STYLES: Record<string, (n: number) => string> = {
  arabic: String,
  fnsymbol: (n) => FOOTNOTE_MARKS[n - 1] ?? String(n),
  alph: letter,
  Alph: (n) => letter(n).toUpperCase(),
  roman: (n) => roman(n).toLowerCase(),
  Roman: roman,
};

export function footnotesOf(preamble: string | null): Footnotes {
  const text = (preamble ?? '').replace(/(?<!\\)%[^\n]*/g, '');
  const set = [...text.matchAll(/\\(?:renewcommand\*?|def)\s*\{?\s*\\thefootnote\s*\}?\s*\{\s*\\([A-Za-z]+)\s*\{\s*footnote\s*\}\s*\}/g)].at(-1);
  const print = STYLES[set?.[1] ?? 'arabic'] ?? String;
  const rev = revtexOf(preamble);
  if (!rev || rev.journal === 'rmp' || rev.journal === 'jor' || rev.society === 'sor') return { inList: false, floats: !!rev, print };
  // nofootinbib puts them back at the page's foot, but not where cites are
  // raised numbers too.
  const { options } = documentClass(preamble);
  const raised = rev.society === 'aapm' || options.includes('superbib') || (rev.cls === 'revtex4-1' && rev.journal === 'prb');
  return { inList: raised || !options.includes('nofootinbib'), floats: true, print };
}

export interface FootnoteShown {
  num: string;
  raised: boolean;
  known: boolean; // no: one in BibTeX's list, whose number comes with the next compile
}

// Footnote `n` as it prints. One in the reference list is there as Note1: in
// BibTeX's where its order puts it, and after the last entry of a list
// written in the file. A float's own letter prints as it is.
export function footnoteShown(n: number | string, { inList, print }: Footnotes, list: ReferencesData | null, printed: Printing | null, style: CiteStyle): FootnoteShown {
  if (typeof n === 'string') return { num: n, raised: true, known: true };
  if (!inList) return { num: print(n), raised: true, known: true };
  const key = `Note${n}`;
  const entries = new Map(printed?.cites);
  if (list?.form !== 'bib') {
    const num = entries.size + n;
    entries.set(key, { order: num, num: String(num), authorYear: false, name: '', full: '', year: '', exlab: '', date: '', numDate: '' });
  }
  const shown = citeText({ command: 'cite', key }, entries, style);
  return shown.known ? { num: shown.text, raised: !!shown.superscript, known: true } : { num: String(n), raised: true, known: false };
}
