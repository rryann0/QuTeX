// The numbers LaTeX's article class gives sections, equations, figures,
// tables and theorem-like environments, worked out from the blocks the same
// way, so the editor can show "Section 2" and "(3)" before the PDF is
// compiled. IEEEtran and REVTeX number sections their own way (front.ts,
// checked against their PDFs and .aux on 2026-12-07): I, A, 1) and \ref
// I-A1 in IEEE; I, A, 1 and \ref I A 1 in REVTeX; none in REVTeX's PRL.
//
// As in LaTeX, a \label takes the number of the last thing numbered, and an
// environment is a group: once it ends, a \label takes the number from before
// it again. So a label after an equation, a figure or a theorem gets the
// section's number, as pdfLaTeX's .aux shows (checked 2026-12-06 and
// 2026-12-07, tests/numbering.test.ts).

import type { Block, Inline } from './model.ts';
import { findEnvEnd, lineContentEnd } from './scan.ts';
import { lookOf } from './front.ts';
import { isProof, noteIn, theoremsOf } from './theorem.ts';
import { refNames } from './crossref.ts';
import type { Marked, RefNames } from './crossref.ts';
import { unnumberedHeadings } from './headingStyle.ts';
import { footnotesOf, letter } from './footnotes.ts';
import { ListCount, listDefaults } from './listLabel.ts';
import type { ListDefaults } from './listLabel.ts';
import type { Footnotes } from './footnotes.ts';
import { roman } from './roman.ts';
import type { Theorems } from './theorem.ts';
import type { Look } from './front.ts';

export interface Numbers {
  // Per block: the heading's number ("2.1"), or the equation's numbers, one
  // per numbered row (an align can have several, or none).
  heading: Map<string, string>;
  equation: Map<string, (string | null)[]>;
  figure: Map<string, string>; // a circuit's, histogram's or image's figure number
  table: Map<string, string>; // a table block's number: 1, or I in IEEE and REVTeX
  theorem: Map<string, string>; // a theorem block's number; none for a proof or \newtheorem*
  labels: Map<string, string>; // label -> number, for \ref and \eqref
  counters: Map<string, string>; // label -> the counter its number is from, for \cref and \autoref
  kinds: Map<string, string>; // label -> "appendix", or the theorem's environment
  // Each footnote's count, or its letter in a REVTeX float, in order; those in
  // raw LaTeX only counted.
  footnotes: (number | string)[];
  // A list's items' labels, as LaTeX: null for one with its own, and for
  // those the editor marks by itself.
  items: Map<string, (string | null)[]>;
}

// What the preamble says about counting: the theorem-like environments
// \newtheorem makes, and counters numbered within a section.
export interface Counting {
  // Environment -> the counter it steps; null for \newtheorem* (no number).
  theorems: Map<string, string | null>;
  // Counter -> the sectioning level it restarts at and is printed under
  // (1 section, 2 subsection): \newtheorem{lemma}{Lemma}[section] or
  // \numberwithin{equation}{section}.
  within: Map<string, number>;
  // How the class numbers sections; arabic (article's 1, 1.1) when not given.
  sections?: Look['sections'];
  // IEEEtran and REVTeX number tables I, II, III (their \thetable is \Roman).
  romanTables?: boolean;
  // Heading levels whose number isn't printed (titlesec, an empty label).
  unnumbered?: Set<number>;
  // How theorems print: each kind's name and style, and the look (theorem.ts).
  thms: Theorems;
  // What \cref and \autoref call things.
  names: RefNames;
  footnotes: Footnotes;
  lists: ListDefaults;
}

const alph = (n: number) => (n >= 1 && n <= 26 ? String.fromCharCode(64 + n) : String(n));

