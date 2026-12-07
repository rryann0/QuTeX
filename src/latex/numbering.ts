// The numbers LaTeX's article class gives sections, equations, figures and
// tables, worked out from the blocks the same way, so the editor can show
// "Section 2" and "(3)" before the PDF is compiled.

import type { Block } from './model.ts';
import { lineContentEnd } from './scan.ts';

export interface Numbers {
  // Per block: the heading's number ("2.1"), or the equation's numbers, one
  // per numbered row (an align can have several, or none).
  heading: Map<string, string>;
  equation: Map<string, (string | null)[]>;
  figure: Map<string, string>; // a circuit's or histogram's figure number
  labels: Map<string, string>; // label -> number, for \ref and \eqref
}

const LABEL = /\\label\{([^{}]*)\}/;

// The rows of an align: split at \\ outside braces and nested environments.
export function alignRows(latex: string): string[] {
  const rows: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < latex.length; i++) {
    const c = latex[i];
    if (c === '%') i = lineContentEnd(latex, i);
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (latex.startsWith('\\begin{', i)) depth++;
    else if (latex.startsWith('\\end{', i)) depth--;
    else if (c === '\\') {
      if (latex[i + 1] === '\\' && depth === 0) {
        rows.push(latex.slice(start, i));
        start = i + 2;
      }
      i++;
    }
  }
  rows.push(latex.slice(start));
  // A trailing \\ doesn't make an empty numbered row.
  if (rows.length > 1 && rows[rows.length - 1].trim() === '') rows.pop();
  return rows;
}

const unnumberedRow = (row: string) => /\\(nonumber|notag)\b/.test(row);

const SECTION_LEVEL: Record<string, number> = { section: 1, subsection: 2, subsubsection: 3 };

// Things in raw LaTeX that take a number, in the order they appear.
const RAW_COUNTED =
  /(?:^|\n)[ \t]*\\(section|subsection|subsubsection)(\*?)|\\begin\{(equation|figure|table)\*?\}|\\label\{([^{}]*)\}/g;

export function numbering(blocks: Block[]): Numbers {
  const heading = new Map<string, string>();
  const equation = new Map<string, (string | null)[]>();
  const figure = new Map<string, string>();
  const labels = new Map<string, string>();
  const sec = [0, 0, 0];
  let eq = 0;
  let fig = 0;
  let tab = 0;
  // As in LaTeX, a \label takes the number of the last thing numbered.
  let current = '';
  const stepSection = (level: number) => {
    sec[level - 1]++;
    for (let k = level; k < 3; k++) sec[k] = 0;
    return (current = sec.slice(0, level).join('.'));
  };
  for (const b of blocks) {
    if (b.kind === 'heading') {
      if (b.numbered) heading.set(b.id, stepSection(b.level));
      if (b.label) labels.set(b.label, current);
    } else if (b.kind === 'equation' && b.numbered) {
      const rows = b.env === 'align' ? alignRows(b.latex) : [b.latex];
      const nums = rows.map((row) => {
        if (b.env === 'align' && unnumberedRow(row)) return null;
        current = String(++eq);
        const label = LABEL.exec(row);
        if (label) labels.set(label[1], current);
        return current;
      });
      if (b.label) labels.set(b.label, current);
      equation.set(b.id, nums);
    } else if (b.kind === 'circuit' || b.kind === 'histogram') {
      current = String(++fig);
      figure.set(b.id, current);
      if (b.label) labels.set(b.label, current);
    } else if (b.kind === 'raw') {
      for (const m of b.latex.matchAll(RAW_COUNTED)) {
        if (m[1] && !m[2]) stepSection(SECTION_LEVEL[m[1]]);
        else if (m[3] === 'equation' && !m[0].includes('*')) current = String(++eq);
        else if (m[3] === 'figure') current = String(++fig);
        else if (m[3] === 'table') current = String(++tab);
        else if (m[4] !== undefined) labels.set(m[4], current);
      }
    }
  }
  return { heading, equation, figure, labels };
}
