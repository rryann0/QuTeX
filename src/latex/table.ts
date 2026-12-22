// A table (docs/SPEC.md, "Table"): a table or table* float holding one
// tabular, with its caption and label.
//
//   \begin{table}[ht]
//     \centering
//     \caption{Gates and the qubits they act on.}
//     \label{tab:gates}
//     \begin{tabular}{lcc}
//       \toprule
//       Gate & Qubits & Depth \\
//       \midrule
//       $H$  & 1      & 1     \\
//       CNOT & 2      & 1     \\
//       \bottomrule
//     \end{tabular}
//   \end{table}
//
// It has no marker lines: any table of this shape reads as one, so the
// tables in papers written elsewhere become table blocks. Around the tabular
// it may hold \centering, the caption and label (above or below it), a size
// (\small), the spacing lines papers set (\setlength{\tabcolsep}{4pt},
// \renewcommand{\arraystretch}{1.2}) and comments, kept as read and in their
// order, REVTeX's ruledtabular, and a box that scales it (\resizebox,
// \scalebox, adjustbox). The tabular may be a tabular* or a tabularx, or the
// contents of another file (\input). The columns are l, c, r, p{width}, m, b
// and X, with | and @{…} between them and >{\raggedright…} before them; the
// rules are \hline, \cline and booktabs' \toprule, \midrule, \bottomrule,
// \cmidrule and \addlinespace. Cells are merged with \multicolumn and
// \multirow. A cell holding more than the inline markup of a paragraph keeps
// its LaTeX. A note may stand under the tabular, a paragraph of its own, and
// more tabulars after the first, each on a line of its own; the box may be
// the paper's own command (\fitwidth{…}) and a column a type the paper
// defines (\newcolumntype). Anything else (another package's table, tabulars
// side by side) keeps the table raw LaTeX, so writing it fresh never changes
// what the PDF shows.

import type { Edges, Inline } from './model.ts';
import type { Package } from './preamble.ts';
import { edgesOf, normalize, parseInline, withEdges, writeInline } from './inline.ts';
import { findEnvEnd, isBlank, matchBrace, uncomment } from './scan.ts';

export type ColumnAlign = 'l' | 'c' | 'r';

// One column of the tabular's column list: l, c or r, or p{width}, a
// paragraph of the width given, set left as LaTeX sets it.
export interface TableColumn {
  align: ColumnAlign | 'p';
  width?: string; // p's width, as LaTeX: 3cm, 0.3\linewidth
  type?: 'm' | 'b' | 'X'; // another kind of paragraph: array's m{} and b{}, tabularx's X
  pre?: string; // array's >{\raggedright\arraybackslash}, between the braces
  letter?: string; // the paper's own type (\newcolumntype{C}{…}), written as it; the rest is what it stands for
}

export type RuleKind = 'hline' | 'cline' | 'toprule' | 'midrule' | 'bottomrule' | 'cmidrule' | 'addlinespace' | 'noalign';

// A rule between two rows (or above the first, or under the last), or a
// comment on a line of its own there.
export interface TableRule {
  kind: RuleKind | 'comment';
  text?: string; // the comment, with its %; what \noalign{…} holds
  span?: [number, number]; // \cline and \cmidrule: the first and last column it runs under, from 1
  trim?: string; // \cmidrule's (lr), without the parentheses
  width?: string; // \toprule[1pt], \cmidrule[0.5pt], \addlinespace[4pt]: between the brackets
}

// What \multicolumn and \multirow say of a cell: over how many columns and
// rows it goes.
export interface CellSpan {
  cols?: number;
  spec?: string; // \multicolumn's own column, as LaTeX: c, |c|, @{}l
  rows?: number;
  width?: string; // \multirow's width, when it isn't *
  vpos?: string; // \multirow's [t], without brackets
  fix?: string; // \multirow's shift, [2pt] after its width
}

// A cell: inline markup as in a paragraph, or LaTeX kept as it is.
export type TableCell = ({ content: Inline[] } | { latex: string }) & { span?: CellSpan };

export interface TableRow {
  cells: (TableCell | null)[]; // one for each column; null: a merged cell covers it
  space?: string; // \\[2pt]: the length between the brackets after the row's \\
}

// What sits around the tabular inside the float, in the file's order:
// \centering, the caption, the label, a tabular (the first, then each of
// `more`), the note under them, or a line kept as LaTeX (\small,
// \setlength{\tabcolsep}{4pt}; '' a blank line, which ends a paragraph).
// tight: a group's } right after the tabular, its box or another }, on the
// same line: a line end there would be a space beside the table, which moves
// a centred one.
export type FramePiece = 'centering' | 'caption' | 'label' | 'tabular' | 'note' | { latex: string; tight?: true };

// The file the tabular is in, when the table brings it in with \input.
export interface TableFile {
  path: string; // from the document's folder
  line: string; // what brings it in: \input{tables/gates}
  before: string; // the file's text around the tabular: comments, blank lines
  after: string;
}

export interface TableData {
  kind: 'table';
  placement: string | null; // the table's [ht], without brackets; null when it has none
  wide: boolean; // table*: across both columns of a two-column page
  frame: FramePiece[];
  caption?: Inline[];
  captionEdges?: Edges; // spaces at the ends of the caption's text
  label?: string;
  note?: Inline[]; // a paragraph under the tabulars: "Note: …"
  more?: GridData[]; // the tabulars after the first, in order
  ruled: boolean; // REVTeX's ruledtabular around the tabular
  // tabular* or tabularx, set to a width, when it isn't a plain tabular.
  env?: { name: 'tabular*' | 'tabularx'; width: string };
  position?: string; // the tabular's [t], without brackets
  // A box that scales it: what opens it (\resizebox{\linewidth}{!}{) and closes
  // it; before, after: a space beside the tabular in it (a line end with no %),
  // which the box scales with the table.
  box?: { open: string; close: string; before?: true; after?: true };
  file?: TableFile;
  // What stands around the table on its lines, kept as written: a center
  // around it (\begin{center} … \end{center}), a \vspace after \end{table}.
  around?: { before: string; after: string };
  columns: TableColumn[];
  // What the column list has before each column and after the last: '', |,
  // ||, @{}, as LaTeX. One more than the columns.
  seps: string[];
  rows: TableRow[];
  // The rules above each row and, last, under the last row. One more than the rows.
  rules: TableRule[][];
}

// A tabular's own parts: a table's first are its own fields, the others' are
// in `more`.
export type GridData = Pick<TableData, 'ruled' | 'env' | 'position' | 'box' | 'columns' | 'seps' | 'rows' | 'rules'>;
const GRID_KEYS = ['ruled', 'env', 'position', 'box', 'columns', 'seps', 'rows', 'rules'] as const;
const gridOf = (t: GridData): GridData => Object.fromEntries(GRID_KEYS.flatMap((k) => (t[k] === undefined ? [] : [[k, t[k]]]))) as unknown as GridData;

// The table with its tabular `k` in the first's place, and the first in its:
// the block's controls change the first, so they change the one holding the
// cursor between two of these. Done twice, it is the table again.
export function withGrid(t: TableData, k: number): TableData {
  if (!k || !t.more?.[k - 1]) return t;
  const more = [...t.more];
  const first = gridOf(t);
  const rest = Object.fromEntries(Object.entries(t).filter(([key]) => !(GRID_KEYS as readonly string[]).includes(key)));
  [more[k - 1]] = [first];
  return { ...rest, ...gridOf(t.more[k - 1]), more } as TableData;
}

// Between the rows, but not lines: a style of lines leaves them out of count.
export const UNDRAWN: TableRule['kind'][] = ['comment', 'noalign', 'addlinespace'];
export const BOOKTABS: RuleKind[] = ['toprule', 'midrule', 'bottomrule', 'cmidrule', 'addlinespace'];

