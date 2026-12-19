// A list item's own label, \item[(i)] (docs/SPEC.md, "List").

import { noteFits } from './theorem.ts';

// Can it be written between [ and ]? It is read back from one line.
export const itemLabelProblem = (label: string): string | null =>
  !noteFits(label) || /[%\n]/.test(label) ? 'LaTeX can’t take this here: a ] outside braces, a brace left open, or a %.' : null;

const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix'];
const roman = (n: number) => 'x'.repeat(Math.floor(n / 10)) + ROMAN[n % 10];
const ROMANS = Array.from({ length: 40 }, (_, n) => roman(n));

// The label ↩ gives the item after one labelled `label`: (ii) after (i),
// (b) after (a), G3 after G2; one that doesn't count ($\bullet$) again.
// `above`: the label before it, which tells (i) after (h) from a first (i).
export function nextItemLabel(label: string, above: string | null = null): string {
  const m = /^(|.*?[^A-Za-z0-9\\]|.*?(?=\d))(\d+|[A-Za-z]+)([^A-Za-z0-9]*)$/.exec(label);
  if (!m) return label;
  const [, before, count, after] = m;
  const put = (s: string) => `${before}${s}${after}`;
  if (/^\d/.test(count)) return put(String(Number(count) + 1));
  const low = count.toLowerCase();
  const asTyped = (s: string) => put(low === count ? s : s.toUpperCase());
  const n = low === count || low.toUpperCase() === count ? ROMANS.indexOf(low) : -1;
  const letter = count.length === 1 && low < 'z';
  const follows = letter && above === put(String.fromCharCode(count.charCodeAt(0) - 1));
  if (n > 0 && n < 39 && !follows) return asTyped(roman(n + 1));
  return letter ? put(String.fromCharCode(count.charCodeAt(0) + 1)) : label;
}
