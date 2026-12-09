// Drawing LaTeX with KaTeX, as the PDF will show it.

import katex from 'katex';
import { alignRows } from '../latex/numbering.ts';

// KaTeX's HTML for some LaTeX, or null when KaTeX can't draw it.
export function mathHtml(latex: string, display: boolean): string | null {
  try {
    return katex.renderToString(latex, { displayMode: display, throwOnError: true });
  } catch {
    return null;
  }
}

// KaTeX doesn't know \label, or amsthm's \qedhere (which prints nothing
// itself: it puts a proof's box on that line). It knows \nonumber only
// inside align, where it keeps KaTeX from numbering a row by itself.
const withoutLabels = (latex: string) => latex.replace(/\\label\{[^{}]*\}/g, '').replace(/\\qedhere\b/g, '');
const withoutNonumber = (latex: string) => latex.replace(/\\nonumber\b|\\notag\b/g, '');

// An equation block as KaTeX should draw it, with its numbers: the LaTeX to
// draw, and the number shown at the right edge (for a one-line equation).
export function equationShown(
  env: 'equation' | 'align',
  numbered: boolean,
  latex: string,
  nums: (string | null)[],
): { shown: string; column: string } {
  const clean = withoutLabels(latex);
  if (env === 'align') {
    // Each numbered row gets its number as a KaTeX tag; the others keep
    // their \nonumber.
    const rows = alignRows(clean);
    const tagged = numbered && rows.length === nums.length;
    return {
      shown: tagged
        ? `\\begin{align}${rows.map((r, i) => (nums[i] ? `${r}\\tag{${nums[i]}}` : r)).join('\\\\')}\\end{align}`
        : `\\begin{aligned}${withoutNonumber(clean)}\\end{aligned}`,
      column: '',
    };
  }
  return { shown: withoutNonumber(clean), column: nums[0] ? `(${nums[0]})` : '' };
}