// The packages a table needs: booktabs when one of its rules is booktabs',
// multirow for a cell over several rows, and those of its box and columns.
// A box of the paper's own (\fitwidth{…}) needs what its definition does.
export function tablePackages(t: Pick<TableData, 'rules' | 'env' | 'box' | 'columns' | 'more'>, multirow: boolean): Package[] {
  const out = new Set<Package>();
  if (multirow) out.add('multirow');
  for (const g of [t, ...(t.more ?? [])]) {
    if (g.rules.some((r) => r.some((x) => BOOKTABS.includes(x.kind as RuleKind)))) out.add('booktabs');
    // The paper's own column type is defined with the packages it needs.
    if (g.env?.name === 'tabularx') out.add('tabularx');
    else if (g.columns.some((c) => !c.letter && (c.pre || c.type))) out.add('array');
    if (g.box?.open.includes('adjustbox')) out.add('adjustbox');
    else if (/^\\(?:resizebox|scalebox)/.test(g.box?.open ?? '')) out.add('graphicx');
  }
  return [...out];
}

// ---- Merged cells --------------------------------------------------------------

// The cell over row `r`, column `c`: itself, or the merged one covering it.
export function cellOver(rows: TableRow[], r: number, c: number): { row: number; col: number } {
  for (let i = r; i >= 0; i--)
    for (let j = c; j >= 0; j--) {
      const span = rows[i].cells[j]?.span;
      if (rows[i].cells[j] && i + (span?.rows ?? 1) > r && j + (span?.cols ?? 1) > c) return { row: i, col: j };
    }
  return { row: r, col: c };
}

// The columns where a merged cell goes on from row `k` - 1 into row `k`.
const crossed = (rows: TableRow[], k: number): boolean[] =>
  rows[0].cells.map((_, c) => {
    const { row, col } = cellOver(rows, k - 1, c);
    return row + (rows[row].cells[col]?.span?.rows ?? 1) > k;
  });

// A \multicolumn's own column, its parts; null when it isn't one column.
export function specOf(spec: string): { column: TableColumn; left: string; right: string } | null {
  const r = readColumns(spec);
  return 'data' in r && r.data.columns.length === 1 ? { column: r.data.columns[0], left: r.data.seps[0], right: r.data.seps[1] } : null;
}

// ---- Reading -----------------------------------------------------------------

export type Read<T> = { data: T } | { why: string };

const SIZE = /^\\(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)(?![A-Za-z@])/;
const LENGTHS = 'tabcolsep|arraystretch|arrayrulewidth|extrarowheight|aboverulesep|belowrulesep|heavyrulewidth|lightrulewidth|doublerulesep';
// \setlength{\tabcolsep}{4pt}, \setlength\tabcolsep{4pt}, \renewcommand{\arraystretch}{1.2},
// \renewcommand\arraystretch{1.2}, \def\arraystretch{1.2}: one argument of plain text.
const SPACING = new RegExp(`^\\\\(?:setlength|renewcommand|def)\\s*(?:\\{\\s*\\\\(?:${LENGTHS})\\s*\\}|\\\\(?:${LENGTHS})(?![A-Za-z@]))\\s*\\{[^{}\\\\%]*\\}`);
// A label's key: one level of braces may be in it (tab_{BH}).
const LABEL = /^[^{}\\%]*(?:\{[^{}\\%]*\}[^{}\\%]*)*$/;
// A label at the end or the start of the caption's text, as papers put
// them: \caption{Gates.\label{tab:gates}}, \caption{\label{tab:gates}Gates.}.
export const LABEL_IN_CAPTION = /\s*\\label\{([^{}\\%]*)\}\s*$|^\s*\\label\{([^{}\\%]*)\}\s*/;

// Other lines that may stand around the tabular, kept as they are.
const KEPT =
  /^(?:\\(?:begingroup|endgroup|par|smallskip|medskip|bigskip|raggedright|raggedleft|noindent|selectfont)(?![A-Za-z@])|\\vspace\*?\s*\{[^{}%]*\}|\\(?:begin|end)\{center\}|\\fontsize\s*\{[^{}%]*\}\s*\{[^{}%]*\}|\\arrayrulecolor\s*(?:\[[^\]%]*\]\s*)?\{[^{}%]*\}|[{}])/;
