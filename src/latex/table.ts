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
// (\small) and the spacing lines papers set (\setlength{\tabcolsep}{4pt},
// \renewcommand{\arraystretch}{1.2}), kept as read and in their order, and
// REVTeX's ruledtabular. The columns are l, c, r and p{width}, with | and
// @{…} between them; the rules are \hline, \cline and booktabs' \toprule,
// \midrule, \bottomrule, \cmidrule and \addlinespace. A cell holding more than
// the inline markup of a paragraph keeps its LaTeX. Anything else (merged
// cells, another package's table, a comment, a second tabular) keeps the
// table raw LaTeX, so writing it fresh never changes what the PDF shows.

import type { Inline } from './model.ts';
import type { Package } from './preamble.ts';
import { parseInline, writeInline } from './inline.ts';
import { findEnvEnd, hasComment, isBlank, matchBrace } from './scan.ts';

export type ColumnAlign = 'l' | 'c' | 'r';

// One column of the tabular's column list: l, c or r, or p{width}, a
// paragraph of the width given, set left as LaTeX sets it.
export interface TableColumn {
  align: ColumnAlign | 'p';
  width?: string; // p's width, as LaTeX: 3cm, 0.3\linewidth
}

export type RuleKind = 'hline' | 'cline' | 'toprule' | 'midrule' | 'bottomrule' | 'cmidrule' | 'addlinespace';

// A rule between two rows (or above the first, or under the last).
export interface TableRule {
  kind: RuleKind;
  span?: [number, number]; // \cline and \cmidrule: the first and last column it runs under, from 1
  trim?: string; // \cmidrule's (lr), without the parentheses
  width?: string; // \toprule[1pt], \cmidrule[0.5pt], \addlinespace[4pt]: between the brackets
}

// A cell: inline markup as in a paragraph, or LaTeX kept as it is.
export type TableCell = { content: Inline[] } | { latex: string };

export interface TableRow {
  cells: TableCell[];
  space?: string; // \\[2pt]: the length between the brackets after the row's \\
}

// What sits around the tabular inside the float, in the file's order:
// \centering, the caption, the label, the tabular itself, or a line kept as
// LaTeX (\small, \setlength{\tabcolsep}{4pt}).
export type FramePiece = 'centering' | 'caption' | 'label' | 'tabular' | { latex: string };

export interface TableData {
  kind: 'table';
  placement: string | null; // the table's [ht], without brackets; null when it has none
  wide: boolean; // table*: across both columns of a two-column page
  frame: FramePiece[];
  caption?: Inline[];
  label?: string;
  ruled: boolean; // REVTeX's ruledtabular around the tabular
  columns: TableColumn[];
  // What the column list has before each column and after the last: '', |,
  // ||, @{}, as LaTeX. One more than the columns.
  seps: string[];
  rows: TableRow[];
  // The rules above each row and, last, under the last row. One more than the rows.
  rules: TableRule[][];
}

export const BOOKTABS: RuleKind[] = ['toprule', 'midrule', 'bottomrule', 'cmidrule', 'addlinespace'];

// The packages a table needs: booktabs when one of its rules is booktabs'.
export function tablePackages(t: Pick<TableData, 'rules'>): Package[] {
  return t.rules.some((g) => g.some((r) => BOOKTABS.includes(r.kind))) ? ['booktabs'] : [];
}

// ---- Reading -----------------------------------------------------------------

export type Read<T> = { data: T } | { why: string };

