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
  figure: Map<string, string>; // a circuit's, histogram's or image's figure number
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

// Things in raw LaTeX that take a number, in the order they appear. A figure
// or table takes its number at each \caption inside it, as in LaTeX, so one
// with no caption has none; a subfigure's caption numbers the subfigure. A
// float is a group: once it ends, a \label takes the number from before it
// again (checked with pdfLaTeX, 2026-12-06).
const RAW_COUNTED =
  /(?:^|\n)[ \t]*\\(?<sec>section|subsection|subsubsection)(?<secStar>\*?)|\\begin\{(?<begin>equation|figure|table|subfigure)(?<beginStar>\*?)\}|\\end\{(?<end>figure|table|subfigure)\*?\}|(?<caption>\\caption)(?![A-Za-z@*])|\\label\{(?<label>[^{}]*)\}/g;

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
    } else if (b.kind === 'circuit' || b.kind === 'histogram' || b.kind === 'image' || b.kind === 'bloch') {
      // Numbered only with a caption, as LaTeX numbers a figure at its
      // \caption (his pick of 2026-12-06); a label without one takes the
      // number from before the figure, as in LaTeX, and so does any label
      // after the figure.
      const before = current;
      if (b.caption?.length) figure.set(b.id, (current = String(++fig)));
      if (b.label) labels.set(b.label, current);
      current = before;
    } else if (b.kind === 'raw') {
      let float: 'figure' | 'table' | null = null;
      let outside = current; // the number from before the float
      let sub = 0;
      for (const m of b.latex.matchAll(RAW_COUNTED)) {
        const g = m.groups!;
        if (g.sec && !g.secStar) stepSection(SECTION_LEVEL[g.sec]);
        else if (g.begin === 'equation' && !g.beginStar) current = String(++eq);
        else if (g.begin === 'figure' || g.begin === 'table') {
          float = g.begin;
          outside = current;
        }
        else if (g.begin === 'subfigure') sub++;
        else if (g.end === 'subfigure') sub = Math.max(0, sub - 1);
        else if (g.end) {
          float = null;
          current = outside;
        }
        else if (g.caption && float && !sub) current = String(float === 'figure' ? ++fig : ++tab);
        else if (g.label !== undefined) labels.set(g.label, current);
      }
    }
  }
  return { heading, equation, figure, labels };
}