// A command the table defines for its cells: \newcommand{\tc}[2]{…}.
const DEF = /^\\(?:re|provide)?newcommand\*?\s*(?:\{\s*\\[A-Za-z@]+\s*\}|\\[A-Za-z@]+)\s*(?:\[\d\]\s*)?(?:\[[^\]%]*\]\s*)?\{/;

// In a table read with the text of the file it brings in (inputs.ts), what
// stands where its \input did: the file's path, that line, then its text.
export const FILE_IN = { start: '\u0001', mid: '\u0002', end: '\u0003' };

// The tabular at `i`, with what is right around it.
// lines: a size or spacing line inside its box, before it; the table takes
// it into its frame, as it sets the same there.
type Grid = Pick<TableData, 'ruled' | 'env' | 'position' | 'box' | 'file'> & { spec: string; body: string; lines?: string[] };

// Whether what follows the last tabular in `frame` is on a line of its own:
// after a blank line or \par, or after a tabular scaled to the line's width.
function brokenAfter(frame: FramePiece[], last: Grid): boolean {
  const after = frame.slice(frame.lastIndexOf('tabular') + 1);
  return after.some((p) => typeof p === 'object' && (p.latex === '' || p.latex === '\\par')) || /^\\resizebox\*?\s*\{\\(?:line|column|text)width\}/.test(last.box?.open ?? '');
}

// The table for a table environment's contents (between its \begin line's
// placement and \end), or why it stays raw LaTeX.
const STRAY = /^[.,;:]+$/;

export function readTableWhy(env: 'table' | 'table*', placement: string | null, inner: string): Read<TableData> {
  let frame: FramePiece[] = [];
  let captionLatex: string | null = null;
  let captionEdges: Edges | undefined;
  let label: string | undefined;
  let note: Inline[] | undefined;
  const grids: Grid[] = [];
  let i = 0;
  const argument = (open: number): { text: string; next: number } | null => {
    if (inner[open] !== '{') return null;
    const close = matchBrace(inner, open);
    return close === null ? null : { text: inner.slice(open + 1, close), next: close + 1 };
  };
  for (;;) {
    // Blank lines print nothing around one tabular: what stands around it
    // ends its own paragraph. After one, they are kept: they put what follows
    // on a line of its own.
    const gap = /^\s*/.exec(inner.slice(i))![0];
    if (grids.length && /\n[ \t]*\r?\n/.test(gap)) frame.push({ latex: '' });
    i += gap.length;
    if (i >= inner.length) break;
    const rest = inner.slice(i);
    if (rest[0] === '%') {
      const text = /^.*/.exec(rest)![0];
      if (text.trim() !== '%') frame.push({ latex: text.trimEnd() });
      i += text.length;
      continue;
    }
    const line = SIZE.exec(rest) ?? SPACING.exec(rest) ?? KEPT.exec(rest);
    if (line) {
      const last = frame.at(-1);
      const tight = line[0] === '}' && (last === 'tabular' || (typeof last === 'object' && last.tight)) && /\S$/.test(inner.slice(0, i).replace(/(?:%[^\n]*\n[ \t]*)+$/, ''));
      frame.push({ latex: line[0], ...(tight && { tight: true as const }) });
      i += line[0].length;
      continue;
    }
    const def = DEF.exec(rest);
    if (def) {
      const close = matchBrace(inner, i + def[0].length - 1);
      if (close === null) return { why: 'a \\newcommand that isn’t closed' };
      frame.push({ latex: inner.slice(i, close + 1) });
      i = close + 1;
      continue;
    }
    // A stray mark before the tabular (\caption{…}.), kept as written. It
    // starts a paragraph the tabular joins; TeX is between paragraphs before
    // it, so the line end the writer puts in front of it is no space. One
    // only: a second would follow text, where a line end is one.
    const stray = !grids.length && /^[.,;:]+(?=\s|$)/.exec(rest);
    if (stray && !frame.some((p) => typeof p === 'object' && STRAY.test(p.latex))) {
      frame.push({ latex: stray[0] });
      i += stray[0].length;
      continue;
    }
    const word = /^\\([A-Za-z]+)(?![A-Za-z@])/.exec(rest);
    const name = word?.[1];
    const at = i + (word?.[0].length ?? 0);
    if (name === 'centering') {
      if (frame.includes('centering')) return { why: 'two \\centering' };
      frame.push('centering');
      i = at;
    } else if (name === 'caption') {
      if (captionLatex !== null || frame.includes('label')) return { why: 'the caption after the label' };
      const arg = argument(at);
      if (!arg) return { why: 'a caption with a short form' };
      captionLatex = arg.text;
      captionEdges = edgesOf(arg.text);
      const inside = LABEL_IN_CAPTION.exec(captionLatex);
      if (inside) {
        captionLatex = captionLatex.slice(0, inside.index) + captionLatex.slice(inside.index + inside[0].length);
        if (/\\label(?![A-Za-z@])/.test(captionLatex)) return { why: 'two labels' };
        label = inside[1] ?? inside[2];
        frame.push('caption', 'label');
      } else frame.push('caption');
      i = arg.next;
    } else if (name === 'label') {
      if (frame.includes('label')) return { why: 'two labels' };
      const arg = argument(at);
      if (!arg || !LABEL.test(arg.text)) return { why: 'a label that isn’t plain' };
      label = arg.text;
      frame.push('label');
      i = arg.next;
    } else {
      const found = readGrid(inner, i);
      // Text under the tabulars, a paragraph of its own to the table's end:
      // its note, as the inline markup of a paragraph.
      if ('why' in found) {
        const text = parseInline(rest, 'strict');
        const last = grids.at(-1);
        if (!last || !text?.length || !brokenAfter(frame, last)) return grids.length ? { why: 'text beside the tabular' } : found;
        if (frame.lastIndexOf('caption') > frame.lastIndexOf('tabular')) return { why: 'a note under the caption' };
        note = text;
        frame.push('note');
        i = inner.length;
        continue;
      }
      const last = grids.at(-1);
      if (last && !brokenAfter(frame, last)) return { why: 'tabulars side by side' };
      if (last && found.data.grid.file) return { why: 'a second tabular from a file' };
      const { lines = [], ...read } = found.data.grid;
      grids.push(read);
      frame.push(...lines.map((latex) => ({ latex })), 'tabular');
      i = found.data.next;
    }
  }
  if (!grids.length) return { why: 'no tabular' };
  // The blank lines kept are the ones before a tabular or the note.
  frame = frame.filter((p, k) => !(typeof p === 'object' && p.latex === '') || frame.slice(k).some((q) => q === 'tabular' || q === 'note'));
  const read: (GridData & { file?: TableFile })[] = [];
  for (const { spec, body: text, ...around } of grids) {
    const cols = readColumns(spec);
    if ('why' in cols) return cols;
    const body = readBody(text, cols.data);
    if ('why' in body) return body;
    read.push({ ...around, ...cols.data, ...body.data });
  }
  let caption: Inline[] | undefined;
  if (captionLatex !== null) {
    const parsed = parseInline(captionLatex);
    if (!parsed) return { why: 'a caption beyond inline markup' };
    caption = parsed;
    // An empty \caption{} still numbers the table: keep it raw.
    if (!caption.length) return { why: 'an empty caption' };
  }
  const [first, ...more] = read;
  return {
    data: {
      kind: 'table',
      placement,
      wide: env === 'table*',
      frame,
      ...(caption && { caption }),
      ...(caption && captionEdges && { captionEdges }),
      ...(label !== undefined && { label }),
      ...(note && { note }),
      ...first,
      ...(more.length && { more }),
    },
  };
}

export function readTable(env: 'table' | 'table*', placement: string | null, inner: string): TableData | null {
  const r = readTableWhy(env, placement, inner);
  return 'data' in r ? r.data : null;
}

// Whether TeX makes a space of the blanks and line ends in `text`: a line end
// with no % before it, or a blank not at a line's start. `word`: they follow a
// command's name, which takes the blanks and the line end after it.
function spaceIn(text: string, word: boolean): boolean {
  const t = word ? text.replace(/^[ \t]*(?:\r?\n[ \t]*)?/, '') : text;
  return t.replace(/%[^\n]*\n[ \t]*/g, '').replace(/\r?\n[ \t]*/g, ' ') !== '';
}

// The last: a command of the paper's own with the tabular for its argument
// (\fitwidth{…}), written back as it is.
const BOX = /^\\(?:resizebox\*?\s*(?:\{[^{}%]*\}\s*){2}|scalebox\s*\{[^{}%]*\}\s*(?:\[[^\]%]*\]\s*)?|adjustbox\s*\{[^{}%]*\}\s*|(?!(?:begin|end)(?![A-Za-z@]))[A-Za-z@]+\s*)\{/;
const ADJUSTBOX = /^\\begin\{adjustbox\}\s*\{[^{}%]*\}/;

// The tabular at `i`: by itself, in a box that scales it, in a ruledtabular,
// or the whole of a file (FILE_IN). Lines of a box that print nothing (an
// end of line in it is a space beside the table) are left out.
function readGrid(s: string, i: number): Read<{ grid: Grid; next: number }> {
  const rest = s.slice(i);
  // What is inside, when it is one tabular and nothing else.
  const only = (from: number, to: number): Read<Grid> => {
    const lead = /^(?:\s|%[ \t]*\r?\n)*/.exec(s.slice(from, to))![0].length;
    const found = readGrid(s.slice(0, to), from + lead);
    if ('why' in found) return found;
    return /^(?:\s|%[ \t]*(?:\r?\n|$))*$/.test(s.slice(found.data.next, to)) ? { data: found.data.grid } : { why: 'more than a tabular in a box' };
  };
  const box = BOX.exec(rest);
  const adjust = ADJUSTBOX.exec(rest);
  if (box || adjust) {
    const open = (box ?? adjust)![0];
    let from = i + open.length;
    const close = box ? matchBrace(s, from - 1) : findEnvEnd(s, from, 'adjustbox')?.start;
    if (close == null) return { why: 'a box that isn’t closed' };
    const lines: string[] = [];
    let before = false;
    for (let line, word = false; ; word = /[A-Za-z@]$/.test(lines.at(-1)!)) {
      line = /^((?:\s|%[ \t]*\r?\n)*)(\S.*)?/.exec(s.slice(from, close))!;
      before ||= spaceIn(line[1], word);
      const set = line[2] !== undefined && (SIZE.exec(line[2]) ?? SPACING.exec(line[2]));
      if (!set) break;
      lines.push(set[0]);
      from += line[1].length + set[0].length;
    }
    const inside = only(from, close);
    if ('why' in inside) return inside;
    if (inside.data.box || inside.data.lines) return { why: 'a box in a box' };
    const after = box !== null && spaceIn(/(?:\s|%[ \t]*\r?\n|%[ \t]*$)*$/.exec(s.slice(from, close))![0], false);
    const end = box ? '}' : '\\end{adjustbox}';
    const spaces = { ...(box && before && { before: true as const }), ...(after && { after: true as const }) };
    return { data: { grid: { ...inside.data, box: { open, close: end, ...spaces }, ...(lines.length && { lines }) }, next: close + end.length } };
  }
  if (s[i] === FILE_IN.start) {
    const [path, line] = s.slice(i + 1).split(FILE_IN.mid, 2);
    const from = i + path.length + line.length + 3;
    const to = s.indexOf(FILE_IN.end, from);
    const text = s.slice(from, to);
    const lead = /^(?:\s|%.*(?:\r?\n|$))*/.exec(text)![0];
    const found = readGrid(text, lead.length);
    if ('why' in found) return found;
    const after = text.slice(found.data.next);
    if (!/^(?:\s|%.*(?:\r?\n|$))*$/.test(after) || found.data.grid.box) return { why: 'a file holding more than a tabular' };
    return { data: { grid: { ...found.data.grid, file: { path, line, before: lead, after } }, next: to + 1 } };
  }
  const name = /^\\begin\{([A-Za-z*]+)\}/.exec(rest)?.[1];
  if (!name) {
    const word = /^\\[A-Za-z]+/.exec(rest)?.[0];
    return { why: word ?? 'text outside the tabular' };
  }
  if (!/^(?:tabular\*?|tabularx|ruledtabular)$/.test(name)) return { why: `\\begin{${name}}` };
  let at = i + `\\begin{${name}}`.length;
  const end = findEnvEnd(s, at, name);
  if (!end) return { why: 'an environment that isn’t closed' };
  if (name === 'ruledtabular') {
    const inside = only(at, end.start);
    if ('why' in inside || inside.data.ruled || inside.data.env || inside.data.box) return { why: 'ruledtabular holding more than a tabular' };
    return { data: { grid: { ...inside.data, ruled: true }, next: end.end } };
  }
  // Its arguments: a width, a position, the columns.
  const argument = (open: string, close: string): string | null => {
    at += /^\s*/.exec(s.slice(at))![0].length;
    if (s[at] !== open) return null;
    const to = open === '{' ? matchBrace(s, at) : s.indexOf(close, at);
    if (to === null || to < 0 || to > end.start) return null;
    const text = uncomment(s.slice(at + 1, to));
    at = to + 1;
    return text.comments.length ? null : text.text.trim();
  };
  const width = name === 'tabular' ? undefined : argument('{', '}');
  if (width === null) return { why: `a ${name} without a width` };
  const position = argument('[', ']') ?? undefined;
  const spec = argument('{', '}');
  if (spec === null) return { why: 'a tabular without columns' };
  return {
    data: {
      grid: {
        ruled: false,
        ...(width !== undefined && { env: { name: name as 'tabular*' | 'tabularx', width } }),
        ...(position !== undefined && { position }),
        spec,
        body: s.slice(at, end.start),
      },
      next: end.end,
    },
  };
}

// The declarations a column may put before its cells: how they are set, or
// their type.
const DECLARED = /^(?:\\(?:raggedright|raggedleft|centering|arraybackslash|noindent|bfseries|itshape|slshape|ttfamily|sffamily|rmfamily|scshape|tiny|scriptsize|footnotesize|small|normalsize|large)(?![A-Za-z@])\s*)*$/;

// The column types the document being read defines without arguments, by
// letter, each one column with nothing at its sides:
// \newcolumntype{C}{>{\centering\arraybackslash}X}.
let ownTypes = new Map<string, TableColumn>();
export function withColumnTypes<T>(preamble: string, read: () => T): T {
  const was = ownTypes;
  ownTypes = new Map();
  const text = uncomment(preamble).text;
  for (const m of text.matchAll(/\\newcolumntype\s*\{\s*([A-Za-z])\s*\}\s*\{/g)) {
    const close = matchBrace(text, m.index + m[0].length - 1);
    const r = close === null ? null : readColumns(text.slice(m.index + m[0].length, close));
    if (r && 'data' in r && r.data.columns.length === 1 && r.data.seps.every((x) => !x)) ownTypes.set(m[1], r.data.columns[0]);
  }
  try {
    return read();
  } finally {
    ownTypes = was;
  }
}

// The column list: l, c, r, p{…}; | and @{…} between; *{n}{…} spelled out;
// the paper's own types.
export function readColumns(spec: string): Read<{ columns: TableColumn[]; seps: string[] }> {
  const columns: TableColumn[] = [];
  const seps: string[] = [''];
  const walk = (s: string, depth: number): string | null => {
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) i++;
      else if (c === 'l' || c === 'c' || c === 'r') {
        columns.push({ align: c });
        seps.push('');
        i++;
      } else if (c === 'p' || c === 'm' || c === 'b') {
        const open = s.indexOf('{', i);
        if (open !== i + 1 && !isBlank(s.slice(i + 1, open))) return `a ${c} column without a width`;
        const close = open < 0 ? null : matchBrace(s, open);
        if (close === null) return `a ${c} column without a width`;
        columns.push({ align: 'p', width: s.slice(open + 1, close).trim(), ...(c !== 'p' && { type: c }) });
        seps.push('');
        i = close + 1;
      } else if (c === 'X') {
        columns.push({ align: 'p', type: 'X' });
        seps.push('');
        i++;
      } else if (c === '>') {
        const open = /^>\s*\{/.exec(s.slice(i));
        const close = open && matchBrace(s, i + open[0].length - 1);
        const pre = close == null ? null : s.slice(i + open![0].length, close).trim();
        if (pre === null || !DECLARED.test(pre)) return 'the column type >';
        // It belongs to the column after it, in this same walk.
        const n = columns.length;
        const next = /^\s*[lcrpmbX]\s*(?:\{)?/.exec(s.slice(close! + 1));
        if (!next) return 'the column type >';
        const to = next[0].endsWith('{') && /[pmb]/.test(next[0]) ? matchBrace(s, close! + next[0].length) : close! + next[0].replace(/\s*\{$/, '').length;
        const why = to === null ? 'the column type >' : walk(s.slice(close! + 1, to + 1), depth);
        if (why) return why;
        if (pre) columns[n] = { ...columns[n], pre };
        i = to! + 1;
      } else if (c === '|') {
        seps[seps.length - 1] += '|';
        i++;
      } else if (c === '@') {
        const open = i + 1;
        const close = s[open] === '{' ? matchBrace(s, open) : null;
        if (close === null) return 'an @ without braces';
        seps[seps.length - 1] += s.slice(i, close + 1);
        i = close + 1;
      } else if (c === '*') {
        if (depth > 2) return 'a column list nested too deep';
        const n = /^\*\s*\{\s*(\d+)\s*\}\s*\{/.exec(s.slice(i));
        if (!n) return 'a * without a count';
        const open = i + n[0].length - 1;
        const close = matchBrace(s, open);
        if (close === null) return 'a * that isn’t closed';
        for (let k = 0; k < Number(n[1]); k++) {
          const why = walk(s.slice(open + 1, close), depth + 1);
          if (why) return why;
        }
        i = close + 1;
      } else if (ownTypes.has(c)) {
        columns.push({ ...ownTypes.get(c)!, letter: c });
        seps.push('');
        i++;
      } else return `the column type ${c}`;
    }
    return null;
  };
  const why = walk(spec, 0);
  if (why) return { why };
  if (!columns.length) return { why: 'no columns' };
  return { data: { columns, seps } };
}

// Where the next row's \\ or the next cell's & is, at the top level: not in
// braces, an environment or math.
interface Cut {
  at: number;
  kind: '&' | '\\\\';
}

function cuts(s: string): Cut[] | null {
  const out: Cut[] = [];
  let depth = 0;
  let env = 0;
  let math: '$' | '\\(' | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      const n = s[i + 1];
      if (n === '\\' && depth === 0 && env === 0 && !math) out.push({ at: i, kind: '\\\\' });
      else if (n === '(' && !math) math = '\\(';
      else if (n === ')' && math === '\\(') math = null;
      else if (s.startsWith('\\begin{', i)) env++;
      else if (s.startsWith('\\end{', i)) env--;
      i++;
    } else if (c === '$') {
      if (s[i + 1] === '$') return null;
      if (!math) math = '$';
      else if (math === '$') math = null;
    } else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '&' && depth === 0 && env === 0 && !math) out.push({ at: i, kind: '&' });
    if (depth < 0 || env < 0) return null;
  }
  return depth === 0 && env === 0 && !math ? out : null;
}

const RULE = /^\\(hline|cline|toprule|midrule|bottomrule|cmidrule|addlinespace|noalign)(?![A-Za-z@])/;
const MERGED = /\\multicolumn(?![A-Za-z@])/;
const ROW_RULES = /\\(hline|cline|toprule|midrule|bottomrule|cmidrule|addlinespace|noalign|specialrule|hhline)(?![A-Za-z@])/;

// The rules at the start of `s`, where each stands, and where the row's text
// starts after them.
function readRules(s: string, columns: number): Read<{ rules: TableRule[]; at: number[]; next: number }> {
  const rules: TableRule[] = [];
  const at: number[] = [];
  let i = 0;
  for (;;) {
    while (i < s.length && /\s/.test(s[i])) i++;
    const m = RULE.exec(s.slice(i));
    if (!m) return { data: { rules, at, next: i } };
    at.push(i);
    const kind = m[1] as RuleKind;
    i += m[0].length;
    const rule: TableRule = { kind };
    const skip = () => {
      while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
    };
    if (kind === 'noalign') {
      skip();
      const close = s[i] === '{' ? matchBrace(s, i) : null;
      if (close === null) return { why: 'a \\noalign without braces' };
      rule.text = s.slice(i + 1, close);
      i = close + 1;
    } else if (kind !== 'hline' && kind !== 'cline') {
      skip();
      if (s[i] === '[') {
        const close = s.indexOf(']', i);
        if (close < 0) return { why: 'a rule’s width that isn’t closed' };
        rule.width = s.slice(i + 1, close).trim();
        i = close + 1;
      }
    }
    if (kind === 'cmidrule') {
      skip();
      if (s[i] === '(') {
        const close = s.indexOf(')', i);
        if (close < 0) return { why: 'a \\cmidrule’s trim that isn’t closed' };
        rule.trim = s.slice(i + 1, close).trim();
        if (!/^[lr]*(\{[^{}]*\})?[lr]*$/.test(rule.trim)) return { why: 'a \\cmidrule’s trim' };
        i = close + 1;
      }
    }
    if (kind === 'cline' || kind === 'cmidrule') {
      skip();
      const span = /^\{\s*(\d+)\s*-\s*(\d+)\s*\}/.exec(s.slice(i));
      if (!span) return { why: `a \\${kind} without columns` };
      const a = Number(span[1]);
      const b = Number(span[2]);
      if (a < 1 || b < a || b > columns) return { why: `a \\${kind} past the columns` };
      rule.span = [a, b];
      i += span[0].length;
    }
    rules.push(rule);
  }
}

// Text without the spaces around it, but for the one of a "\ " it ends in.
const trimmed = (s: string): string => {
  const t = s.trim();
  return /(?<!\\)(?:\\\\)*\\$/.test(t) ? `${t} ` : t;
};

// The arguments of \multicolumn or \multirow at the start of `s`, in order:
// {…}, […] when there is one (null when not), or a * or digit by itself; and
// what follows them. null when one isn't there.
function argumentsOf(s: string, form: string): { args: (string | null)[]; rest: string } | null {
  const args: (string | null)[] = [];
  let i = 0;
  for (const kind of form) {
    i += /^\s*/.exec(s.slice(i))![0].length;
    if (kind === '[') {
      const m = /^\[([^\]{}]*)\]/.exec(s.slice(i));
      args.push(m && m[1].trim());
      i += m?.[0].length ?? 0;
    } else if (s[i] === '{') {
      const close = matchBrace(s, i);
      if (close === null) return null;
      args.push(trimmed(s.slice(i + 1, close)));
      i = close + 1;
    } else if (/[*=\d]/.test(s[i] ?? '')) args.push(s[i++]);
    else return null;
  }
  return { args, rest: s.slice(i) };
}

