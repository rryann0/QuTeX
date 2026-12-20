// The app adds a \usepackage line to the preamble when a block needs a
// package the preamble doesn't load (docs/SPEC.md, "The preamble"), and
// never removes one. Only blocks typed or changed count: opening a file
// changes nothing in it, and undo and redo add nothing. The window applies
// it after each change and says so in a notice at the bottom of the window.

import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { provides } from '../latex/preamble.ts';
import type { Package } from '../latex/preamble.ts';
import { CIRCUIT_PACKAGES } from '../latex/circuit.ts';
import { HISTOGRAM_PACKAGES } from '../latex/histogram.ts';
import { IMAGE_PACKAGES } from '../latex/image.ts';
import { BLOCH_PACKAGES } from '../latex/bloch.ts';
import { tablePackages } from '../latex/table.ts';
import type { TableData } from '../latex/table.ts';

const KET = /\\(ket|bra|braket|Ket|Bra|Braket)(?![A-Za-z])/;
// amsmath's in inline math: its matrices and cases (the |ψ⟩ menu puts a
// gate's pmatrix at the caret), and the commands MathLive writes.
const AMS = /\\begin\{(pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|matrix|smallmatrix|cases|aligned|gathered)\}|\\(text|dfrac|tfrac|binom|operatorname)(?![A-Za-z])/;

function mergesRows(table: PMNode): boolean {
  let has = false;
  table.descendants((n) => void (has ||= n.type.name === 'tableCell' && n.attrs.rowspan > 1));
  return has;
}

// What a top-level block needs: amsmath for an equation (equation*, align),
// \eqref and amsmath's own in inline math, braket for \ket and \bra in math,
// enumitem for a lettered list, TikZ, quantikz2 and adjustbox for a circuit,
// pgfplots for a histogram, graphicx for an image, and what a table's rules,
// merged cells, columns and box take.
export function nodeNeeds(node: PMNode): Package[] {
  const needs = new Set<Package>();
  const math = (latex: unknown) => {
    if (typeof latex === 'string' && KET.test(latex)) needs.add('braket');
    if (typeof latex === 'string' && AMS.test(latex)) needs.add('amsmath');
  };
  const visit = (n: PMNode) => {
    const a = n.attrs;
    if (n.type.name === 'equation' && String(a.latex).trim() !== '') {
      needs.add('amsmath');
      math(a.latex);
    } else if (n.type.name === 'math') math(a.latex);
    else if (n.type.name === 'ref' && a.command === 'eqref') needs.add('amsmath');
    else if (n.type.name === 'list' && a.style === 'lettered') needs.add('enumitem');
    else if (n.type.name === 'circuit') for (const p of CIRCUIT_PACKAGES) needs.add(p);
    else if (n.type.name === 'histogram') for (const p of HISTOGRAM_PACKAGES) needs.add(p);
    else if (n.type.name === 'image') for (const p of IMAGE_PACKAGES) needs.add(p);
    else if (n.type.name === 'bloch') for (const p of BLOCH_PACKAGES) needs.add(p);
    else if (n.type.name === 'table') for (const p of tablePackages(a as unknown as TableData, mergesRows(n))) needs.add(p);
  };
  visit(node);
  node.descendants((n) => void visit(n));
  return [...needs];
}

// The packages the blocks a change touched need and the preamble doesn't
// give yet. `after`: the document once the change (and anything appended to
// it) is applied.
export function missingAfter(tr: Transaction, after: PMNode, preamble: string | null): Package[] {
  if (preamble === null || !tr.docChanged || tr.getMeta('history$')) return [];
  // A block the change didn't touch is the same node as before.
  const before = new Set<PMNode>();
  tr.before.forEach((n) => void before.add(n));
  const needed = new Set<Package>();
  after.forEach((n) => {
    if (!before.has(n)) for (const p of nodeNeeds(n)) needed.add(p);
  });
  return [...needed].filter((p) => !provides(preamble, p));
}