const SIZE = /^\\(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)(?![A-Za-z@])/;
const LENGTHS = 'tabcolsep|arraystretch|arrayrulewidth|extrarowheight|aboverulesep|belowrulesep|heavyrulewidth|lightrulewidth|doublerulesep';
// \setlength{\tabcolsep}{4pt}, \setlength\tabcolsep{4pt}, \renewcommand{\arraystretch}{1.2},
// \renewcommand\arraystretch{1.2}, \def\arraystretch{1.2}: one argument of plain text.
const SPACING = new RegExp(`^\\\\(?:setlength|renewcommand|def)\\s*(?:\\{\\s*\\\\(?:${LENGTHS})\\s*\\}|\\\\(?:${LENGTHS})(?![A-Za-z@]))\\s*\\{[^{}\\\\%]*\\}`);
const LABEL = /^[^{}\\%]*$/;
// A label at the end or the start of the caption's text, as papers put
// them: \caption{Gates.\label{tab:gates}}, \caption{\label{tab:gates}Gates.}.
export const LABEL_IN_CAPTION = /\s*\\label\{([^{}\\%]*)\}\s*$|^\s*\\label\{([^{}\\%]*)\}\s*/;

// The table for a table environment's contents (between its \begin line's
// placement and \end), or why it stays raw LaTeX.
export function readTableWhy(env: 'table' | 'table*', placement: string | null, inner: string): Read<TableData> {
  if (hasComment(inner)) return { why: 'a comment' };
  const frame: FramePiece[] = [];
  let captionLatex: string | null = null;
  let label: string | undefined;
  let tab: { ruled: boolean; spec: string; body: string } | null = null;
  let i = 0;
  const argument = (open: number): { text: string; next: number } | null => {
    if (inner[open] !== '{') return null;
    const close = matchBrace(inner, open);
    return close === null ? null : { text: inner.slice(open + 1, close), next: close + 1 };
  };
  for (;;) {
    const space = /^[ \t]*(?:\r?\n[ \t]*)?/.exec(inner.slice(i))![0];
    i += space.length;
    if (/^\r?\n/.test(inner.slice(i))) return { why: 'a blank line' };
    if (i >= inner.length) break;
    const rest = inner.slice(i);
    const size = SIZE.exec(rest) ?? SPACING.exec(rest);
    if (size) {
      frame.push({ latex: size[0] });
      i += size[0].length;
      continue;
    }
    const word = /^\\([A-Za-z]+)(?![A-Za-z@])/.exec(rest);
    if (!word) return { why: 'text outside the tabular' };
    const name = word[1];
    const at = i + word[0].length;
    if (name === 'centering') {
      if (frame.includes('centering')) return { why: 'two \\centering' };
      frame.push('centering');
      i = at;
    } else if (name === 'caption') {
      if (captionLatex !== null || frame.includes('label')) return { why: 'the caption after the label' };
      const arg = argument(at);
      if (!arg) return { why: 'a caption with a short form' };
      captionLatex = arg.text;
      const inside = LABEL_IN_CAPTION.exec(captionLatex);
      if (inside) {
        captionLatex = captionLatex.slice(0, inside.index) + captionLatex.slice(inside.index + inside[0].length);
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
    } else if (name === 'begin') {
      const envName = /^\\begin\{([A-Za-z*]+)\}/.exec(rest)?.[1];
      if (tab) return { why: 'two tabulars' };
      if (envName !== 'tabular' && envName !== 'ruledtabular') return { why: `\\begin{${envName ?? '?'}}` };
      const afterBegin = i + `\\begin{${envName}}`.length;
      const end = findEnvEnd(inner, afterBegin, envName);
      if (!end) return { why: 'an environment that isn’t closed' };
      let tabular = inner.slice(i, end.end);
      const ruled = envName === 'ruledtabular';
      if (ruled) {
        const contents = inner.slice(afterBegin, end.start);
        if (!/^\s*\\begin\{tabular\}/.test(contents) || !/\\end\{tabular\}\s*$/.test(contents)) return { why: 'ruledtabular holding more than a tabular' };
        tabular = contents.trim();
      }
      const t = readTabularEnv(tabular);
      if ('why' in t) return t;
      tab = { ruled, ...t.data };
      frame.push('tabular');
      i = end.end;
    } else return { why: `\\${name}` };
  }
  if (!tab) return { why: 'no tabular' };
  const cols = readColumns(tab.spec);
  if ('why' in cols) return cols;
  const body = readBody(tab.body, cols.data.columns.length);
  if ('why' in body) return body;
  let caption: Inline[] | undefined;
  if (captionLatex !== null) {
    const parsed = parseInline(captionLatex);
    if (!parsed) return { why: 'a caption beyond inline markup' };
    caption = parsed;
    // An empty \caption{} still numbers the table: keep it raw.
    if (!caption.length) return { why: 'an empty caption' };
  }
  return {
    data: {
      kind: 'table',
      placement,
      wide: env === 'table*',
      frame,
      ...(caption && { caption }),
      ...(label !== undefined && { label }),
      ruled: tab.ruled,
      ...cols.data,
      ...body.data,
    },
  };
}

export function readTable(env: 'table' | 'table*', placement: string | null, inner: string): TableData | null {
  const r = readTableWhy(env, placement, inner);
  return 'data' in r ? r.data : null;
}

// \begin{tabular}{spec} body \end{tabular}, without a position ([t]).
function readTabularEnv(s: string): Read<{ spec: string; body: string }> {
  const m = /^\\begin\{tabular\}\s*/.exec(s);
  if (!m) return { why: 'not a tabular' };
  let at = m[0].length;
  if (s[at] === '[') return { why: 'a tabular with a position' };
  if (s[at] !== '{') return { why: 'a tabular without columns' };
  const close = matchBrace(s, at);
  if (close === null) return { why: 'a column list that isn’t closed' };
  const spec = s.slice(at + 1, close);
  at = close + 1;
  const end = s.lastIndexOf('\\end{tabular}');
  return { data: { spec, body: s.slice(at, end) } };
}

// The column list: l, c, r, p{…}; | and @{…} between; *{n}{…} spelled out.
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
      } else if (c === 'p') {
        const open = s.indexOf('{', i);
        if (open !== i + 1 && !isBlank(s.slice(i + 1, open))) return 'a p column without a width';
        const close = open < 0 ? null : matchBrace(s, open);
        if (close === null) return 'a p column without a width';
        columns.push({ align: 'p', width: s.slice(open + 1, close).trim() });
        seps.push('');
        i = close + 1;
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

const RULE = /^\\(hline|cline|toprule|midrule|bottomrule|cmidrule|addlinespace)(?![A-Za-z@])/;
const MERGED = /\\(multicolumn|multirow)(?![A-Za-z@])/;
const ROW_RULES = /\\(hline|cline|toprule|midrule|bottomrule|cmidrule|addlinespace|noalign|specialrule|hhline)(?![A-Za-z@])/;

// The rules at the start of `s`, and where the row's text starts after them.
function readRules(s: string, columns: number): Read<{ rules: TableRule[]; next: number }> {
  const rules: TableRule[] = [];
  let i = 0;
  for (;;) {
    while (i < s.length && /\s/.test(s[i])) i++;
    const m = RULE.exec(s.slice(i));
    if (!m) return { data: { rules, next: i } };
    const kind = m[1] as RuleKind;
    i += m[0].length;
    const rule: TableRule = { kind };
    const skip = () => {
      while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
    };
    if (kind !== 'hline' && kind !== 'cline') {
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

// The rows of a tabular's body, with the rules between them.
function readBody(body: string, columns: number): Read<{ rows: TableRow[]; rules: TableRule[][] }> {
  if (MERGED.test(body)) return { why: 'merged cells' };
  const all = cuts(body);
  if (!all) return { why: 'cells that don’t close' };
  const rows: TableRow[] = [];
  const rules: TableRule[][] = [];
  let start = 0;
  const ends = all.filter((c) => c.kind === '\\\\');
  for (let r = 0; r <= ends.length; r++) {
    const end = r < ends.length ? ends[r].at : body.length;
    const piece = body.slice(start, end);
    const above = readRules(piece, columns);
    if ('why' in above) return above;
    const text = piece.slice(above.data.rules.length ? above.data.next : 0);
    const textAt = start + (above.data.rules.length ? above.data.next : 0);
    rules.push(above.data.rules);
    if (r === ends.length) {
      // After the last \\: only rules may follow, or a last row without one.
      if (isBlank(text)) break;
    }
    if (ROW_RULES.test(text)) return { why: 'a rule inside a row' };
    const cellCuts = all.filter((c) => c.kind === '&' && c.at >= textAt && c.at < end);
    if (cellCuts.length + 1 > columns) return { why: 'more cells than columns' };
    const cells: TableCell[] = [];
    let from = textAt;
    for (const c of [...cellCuts, { at: end }]) {
      const latex = body.slice(from, c.at).trim();
      const content = parseInline(latex, 'strict');
      cells.push(content ? { content } : { latex });
      from = c.at + 1;
    }
    // A row may stop before the last column; the rest are empty.
    while (cells.length < columns) cells.push({ content: [] });
    const row: TableRow = { cells };
    start = end;
    if (r < ends.length) {
      start = end + 2;
      if (body[start] === '*') return { why: 'a \\\\*' };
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
  return { data: { rows, rules } };
}

// ---- Writing -----------------------------------------------------------------

const columnLatex = (c: TableColumn) => (c.align === 'p' ? `p{${c.width ?? '3cm'}}` : c.align);

export function columnsLatex(t: Pick<TableData, 'columns' | 'seps'>): string {
  return t.columns.map((c, i) => (t.seps[i] ?? '') + columnLatex(c)).join('') + (t.seps[t.columns.length] ?? '');
}

export function ruleLatex(r: TableRule): string {
  let out = `\\${r.kind}`;
  if (r.width !== undefined) out += `[${r.width}]`;
  if (r.trim !== undefined) out += `(${r.trim})`;
  if (r.span) out += `{${r.span[0]}-${r.span[1]}}`;
  return out;
}

export const cellLatex = (c: TableCell): string => ('latex' in c ? c.latex : writeInline(c.content));

// Cells padded so the &s of a column line up, as people write tables by
// hand, unless a cell is too long for that to help.
function rowLines(t: TableData): string[] {
  const texts = t.rows.map((r) => r.cells.map(cellLatex));
  const widths = t.columns.map((_, k) => Math.max(0, ...texts.map((row) => [...(row[k] ?? '')].length)));
  const pad = widths.every((w) => w <= 40);
  // A column empty all the way down is "& &", not "&  &".
  return texts.map((row) => row.map((cell, k) => (pad && k < row.length - 1 ? cell + ' '.repeat(widths[k] - [...cell].length) : cell)).join(' & ').replace(/(?<!\\)& {2}(?=&)/g, '& ').trimEnd());
}

// The LaTeX a table block writes from its data.
export function tableLatex(t: TableData, nl: string): string {
  const env = t.wide ? 'table*' : 'table';
  const lines = [`\\begin{${env}}${t.placement === null ? '' : `[${t.placement}]`}`];
  const inner = t.ruled ? '    ' : '  ';
  const cells = rowLines(t);
  const tabular = [`\\begin{tabular}{${columnsLatex(t)}}`];
  const rules = (k: number) => {
    const g = t.rules[k] ?? [];
    if (g.length) tabular.push(`  ${g.map(ruleLatex).join(g.every((r) => r.kind === 'hline') ? '' : ' ')}`);
  };
  t.rows.forEach((row, k) => {
    rules(k);
    const last = k === t.rows.length - 1;
    const end = !last || (t.rules[k + 1] ?? []).length || row.space !== undefined ? ` \\\\${row.space !== undefined ? `[${row.space}]` : ''}` : '';
    tabular.push(`  ${cells[k]}${end}`);
  });
  rules(t.rows.length);
  tabular.push('\\end{tabular}');
  for (const piece of t.frame) {
    if (piece === 'centering') lines.push('  \\centering');
    else if (piece === 'caption') {
      if (t.caption?.length) lines.push(`  \\caption{${writeInline(t.caption, nl)}}`);
    } else if (piece === 'label') {
      if (t.label !== undefined) lines.push(`  \\label{${t.label}}`);
    } else if (piece === 'tabular') {
      if (t.ruled) lines.push('  \\begin{ruledtabular}');
      for (const l of tabular) lines.push(inner + l);
      if (t.ruled) lines.push('  \\end{ruledtabular}');
    } else lines.push(`  ${piece.latex}`);
  }
  lines.push(`\\end{${env}}`);
  return lines.join(nl);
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

// The rule styles the block's Lines menu offers, each as the rules it puts
// around a table of `rows` rows with a header row on top.
export type LineStyle = 'booktabs' | 'grid' | 'lines' | 'none';
export function rulesFor(style: LineStyle, rows: number): TableRule[][] {
  const out: TableRule[][] = Array.from({ length: rows + 1 }, () => []);
  if (style === 'booktabs') {
    out[0] = [{ kind: 'toprule' }];
    if (rows > 1) out[1] = [{ kind: 'midrule' }];
    out[rows] = [{ kind: 'bottomrule' }];
  } else if (style === 'lines') {
    out[0] = [{ kind: 'hline' }];
    if (rows > 1) out[1] = [{ kind: 'hline' }];
    out[rows] = [{ kind: 'hline' }];
  } else if (style === 'grid') {
    for (const g of out) g.push({ kind: 'hline' });
  }
  return out;
}
export const sepsFor = (style: LineStyle, columns: number): string[] =>
  Array.from({ length: columns + 1 }, () => (style === 'grid' ? '|' : ''));

// Is the caption above the tabular? Where the frame puts it; above when it
// has none yet, as tables mostly have it.
export function captionAbove(frame: FramePiece[]): boolean {
  const c = frame.indexOf('caption');
  return c === -1 || c < frame.indexOf('tabular');
}

// The frame with the caption on the side asked for, and a place for a
// caption and a label once there is one; the rest stays where it was, so a
// table nobody changed is the same as read. The label stays right after the
// caption, as LaTeX numbers a label from the caption before it.
export function frameFor(frame: FramePiece[], above: boolean, hasCaption: boolean, hasLabel: boolean): FramePiece[] {
  let f = [...frame];
  const at = (p: FramePiece) => f.indexOf(p);
  if (at('caption') !== -1 && captionAbove(f) !== above) {
    const label = at('label') === at('caption') + 1;
    f = f.filter((p) => p !== 'caption' && !(label && p === 'label'));
    const moved: FramePiece[] = label ? ['caption', 'label'] : ['caption'];
    f.splice(above ? at('tabular') : at('tabular') + 1, 0, ...moved);
  }
  if (hasCaption && at('caption') === -1) {
    const label = at('label');
    f.splice(above ? (label !== -1 && label < at('tabular') ? label : at('tabular')) : at('tabular') + 1, 0, 'caption');
  }
  if (hasLabel && at('label') === -1) f.splice(at('caption') !== -1 ? at('caption') + 1 : at('tabular'), 0, 'label');
  return f;
}

// Which of the Lines menu's styles a table's rules are, or null when they're
// its own.
export function lineStyleOf(t: Pick<TableData, 'rules' | 'seps'>): LineStyle | null {
  const same = (a: TableRule[][], b: TableRule[][]) => JSON.stringify(a) === JSON.stringify(b);
  const plainSeps = t.seps.every((s) => s === '' || s === '@{}');
  const rows = t.rules.length - 1;
  for (const style of ['booktabs', 'lines', 'none'] as const) if (same(t.rules, rulesFor(style, rows)) && plainSeps) return style;
  if (same(t.rules, rulesFor('grid', rows)) && t.seps.every((s) => s === '|')) return 'grid';
  return null;
}