// One cell's text. A \multirow the app can't write back the same way (a
// negative one, one with text beside it) stays LaTeX in its cell.
function readCell(latex: string): Read<TableCell> {
  const span: CellSpan = {};
  let text = latex;
  if (/^\\multicolumn(?![A-Za-z@])/.test(text)) {
    const m = argumentsOf(text.slice('\\multicolumn'.length), '{{{');
    const cols = Number(m?.args[0]);
    const spec = m?.args[1] ?? '';
    if (!m || !isBlank(m.rest) || !Number.isInteger(cols) || cols < 1) return { why: 'merged cells' };
    if (!specOf(spec)) return { why: 'a merged cell’s column' };
    if (cols > 1) span.cols = cols;
    span.spec = spec;
    text = m.args[2]!;
  }
  if (MERGED.test(text)) return { why: 'merged cells' };
  if (/^\\multirow(?![A-Za-z@])/.test(text)) {
    const m = argumentsOf(text.slice('\\multirow'.length), '[{{[{');
    const rows = Number(m?.args[1]);
    if (m && isBlank(m.rest) && Number.isInteger(rows) && rows > 1) {
      const [vpos, , width, fix, inside] = m.args;
      Object.assign(span, { rows, ...(width !== '*' && { width }), ...(vpos !== null && { vpos }), ...(fix !== null && { fix }) });
      text = inside!;
    }
  }
  const content = parseInline(text, 'strict');
  // The spaces a line starts with print nothing: a table written fresh in a
  // list's item, its lines indented, reads back the same.
  return { data: { ...(content ? { content } : { latex: text.replace(/\n[ \t]+/g, '\n') }), ...(Object.keys(span).length && { span }) } };
}