// A section's number as \ref prints it (\thesection, \thesubsection, …) and
// as its heading shows it: "2.1" and "2.1" in article; "I-A" and "A." in
// IEEE, "1)" at the third level; "I A" (thin spaces) and "A." in REVTeX.
//
// After \appendix sections are lettered: A, A.1 in article; "Appendix A"
// over the title in IEEE (\appendices; its \appendix is one appendix, whose
// \section titles it doesn't print); "Appendix A:" and 1., a. under it in
// REVTeX, "Appendix:" with \appendix* (their PDFs and .aux, 2026-12-18).
export type Appendix = 'appendix' | 'appendix*' | 'appendices';
export function sectionNumber(sec: number[], level: number, style: Look['sections'] = 'arabic', app: Appendix | null = null): { label: string; shown: string } {
  if (style === 'ieee') {
    const parts = [(app ? alph : roman)(sec[0]), alph(sec[1]), String(sec[2])].slice(0, level);
    const last = parts[level - 1];
    if (app === 'appendix' && level > 1) parts.shift();
    const label = level < 3 ? parts.join('-') : parts.slice(0, -1).join('-') + last;
    return { label, shown: level === 3 ? `${last})` : app && level === 1 ? `Appendix ${last}` : `${last}.` };
  }
  if (style === 'revtex') {
    const top = app === 'appendix*' ? '' : alph(sec[0]);
    const parts = (app ? [top, String(sec[1]), alph(sec[2]).toLowerCase()] : [roman(sec[0]), alph(sec[1]), String(sec[2])]).slice(0, level);
    return { label: parts.join('\u2009'), shown: app && level === 1 ? `Appendix${top && ` ${top}`}:` : `${parts[level - 1]}.` };
  }
  const label = [app ? alph(sec[0]) : sec[0], ...sec.slice(1, level)].join('.');
  return { label, shown: label };
}

const LEVELS: Record<string, number> = { section: 1, subsection: 2, subsubsection: 3 };

// The preamble without its comments.
const uncommented = (s: string) => s.replace(/(?<!\\)%[^\n]*/g, '');

export function counting(preamble: string | null): Counting {
  const theorems = new Map<string, string | null>();
  const within = new Map<string, number>();
  const text = uncommented(preamble ?? '');
  const thms = theoremsOf(preamble);
  for (const k of thms.kinds.values()) {
    theorems.set(k.env, k.counter);
    const level = k.within ? LEVELS[k.within] : undefined;
    if (level) within.set(k.env, level);
  }
  for (const m of text.matchAll(/\\(?:numberwithin|counterwithin)\s*\{(\w+)\}\s*\{(\w+)\}/g)) {
    const level = LEVELS[m[2]];
    if (level) within.set(m[1], level);
  }
  const look = lookOf(preamble);
  return { theorems, within, sections: look.sections, romanTables: look.cls === 'ieee' || look.cls === 'revtex', thms, names: refNames(preamble ?? '', look.cls === 'revtex'), unnumbered: unnumberedHeadings(preamble ?? ''), footnotes: footnotesOf(preamble), lists: listDefaults(preamble ?? '') };
}

const LABEL = /\\label\{([^{}]*)\}/g;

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
const TAG = /\\tag\*?\s*\{([^{}]*)\}/;

// Display math environments that number their rows, in raw LaTeX: the
// first kind one number, the second one per row.
const ONE_ROW = new Set(['equation', 'multline']);
const ROWS = new Set(['align', 'gather', 'eqnarray', 'flalign', 'alignat']);