const blankCell = (c: TableCell | null): boolean => c !== null && ('latex' in c ? !c.latex : !c.content.length);
const bars = (s: string) => (s.match(/\|/g) ?? []).length;

// The lines a cell over `cols` columns from `c` has at its sides, and
// whether one goes through it.
function sidesOf(seps: string[], c: number, cols: number, spec?: string): string {
  const own = spec === undefined ? null : specOf(spec);
  const left = own ? bars(own.left) : c === 0 ? bars(seps[0]) : 0;
  return [left, own ? bars(own.right) : bars(seps[c + cols]), own === null && seps.slice(c + 1, c + cols).some((x) => bars(x) > 0)].join();
}

// Takes the cells a \multirow covers out of the grid (null): empty ones, as
// LaTeX asks, set as the app would write them. Where they aren't, the
// \multirow stays LaTeX in its cell.
function coverRows(rows: TableRow[], seps: string[]): void {
  rows.forEach((row, r) =>
    row.cells.forEach((cell, c) => {
      const span = cell?.span;
      if (!cell || !span?.rows) return;
      const cols = span.cols ?? 1;
      const under = (k: number): boolean => {
        const cells = rows[k]?.cells.slice(c, c + cols) ?? [];
        const first = cells[0];
        if (!first || !blankCell(first) || first.span?.rows) return false;
        if (first.span) return (first.span.cols ?? 1) === cols && sidesOf(seps, c, cols, first.span.spec) === sidesOf(seps, c, cols, span.spec);
        return cells.every((x) => blankCell(x) && !x!.span) && sidesOf(seps, c, cols) === sidesOf(seps, c, cols, span.spec);
      };
      const below = Array.from({ length: span.rows - 1 }, (_, n) => r + 1 + n);
      if (below.every(under)) {
        for (const k of below) rows[k].cells.fill(null, c, c + cols);
        return;
      }
      const { rows: _rows, width: _width, vpos: _vpos, fix: _fix, ...rest } = span;
      row.cells[c] = { latex: multirowLatex(span, cellLatex(cell)), ...(Object.keys(rest).length && { span: rest }) };
    }),
  );
}

// The rows of a tabular's body, with the rules between them and the
// comments, each above the row it stands in or before.
function readBody(source: string, { columns: { length: columns }, seps }: Pick<TableData, 'columns' | 'seps'>): Read<{ rows: TableRow[]; rules: TableRule[][] }> {
  const { text: body, comments } = uncomment(source);
  if (comments.length && /\\verb(?![A-Za-z@])/.test(source)) return { why: 'a comment' };
  const all = cuts(body);
  if (!all) return { why: 'cells that don’t close' };
  const rows: TableRow[] = [];
  const rules: TableRule[][] = [];
  let start = 0;
  let said = 0;
  const ends = all.filter((c) => c.kind === '\\\\');
  for (let r = 0; r <= ends.length; r++) {
    const end = r < ends.length ? ends[r].at : body.length;
    const piece = body.slice(start, end);
    const above = readRules(piece, columns);
    if ('why' in above) return above;
    const group: TableRule[] = [];
    const comment = (to: number) => {
      for (; said < comments.length && comments[said].at <= to; said++) group.push({ kind: 'comment', text: comments[said].text });
    };
    above.data.rules.forEach((rule, k) => {
      comment(start + above.data.at[k]);
      group.push(rule);
    });
    comment(end);
    rules.push(group);
    const textAt = start + (above.data.rules.length ? above.data.next : 0);
    const text = body.slice(textAt, end);
    if (r === ends.length) {
      // After the last \\: only rules may follow, or a last row without one.
      if (isBlank(text)) break;
    }
    if (ROW_RULES.test(text)) return { why: 'a rule inside a row' };
    const cellCuts = all.filter((c) => c.kind === '&' && c.at >= textAt && c.at < end);
    const cells: (TableCell | null)[] = [];
    let from = textAt;
    for (const c of [...cellCuts, { at: end }]) {
      // A ~ right at a cell's end prints nothing: the column takes the last
      // space of its cell away. The writer puts a space after it.
      const raw = body.slice(from, c.at);
      const cell = readCell(trimmed(/(?<!\\)~$/.test(raw) ? raw.slice(0, -1) : raw));
      if ('why' in cell) return cell;
      cells.push(cell.data);
      for (let k = 1; k < (cell.data.span?.cols ?? 1); k++) cells.push(null);
      from = c.at + 1;
    }
    if (cells.length > columns) return { why: 'more cells than columns' };
    // A row may stop before the last column; the rest are empty.
    while (cells.length < columns) cells.push({ content: [] });
    const row: TableRow = { cells };
    start = end;
    if (r < ends.length) {
      start = end + 2;
      // \\* only keeps a page break out, which a tabular never has.
      if (body[start] === '*') start++;
      const space = /^[ \t]*\[([^\]\n]*)\]/.exec(body.slice(start));
      if (space) {
        row.space = space[1].trim();
        start += space[0].length;
      }
    }
    rows.push(row);
  }
  // The rules under the last row are the ones read after its \\.
  if (rules.length === rows.length) rules.push([]);
  if (!rows.length) return { why: 'no rows' };
  coverRows(rows, seps);
  // The writer's own [0pt] isn't a space someone set.
  rows.forEach((row, k) => {
    if (row.space === '0pt' && takesNext(rows, rules, k)) delete row.space;
  });
  return { data: { rows, rules } };
}