// What raw LaTeX holds that numbering reads, in order. Sections count only
// at the start of a line, as the reader makes them blocks there.
const RAW_TOKENS =
  /\\(?<app>appendix\*?|appendices)(?![A-Za-z])|(?:^|\n)[ \t]*\\(?<sec>section|subsection|subsubsection)(?<secStar>\*?)(?![A-Za-z])|\\begin\{(?<begin>[^{}]+)\}|\\end\{(?<end>[^{}]+)\}|(?<caption>\\caption)(?![A-Za-z@*])|(?<note>\\footnote(?:mark)?)(?![A-Za-z@]|\s*\[)|\\(?<set>set|addto)counter\s*\{footnote\}\s*\{\s*(?<to>-?\d+)\s*\}|\\label\{(?<label>[^{}]*)\}|(?<!\\)%[^\n]*/g;

export function numbering(blocks: Block[], count: Counting = counting(null)): Numbers {
  const heading = new Map<string, string>();
  const equation = new Map<string, (string | null)[]>();
  const figure = new Map<string, string>();
  const table = new Map<string, string>();
  const theorem = new Map<string, string>();
  const labels = new Map<string, string>();
  const labelCounters = new Map<string, string>();
  const kinds = new Map<string, string>();
  const sec = [0, 0, 0];
  const counters = new Map<string, number>();
  // As in LaTeX, a \label takes the number of the last thing numbered.
  let current: Marked = { n: '', counter: 'section' };
  const mark = (label: string) => {
    labels.set(label, current.n);
    labelCounters.set(label, current.counter);
    if (current.kind) kinds.set(label, current.kind);
  };
  let app: Appendix | null = null; // once \appendix has come

  // The counter stepped and printed as LaTeX's \the<counter> would.
  const step = (counter: string): string => {
    const n = (counters.get(counter) ?? 0) + 1;
    counters.set(counter, n);
    const level = count.within.get(counter);
    const shown = counter === 'table' && count.romanTables ? roman(n) : String(n);
    if (level) return `${sectionNumber(sec, level, count.sections, app).label}.${shown}`;
    // REVTeX's appendices number their equations (A1), and \appendix*'s (A.1).
    if (app && counter === 'equation' && count.sections === 'revtex') return `${app === 'appendix*' ? 'A.' : alph(sec[0])}${shown}`;
    return shown;
  };
  const stepTo = (counter: string, kind?: string): string => {
    current = { n: step(counter), counter, kind };
    return current.n;
  };
  const startAppendix = (kind: Appendix) => {
    if (count.sections === 'none') return;
    app = kind;
    sec.fill(0);
    if (kind === 'appendix' && count.sections === 'ieee') {
      sec[0] = 1;
      current = { n: 'A', counter: 'appendix', kind: 'appendix' };
    }
  };
  // A numbered section's heading text ("2.1", "A."); null when the class
  // numbers none (PRL), where, as for \section*, nothing is stepped.
  const stepSection = (level: number): string | null => {
    if (count.sections === 'none' || (level === 1 && app === 'appendix' && count.sections === 'ieee')) return null;
    if (level === 1 && app && count.sections === 'revtex') counters.set('equation', 0);
    sec[level - 1]++;
    for (let k = level; k < 3; k++) sec[k] = 0;
    // Counters numbered within this level or a deeper one start again.
    for (const [counter, within] of count.within) if (within >= level) counters.set(counter, 0);
    const n = sectionNumber(sec, level, count.sections, app);
    current = { n: n.label, counter: level === 1 ? (app ? 'appendix' : 'section') : level === 2 ? 'subsection' : 'subsubsection', kind: app ? 'appendix' : undefined };
    return n.shown;
  };
  // A numbered display's rows: each row's number (null when it has none),
  // labels in a row taking its number.
  const displayRows = (rows: string[], numbered: boolean): (string | null)[] =>
    rows.map((row) => {
      const tag = TAG.exec(row);
      let n: string | null = null;
      if (tag) n = tag[1];
      else if (numbered && !unnumberedRow(row)) n = step('equation');
      if (n !== null) current = { n, counter: 'equation' };
      for (const m of row.matchAll(LABEL)) mark(m[1]);
      return n;
    });

  // A \label kept as a piece of a paragraph takes the number from before it;
  // in a numbered list, the last item's LaTeX numbered.
  // A footnote steps its own counter wherever it is.
  const footnotes: (number | string)[] = [];
  let note = 0;
  const textOf = (nodes: Inline[], float = false) => {
    let own = 0;
    for (const n of nodes) {
      if (n.type === 'footnote') {
        const lettered = float && count.footnotes.floats ? letter(++own) : null;
        footnotes.push(lettered ?? ++note);
        const before = current;
        if (lettered || !count.footnotes.inList) current = { n: lettered ?? count.footnotes.print(note), counter: 'footnote' };
        textOf(n.content);
        current = before;
      } else if (n.type === 'tex') {
        if (/^\\footnote(mark)?(?![A-Za-z@]|\s*\[)/.test(n.latex)) note++;
        else for (const m of n.latex.matchAll(LABEL)) mark(m[1]);
      }
    }
  };
  const lists = new ListCount(count.lists, count.names.macros);
  const items = new Map<string, (string | null)[]>();
  const walk = (blocks: Block[]) => {
    for (const b of blocks) {
      if (b.kind === 'theorem') {
        // An environment: its number (a kind the preamble doesn't define, as
        // one from a file \input there, counts on its own), then its body.
        const before = current;
        const counter = count.theorems.has(b.env) ? count.theorems.get(b.env)! : isProof(b.env) ? null : b.env;
        if (counter) theorem.set(b.id, stepTo(counter, b.env));
        const label = b.label ?? noteIn(b.note ?? null, count.thms).label;
        if (label) mark(label);
        walk(b.blocks);
        current = before;
      } else if (b.kind === 'heading') {
        const shown = b.numbered ? stepSection(b.level) : null;
        if (shown !== null && !count.unnumbered?.has(b.level)) heading.set(b.id, shown);
        if (b.label) mark(b.label);
        textOf(b.content);
      } else if (b.kind === 'equation') {
        const before = current;
        const rows = b.env === 'align' ? alignRows(b.latex) : [b.latex];
        const nums = displayRows(rows, b.numbered);
        if (b.label) mark(b.label);
        if (b.numbered) equation.set(b.id, nums);
        current = before; // the environment ends: a group
      } else if (b.kind === 'circuit' || b.kind === 'histogram' || b.kind === 'image' || b.kind === 'bloch') {
        // Numbered only with a caption, as LaTeX numbers a figure at its
        // \caption (his pick of 2026-12-06); a label without one takes the
        // number from before the figure, as in LaTeX, and so does any label
        // after the figure.
        const before = current;
        // A picture in a table float is numbered as a table.
        if (b.caption?.length) (b.kind === 'image' && b.float === 'table' ? table : figure).set(b.id, stepTo(b.kind === 'image' && b.float === 'table' ? 'table' : 'figure'));
        if (b.label) mark(b.label);
        textOf(b.caption ?? [], true);
        current = before;
      } else if (b.kind === 'table') {
        // The same for a table, on its own counter.
        const before = current;
        if (b.caption?.length) table.set(b.id, stepTo('table'));
        if (b.label) mark(b.label);
        textOf(b.caption ?? [], true);
        current = before;
      } else if (b.kind === 'paragraph') textOf([...(b.runIn ?? []), ...b.content]);
      else if (b.kind === 'abstract') b.paragraphs.forEach((p) => textOf(p));
      else if (b.kind === 'list') {
        const before = current;
        const counted = lists.list(b.list);
        const shown = b.list.items.map((it) => {
          const { label, ref } = counted.item(it.label !== undefined);
          if (ref !== null) current = { n: ref, counter: 'item' };
          textOf(it.content);
          walk(it.blocks ?? []);
          return label;
        });
        counted.end();
        if (shown.some((l) => l !== null)) items.set(b.id, shown);
        current = before;
      }
      else if (b.kind === 'raw') {
        // Each environment keeps the number from before it, given back at its
        // end; a float's \caption steps its counter, outside a subfigure.
        const groups: { name: string; before: Marked }[] = [];
        const inFloat = () => {
          for (let g = groups.length - 1; g >= 0; g--) {
            const name = groups[g].name.replace(/\*$/, '');
            if (name === 'subfigure' || name === 'subtable') return null;
            if (name === 'figure' || name === 'table') return name;
          }
          return null;
        };
        const latex = b.latex;
        const tokens = new RegExp(RAW_TOKENS.source, 'g');
        let m: RegExpExecArray | null;
        while ((m = tokens.exec(latex))) {
          const g = m.groups!;
          if (g.app) startAppendix(g.app as Appendix);
          else if (g.note) {
            // A minipage letters its own, and so does a REVTeX float.
            if (!groups.some((x) => x.name === 'minipage' || (count.footnotes.floats && /^(?:figure|table)\*?$/.test(x.name)))) note++;
          } else if (g.set) note = Number(g.to) + (g.set === 'addto' ? note : 0);
          else if (g.sec) {
            if (!g.secStar) stepSection(LEVELS[g.sec]);
          } else if (g.begin !== undefined) {
            const name = g.begin.trim();
            const bare = name.replace(/\*$/, '');
            if (ONE_ROW.has(bare) || ROWS.has(bare)) {
              const end = findEnvEnd(latex, m.index + m[0].length, name);
              if (!end) continue;
              const inner = latex.slice(m.index + m[0].length, end.start);
              const before = current;
              displayRows(ROWS.has(bare) ? alignRows(inner) : [inner], name === bare);
              current = before;
              tokens.lastIndex = end.end;
              continue;
            }
            groups.push({ name, before: current });
            const counter = count.theorems.get(name);
            if (counter) stepTo(counter, name);
          } else if (g.end !== undefined) {
            const name = g.end.trim();
            const open = groups.map((x) => x.name).lastIndexOf(name);
            if (open !== -1) {
              current = groups[open].before;
              groups.length = open;
            }
          } else if (g.caption) {
            const float = inFloat();
            if (float) stepTo(float);
          } else if (g.label !== undefined) mark(g.label);
        }
      }
    }
  };
  walk(blocks);
  return { heading, equation, figure, table, theorem, labels, counters: labelCounters, kinds, footnotes, items };
}