// ---- Writing -----------------------------------------------------------------

const columnLatex = (c: TableColumn) =>
  c.letter ?? (c.pre ? `>{${c.pre}}` : '') + (c.align !== 'p' ? c.align : c.type === 'X' ? 'X' : `${c.type ?? 'p'}{${c.width ?? '3cm'}}`);

export function columnsLatex(t: Pick<TableData, 'columns' | 'seps'>): string {
  return t.columns.map((c, i) => (t.seps[i] ?? '') + columnLatex(c)).join('') + (t.seps[t.columns.length] ?? '');
}

export function ruleLatex(r: TableRule): string {
  if (r.kind === 'comment') return r.text ?? '%';
  let out = `\\${r.kind}`;
  if (r.kind === 'noalign') return `${out}{${r.text ?? ''}}`;
  if (r.width !== undefined) out += `[${r.width}]`;
  if (r.trim !== undefined) out += `(${r.trim})`;
  if (r.span) out += `{${r.span[0]}-${r.span[1]}}`;
  return out;
}

export const cellLatex = (c: TableCell): string => ('latex' in c ? c.latex : writeInline(c.content));

const multirowLatex = (s: CellSpan, text: string) =>
  `\\multirow${s.vpos === undefined ? '' : `[${s.vpos}]`}{${s.rows}}${s.width === undefined ? '{*}' : `{${s.width}}`}${s.fix === undefined ? '' : `[${s.fix}]`}{${text}}`;
const multicolumnLatex = (s: CellSpan, text: string) => (s.spec === undefined ? text : `\\multicolumn{${s.cols ?? 1}}{${s.spec}}{${text}}`);

// What a row writes, cell by cell, each with the columns it takes. Under a
// cell merged over rows it is empty, over as many columns.
function rowTexts(rows: TableRow[], r: number): { text: string; col: number; cols: number }[] {
  return rows[r].cells.flatMap((cell, c) => {
    if (cell) {
      const s = cell.span ?? {};
      return { text: multicolumnLatex(s, s.rows ? multirowLatex(s, cellLatex(cell)) : cellLatex(cell)), col: c, cols: s.cols ?? 1 };
    }
    const over = cellOver(rows, r, c);
    if (over.row === r || over.col !== c) return [];
    const s = rows[over.row].cells[c]!.span!;
    return { text: multicolumnLatex(s, ''), col: c, cols: s.cols ?? 1 };
  });
}

// Whether row k's \\ would take the first [ or * of the row below as its own.
const takesNext = (rows: TableRow[], rules: TableRule[][], k: number): boolean =>
  k < rows.length - 1 && !(rules[k + 1] ?? []).some((r) => r.kind !== 'comment') && /^[[*]/.test(rowTexts(rows, k + 1)[0]?.text ?? '');

// Cells padded so the &s of a column line up, as people write tables by
// hand, unless a cell is too long for that to help.
function rowLines(t: GridData): string[] {
  const texts = t.rows.map((_, r) => rowTexts(t.rows, r));
  const size = (s: string) => [...s].length;
  const widths = t.columns.map((_, k) => Math.max(0, ...texts.flatMap((row) => row.filter((c) => c.col === k && c.cols === 1).map((c) => size(c.text)))));
  const pad = widths.every((w) => w <= 40);
  // A column empty all the way down is "& &", not "&  &".
  return texts.map((row) =>
    row
      .map(({ text, col, cols }, k) => {
        const width = widths.slice(col, col + cols).reduce((a, w) => a + w, 3 * (cols - 1));
        return pad && k < row.length - 1 ? text + ' '.repeat(Math.max(0, width - size(text))) : text;
      })
      .join(' & ')
      .replace(/(?<!\\)& {2}(?=&)/g, '& ')
      .trimEnd(),
  );
}

// The tabular by itself, line by line.
export function tabularLines(t: GridData): string[] {
  const cells = rowLines(t);
  const name = t.env?.name ?? 'tabular';
  const out = [`\\begin{${name}}${t.env ? `{${t.env.width}}` : ''}${t.position === undefined ? '' : `[${t.position}]`}{${columnsLatex(t)}}`];
  // Rules next to each other share a line; a comment has its own.
  const rules = (k: number) => {
    let line: TableRule[] = [];
    const write = () => {
      if (line.length) out.push(`  ${line.map(ruleLatex).join(line.every((r) => r.kind === 'hline') ? '' : ' ')}`);
      line = [];
    };
    for (const r of t.rules[k] ?? []) {
      if (r.kind === 'comment') {
        write();
        out.push(`  ${ruleLatex(r)}`);
      } else line.push(r);
    }
    write();
  };
  t.rows.forEach((row, k) => {
    rules(k);
    const last = k === t.rows.length - 1;
    const space = row.space ?? (takesNext(t.rows, t.rules, k) ? '0pt' : undefined);
    // A comment under a last row with no \\ would read as above it.
    const end = !last || t.rules[k + 1]?.length || space !== undefined || !cells[k] ? ` \\\\${space !== undefined ? `[${space}]` : ''}` : '';
    out.push(`  ${cells[k]}${end}`);
  });
  rules(t.rows.length);
  out.push(`\\end{${name}}`);
  return out;
}

// The LaTeX a table block writes from its data. A tabular in a file of its
// own is the line that brings it in; `whole`: its text is there between
// FILE_IN's marks (write.ts takes them apart).
export function tableLatex(t: TableData, nl: string, whole = false): string {
  const env = t.wide ? 'table*' : 'table';
  const lines = [`\\begin{${env}}${t.placement === null ? '' : `[${t.placement}]`}`];
  // Each tabular, with what is around it.
  const grids = [t, ...(t.more ?? [])].map((g) => {
    const tabular = g !== t || !t.file ? tabularLines(g) : whole ? [FILE_IN.start + tabularLines(g).join(nl) + FILE_IN.end] : [t.file.line];
    const wrap = (open: string, close: string) => tabular.splice(0, Infinity, open, ...tabular.map((l) => `  ${l}`), close);
    if (g.ruled) wrap('\\begin{ruledtabular}', '\\end{ruledtabular}');
    // An end of line right inside the braces would be a space beside the table.
    if (g.box) wrap(g.box.open + (g.box.close === '}' && !g.box.before ? '%' : ''), g.box.close);
    if (g.box?.close === '}' && !g.box.after) tabular[tabular.length - 2] += '%';
    return tabular;
  });
  let k = 0;
  for (const piece of t.frame) {
    if (piece === 'centering') lines.push('  \\centering');
    else if (piece === 'caption') {
      if (t.caption?.length) lines.push(`  \\caption{${withEdges(writeInline(t.caption, nl), t.captionEdges)}}`);
    } else if (piece === 'label') {
      if (t.label !== undefined) lines.push(`  \\label{${t.label}}`);
    } else if (piece === 'tabular') for (const l of grids[k++] ?? []) lines.push(`  ${l}`);
    else if (piece === 'note') {
      if (t.note?.length) lines.push(`  ${writeInline(t.note, nl)}`);
    } else if (piece.tight) lines[lines.length - 1] += piece.latex;
    else lines.push(`  ${piece.latex}`);
  }
  lines.push(`\\end{${env}}`);
  return (t.around?.before ?? '') + lines.join(nl) + (t.around?.after ?? '');
}

// ---- New tables and changes ---------------------------------------------------

// A new table: a header row over two empty rows, three columns, booktabs'
// rules, the caption above as tables have it.
export function newTable(columns = 3, rows = 3): TableData {
  const empty = (): TableRow => ({ cells: Array.from({ length: columns }, () => ({ content: [] })) });
  const rules: TableRule[][] = Array.from({ length: rows + 1 }, () => []);
  rules[0] = [{ kind: 'toprule' }];
  if (rows > 1) rules[1] = [{ kind: 'midrule' }];
  rules[rows] = [{ kind: 'bottomrule' }];
  return {
    kind: 'table',
    placement: 'ht',
    wide: false,
    frame: ['centering', 'caption', 'label', 'tabular'],
    ruled: false,
    columns: Array.from({ length: columns }, () => ({ align: 'l' as const })),
    seps: Array.from({ length: columns + 1 }, () => ''),
    rows: Array.from({ length: rows }, empty),
    rules,
  };
}

// The cells one by one, each with the first row and column it is in and how
// many it goes over, and the grid made of them again, empty cells where none
// is. Rows and columns are put in and taken out between the two.
type Axis = 'row' | 'col';
interface Placed {
  cell: TableCell;
  at: Record<Axis, number>;
  size: Record<Axis, number>;
}
const placed = (rows: TableRow[]): Placed[] =>
  rows.flatMap((r, row) => r.cells.flatMap((cell, col) => (cell ? [{ cell, at: { row, col }, size: { row: cell.span?.rows ?? 1, col: cell.span?.cols ?? 1 } }] : [])));

function rebuilt(cells: Placed[], rows: Omit<TableRow, 'cells'>[], columns: number): TableRow[] {
  const out: TableRow[] = rows.map((r) => ({ ...r, cells: Array.from({ length: columns }, () => ({ content: [] })) }));
  for (const { cell, at, size } of cells) {
    for (let r = at.row; r < at.row + size.row; r++) out[r].cells.fill(null, at.col, at.col + size.col);
    const { rows: _rows, cols: _cols, spec, ...over } = cell.span ?? {};
    const span: CellSpan = { ...(size.col > 1 && { cols: size.col }), ...(spec !== undefined && { spec }), ...(size.row > 1 && { rows: size.row, ...over }) };
    const { span: _span, ...inside } = cell;
    out[at.row].cells[at.col] = { ...inside, ...(Object.keys(span).length && { span }) };
  }
  return out;
}

// An empty row or column put in at `at`: a merged cell there grows.
export function putIn(rows: TableRow[], axis: Axis, at: number): TableRow[] {
  const cells = placed(rows).map((c) =>
    c.at[axis] >= at ? { ...c, at: { ...c.at, [axis]: c.at[axis] + 1 } } : c.at[axis] + c.size[axis] > at ? { ...c, size: { ...c.size, [axis]: c.size[axis] + 1 } } : c,
  );
  return rebuilt(cells, axis === 'row' ? [...rows.slice(0, at), {}, ...rows.slice(at)] : rows, rows[0].cells.length + (axis === 'col' ? 1 : 0));
}

// The row or column at `at` taken out: a merged cell there shrinks, and one
// that starts there goes on from the next.
export function takeOut(rows: TableRow[], axis: Axis, at: number): TableRow[] {
  const cells = placed(rows).flatMap((c) =>
    c.at[axis] > at ? [{ ...c, at: { ...c.at, [axis]: c.at[axis] - 1 } }] : c.at[axis] + c.size[axis] <= at ? [c] : c.size[axis] > 1 ? [{ ...c, size: { ...c.size, [axis]: c.size[axis] - 1 } }] : [],
  );
  return rebuilt(cells, axis === 'row' ? rows.filter((_, i) => i !== at) : rows, rows[0].cells.length - (axis === 'col' ? 1 : 0));
}

// The cells of a rectangle (its last row and column not in it) as one: what
// they hold after one another, centred over more than one column, with the
// table's lines at its sides. A rule between its rows goes beside it. A merged
// cell is in the rectangle whole or not at all (editor/tables.ts, selectedCells).
export interface CellRect {
  top: number;
  left: number;
  bottom: number;
  right: number;
}
export function mergeCells(t: TableData, { top, left, bottom, right }: CellRect): TableData {
  const inside = (c: Placed) => c.at.row >= top && c.at.row < bottom && c.at.col >= left && c.at.col < right;
  const all = placed(t.rows);
  const full = all.filter((c) => inside(c) && !blankCell(c.cell)).map((c) => c.cell);
  const content = full.flatMap((c, i): Inline[] => ('latex' in c ? [] : i ? [{ type: 'text', text: ' ', marks: [] }, ...c.content] : c.content));
  const text = full.some((c) => 'latex' in c) ? { latex: full.map(cellLatex).join(' ') } : { content: normalize(content) };
  const over: CellSpan = right - left > 1 ? { spec: `${left === 0 ? t.seps[0] : ''}c${t.seps[right]}` } : { spec: t.rows[top].cells[left]?.span?.spec };
  const one: Placed = { cell: { ...text, span: over }, at: { row: top, col: left }, size: { row: bottom - top, col: right - left } };
  const rows = rebuilt([...all.filter((c) => !inside(c)), one], t.rows, t.columns.length);
  const rules = t.rules.map((g, k) =>
    k <= top || k >= bottom
      ? g
      : g.flatMap((r): TableRule[] => {
          if (UNDRAWN.includes(r.kind)) return [r];
          const [a, b] = r.span ?? [1, t.columns.length];
          const kind = r.span ? r.kind : r.kind === 'hline' ? 'cline' : 'cmidrule';
          const beside: [number, number][] = [[a, Math.min(b, left)], [Math.max(a, right + 1), b]];
          return beside.flatMap((span) => (span[0] <= span[1] ? [{ ...r, kind, span }] : []));
        }),
  );
  return { ...t, rows, rules };
}

// The merged cell at (row, col) as plain cells again, what it holds in the first.
export function splitCell(t: TableData, row: number, col: number): TableData {
  const cells = placed(t.rows).map((c) => (c.at.row === row && c.at.col === col ? { ...c, cell: { ...c.cell, span: undefined }, size: { row: 1, col: 1 } } : c));
  return { ...t, rows: rebuilt(cells, t.rows, t.columns.length) };
}

// A column's alignment as it is drawn: a paragraph's is what it declares (p:
// set left and filled, as LaTeX sets one that declares none).
export function alignOf(c: TableColumn): TableColumn['align'] {
  if (c.align !== 'p') return c.align;
  const said = /.*\\(raggedright|raggedleft|centering)(?![A-Za-z])/.exec(c.pre ?? '')?.[1];
  return said === 'centering' ? 'c' : said === 'raggedleft' ? 'r' : said === 'raggedright' ? 'l' : 'p';
}

// A column aligned: a paragraph stays one, as wide as it was.
export function alignedTo(c: TableColumn, align: ColumnAlign): TableColumn {
  if (c.align !== 'p') return { align, ...(c.pre !== undefined && { pre: c.pre }) };
  const rest = (c.pre ?? '').replace(/\\(?:raggedright|raggedleft|centering|arraybackslash)(?![A-Za-z])\s*/g, '');
  const { letter: _letter, ...own } = c;
  return { ...own, pre: `${rest}\\${{ l: 'raggedright', c: 'centering', r: 'raggedleft' }[align]}\\arraybackslash` };
}

// A \multicolumn's own column, aligned, or with a grid's bars at its sides or none.
export function specAligned(spec: string, align: ColumnAlign): string {
  const s = specOf(spec)!;
  return s.left + columnLatex(alignedTo(s.column, align)) + s.right;
}
export const specBars = (rows: TableRow[], grid: boolean): TableRow[] =>
  rows.map((r) => ({
    ...r,
    cells: r.cells.map((cell, c) => {
      if (cell?.span?.spec === undefined) return cell;
      const bare = cell.span.spec.replace(/\|/g, '');
      return { ...cell, span: { ...cell.span, spec: grid ? `${c === 0 ? '|' : ''}${bare}|` : bare } };
    }),
  }));

// How wide the table is set: as its cells make it, spread over the column
// (tabular* with the space between its columns stretched), or scaled to it
// (\resizebox). null when the file sets it some other way.
export type TableWidth = 'cells' | 'spread' | 'scaled';
const SPREAD = '@{\\extracolsep{\\fill}}';
const SCALED = { open: '\\resizebox{\\linewidth}{!}{', close: '}' };
export function widthOf(t: Pick<TableData, 'env' | 'box' | 'seps'>): TableWidth | null {
  if (!t.box && !t.env) return 'cells';
  if (t.box) return !t.env && /^\\resizebox\*?\s*\{\\(?:line|column|text)width\}\s*\{!\}\s*\{$/.test(t.box.open) ? 'scaled' : null;
  return t.env!.name === 'tabular*' && /^\\(?:line|column|text)width$/.test(t.env!.width) && t.seps[0].includes('\\extracolsep{\\fill}') ? 'spread' : null;
}
export function setWidth(t: TableData, width: TableWidth): TableData {
  const { env, box: _box, ...rest } = t;
  const seps = [...t.seps];
  const n = seps.length - 1;
  // An X column is as wide as its cells only in a tabularx.
  const columns = env?.name === 'tabularx' ? t.columns.map((c): TableColumn => (c.type === 'X' ? { align: 'l' } : c)) : t.columns;
  if (seps[0].includes(SPREAD)) {
    seps[0] = seps[0].replace(SPREAD, '');
    if (seps[n] === '@{}') seps[n] = '';
  }
  if (width === 'spread') {
    seps[0] = seps[0].replace('@{}', '') + SPREAD;
    if (!seps[n].includes('@')) seps[n] = `@{}${seps[n]}`;
  }
  return { ...rest, columns, seps, ...(width === 'spread' && { env: { name: 'tabular*', width: '\\linewidth' } }), ...(width === 'scaled' && { box: SCALED }) };
}

// The rule styles the block's Lines menu offers, each as the rules it puts
// around a table of `rows` rows with a header row on top. With `cells`, the
// rows themselves, no rule goes through a merged cell: the header ends where
// its merged cells do, and a grid's line goes beside them.
export type LineStyle = 'booktabs' | 'grid' | 'lines' | 'none';
export function rulesFor(style: LineStyle, rows: number, cells?: TableRow[]): TableRule[][] {
  const out: TableRule[][] = Array.from({ length: rows + 1 }, () => []);
  const through = (k: number) => (cells && k > 0 && k < rows ? crossed(cells, k) : []);
  let header = 1;
  while (header < rows && through(header).includes(true)) header++;
  if (style === 'booktabs') {
    out[0] = [{ kind: 'toprule' }];
    if (header < rows) out[header] = [{ kind: 'midrule' }];
    out[rows] = [{ kind: 'bottomrule' }];
  } else if (style === 'lines') {
    out[0] = [{ kind: 'hline' }];
    if (header < rows) out[header] = [{ kind: 'hline' }];
    out[rows] = [{ kind: 'hline' }];
  } else if (style === 'grid') {
    out.forEach((g, k) => {
      const merged = through(k);
      if (!merged.includes(true)) return void g.push({ kind: 'hline' });
      merged.forEach((is, c) => {
        if (is) return;
        const last = g[g.length - 1]?.span;
        if (last && last[1] === c) last[1] = c + 1;
        else g.push({ kind: 'cline', span: [c + 1, c + 1] });
      });
    });
  }
  return out;
}

// `rules` in the place of `was`, whose comments stay; a group that says the
// same stays as it was.
export function keepComments(rules: TableRule[][], was: TableRule[][]): TableRule[][] {
  return rules.map((g, k) => {
    const comments = (was[k] ?? []).filter((r) => r.kind === 'comment');
    const own = (was[k] ?? []).filter((r) => r.kind !== 'comment');
    return JSON.stringify(own) === JSON.stringify(g) ? was[k] : [...comments, ...g];
  });
}
export const sepsFor = (style: LineStyle, columns: number): string[] =>
  Array.from({ length: columns + 1 }, () => (style === 'grid' ? '|' : ''));

// Is the caption above the tabular? Where the frame puts it; above when it
// has none yet, as tables mostly have it.
export function captionAbove(frame: FramePiece[]): boolean {
  const c = frame.indexOf('caption');
  return c === -1 || c < frame.indexOf('tabular');
}

// Where a caption below goes: after the last tabular, and its note.
export const belowAt = (frame: FramePiece[]): number => Math.max(frame.lastIndexOf('tabular'), frame.lastIndexOf('note')) + 1;

// What a new note writes before it: a paragraph of its own, a little lower,
// small and set left (the look of 2612.13173's, the papers' one with notes).
const NOTE_LEAD: FramePiece[] = [{ latex: '\\par' }, { latex: '\\smallskip' }, { latex: '\\footnotesize' }, { latex: '\\raggedright' }];
const LEADS = /^(?:|\\(?:par|smallskip|medskip|bigskip|raggedright|raggedleft|noindent|tiny|scriptsize|footnotesize|small|normalsize)|\\vspace\*?\s*\{[^{}%]*\})$/;

// The frame with the caption on the side asked for, and a place for a
// caption, a label and a note once there is one; a note taken out takes the
// lines before it that only set it. The rest stays where it was, so a table
// nobody changed is the same as read. The label stays right after the
// caption, as LaTeX numbers a label from the caption before it.
export function frameFor(frame: FramePiece[], above: boolean, hasCaption: boolean, hasLabel: boolean, hasNote = frame.includes('note')): FramePiece[] {
  let f = [...frame];
  const at = (p: FramePiece) => f.indexOf(p);
  if (hasNote && at('note') === -1) f.splice(f.lastIndexOf('tabular') + 1, 0, ...NOTE_LEAD, 'note');
  if (!hasNote && at('note') !== -1) {
    let from = at('note');
    while (from > 0 && typeof f[from - 1] === 'object' && LEADS.test((f[from - 1] as { latex: string }).latex)) from--;
    f.splice(from, at('note') - from + 1);
  }
  if (at('caption') !== -1 && captionAbove(f) !== above) {
    // Its label goes with it, past the lines between them that stay (\small, a stray mark).
    const label = at('label') > at('caption') && f.slice(at('caption') + 1, at('label')).every((p) => typeof p === 'object');
    f = f.filter((p) => p !== 'caption' && !(label && p === 'label'));
    const moved: FramePiece[] = label ? ['caption', 'label'] : ['caption'];
    f.splice(above ? at('tabular') : belowAt(f), 0, ...moved);
  }
  if (hasCaption && at('caption') === -1) {
    const label = at('label');
    f.splice(above ? (label !== -1 && label < at('tabular') ? label : at('tabular')) : belowAt(f), 0, 'caption');
  }
  if (hasLabel && at('label') === -1) f.splice(at('caption') !== -1 ? at('caption') + 1 : at('tabular'), 0, 'label');
  return f;
}

// Which of the Lines menu's styles a table's rules are, or null when they're
// its own.
export function lineStyleOf(t: Pick<TableData, 'rules' | 'seps'> & { rows?: TableRow[] }): LineStyle | null {
  const own = JSON.stringify(t.rules.map((g) => g.filter((r) => r.kind !== 'comment')));
  const same = (style: LineStyle) => own === JSON.stringify(rulesFor(style, t.rules.length - 1, t.rows));
  const plainSeps = t.seps.every((s) => s === '' || s.startsWith('@{'));
  for (const style of ['booktabs', 'lines', 'none'] as const) if (same(style) && plainSeps) return style;
  if (same('grid') && t.seps.every((s) => s === '|')) return 'grid';
  return null;
}
