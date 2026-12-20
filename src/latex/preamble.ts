// The preamble, for the title block and the Document panel (docs/SPEC.md,
// "The preamble"): \title{}, \author{} and \date{} read and changed in place,
// the part the panel's code box shows, and the \usepackage lines the app adds
// when a block needs one. Everything works on offsets into the preamble's
// text, so what isn't changed keeps every byte.

import { bracesBalanced, findToken, hasComment, lineContentEnd, matchBrace } from './scan.ts';

// Where the first \name{...} sits: `start` is its backslash, `open` and
// `close` its braces. null when absent.
export function argumentAt(preamble: string, name: string): { start: number; open: number; close: number } | null {
  let from = 0;
  for (;;) {
    const at = findToken(preamble, `\\${name}`, from);
    if (at === null) return null;
    let open = at + name.length + 1;
    while (preamble[open] === ' ' || preamble[open] === '\t') open++;
    if (/[A-Za-z]/.test(preamble[at + name.length + 1] ?? '') || preamble[open] !== '{') {
      from = at + 1; // a longer command, such as \titleformat
      continue;
    }
    const close = matchBrace(preamble, open);
    return close === null ? null : { start: at, open, close };
  }
}

// The argument of the first \name{...} in the preamble, or null when absent.
export function preambleArgument(preamble: string, name: string): string | null {
  const at = argumentAt(preamble, name);
  return at && preamble.slice(at.open + 1, at.close);
}

// What \today prints in LaTeX's default English: "December 5, 2026".
export function todayAsLatex(now = new Date()): string {
  return now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

// ---- The Document panel's fields --------------------------------------------

export type FieldName = 'title' | 'author' | 'date';
export const FIELD_NAMES: FieldName[] = ['title', 'author', 'date'];

// A \title{}, \author{} or \date{} the panel shows as a field: the one the
// title block draws, alone on its line, its argument on that line too.
export interface FieldLine {
  name: FieldName;
  value: string; // the argument, as LaTeX
  from: number; // the argument, between the braces
  to: number;
  lineFrom: number; // its line, without the line break
  lineTo: number;
}

export function fieldLines(preamble: string): FieldLine[] {
  const out: FieldLine[] = [];
  for (const name of FIELD_NAMES) {
    const at = argumentAt(preamble, name);
    if (!at) continue;
    const value = preamble.slice(at.open + 1, at.close);
    const lineFrom = preamble.lastIndexOf('\n', at.start - 1) + 1;
    const lineTo = lineContentEnd(preamble, at.close);
    const alone = preamble.slice(lineFrom, at.start).trim() === '' && preamble.slice(at.close + 1, lineTo).trim() === '';
    if (alone && !/[\r\n]/.test(value)) out.push({ name, value, from: at.open + 1, to: at.close, lineFrom, lineTo });
  }
  return out;
}

// Why a field's text can't go into the preamble yet, or null when it can.
// Written as it is, it would end the command early (a % comments out the
// closing brace) or run on past it (a lone \ at the end makes the closing
// brace a printed one, \}).
export function fieldProblem(value: string): string | null {
  if (hasComment(value)) return 'A % starts a comment in LaTeX. Write \\% for a percent sign.';
  if (/(^|[^\\])(\\\\)*\\$/.test(value)) return 'A \\ starts a command in LaTeX. Type the rest of it, or \\textbackslash for a backslash.';
  if (!bracesBalanced(value)) return 'The braces { } don’t match yet.';
  return null;
}

// The preamble with a field's argument replaced. A field typed over two
// lines is kept on one.
export function setField(preamble: string, name: FieldName, value: string): string {
  const field = fieldLines(preamble).find((f) => f.name === name);
  if (!field) return preamble;
  return preamble.slice(0, field.from) + value.replace(/[\r\n]+/g, ' ') + preamble.slice(field.to);
}

// The preamble with a field changed, or why it can't be yet. Besides the
// problems above, the field must read back as typed, so it never drops out
// of the panel.
export function changeField(preamble: string, name: FieldName, value: string): { preamble: string } | { problem: string } {
  const problem = fieldProblem(value);
  if (problem) return { problem };
  const next = setField(preamble, name, value);
  const back = fieldLines(next).find((f) => f.name === name)?.value;
  if (back !== value.replace(/[\r\n]+/g, ' ')) return { problem: 'LaTeX would read this field differently. Check its \\ commands and braces.' };
  return { preamble: next };
}

// ---- The code box -----------------------------------------------------------

// The code box shows the preamble up to \begin{document}, without the blank
// lines before it; `tail` is the rest, kept as it is: code + tail is the
// preamble.
export function splitPreamble(preamble: string): { code: string; tail: string } {
  let end = findToken(preamble, '\\begin{document}') ?? preamble.length;
  while (end > 0 && ' \t\r\n'.includes(preamble[end - 1])) end--;
  return { code: preamble.slice(0, end), tail: preamble.slice(end) };
}

// ---- Packages -----------------------------------------------------------------

// After a command at `at`: its optional [...] skipped, then its {...}.
function braceAfter(s: string, at: number, name: string): { open: number; close: number } | null {
  let i = at + name.length + 1;
  if (/[A-Za-z]/.test(s[i] ?? '')) return null; // a longer command
  while (/\s/.test(s[i] ?? '')) i++;
  if (s[i] === '[') {
    const close = s.indexOf(']', i);
    if (close < 0) return null;
    i = close + 1;
    while (/\s/.test(s[i] ?? '')) i++;
  }
  if (s[i] !== '{') return null;
  const close = matchBrace(s, i);
  return close === null ? null : { open: i, close };
}

// The packages the preamble loads with \usepackage or \RequirePackage, and
// where the last of those commands ends.
export function loadedPackages(preamble: string): { names: Set<string>; lastEnd: number | null } {
  const names = new Set<string>();
  let lastEnd: number | null = null;
  for (const command of ['usepackage', 'RequirePackage']) {
    for (let at = findToken(preamble, `\\${command}`); at !== null; at = findToken(preamble, `\\${command}`, at + 1)) {
      const arg = braceAfter(preamble, at, command);
      if (!arg) continue;
      for (const name of preamble.slice(arg.open + 1, arg.close).split(',')) {
        const n = name.replace(/%[^\n]*/g, '').trim();
        if (n) names.add(n);
      }
      if (lastEnd === null || arg.close + 1 > lastEnd) lastEnd = arg.close + 1;
    }
  }
  return { names, lastEnd };
}

// What a block may need from the preamble (docs/SPEC.md, "The preamble").
// 'quantikz2' is TikZ's library, loaded with \usetikzlibrary, not a package.
// 'pgfplots' (a histogram) comes with its compat line, without which pgfplots
// warns that it runs in an old mode. 'graphicx' is for an image figure;
// 'booktabs' for a table's rules, 'multirow' for its merged rows, 'tabularx'
// and 'array' for its columns; 'natbib', with [numbers], for the cite
// popup's Use natbib.
export type Package = 'amsmath' | 'amsthm' | 'braket' | 'enumitem' | 'graphicx' | 'booktabs' | 'multirow' | 'array' | 'tabularx' | 'tikz' | 'quantikz2' | 'adjustbox' | 'pgfplots' | 'natbib';

// The order lines are added in when several are added at once: braket before
// TikZ (quantikz2 defines a \braket of its own only when nothing has yet), and
// TikZ before its library.
const ORDER: Package[] = ['amsmath', 'amsthm', 'braket', 'enumitem', 'graphicx', 'booktabs', 'multirow', 'array', 'tabularx', 'tikz', 'quantikz2', 'adjustbox', 'pgfplots', 'natbib'];

// The line that loads it (two for pgfplots, joined by \n). natbib comes
// with numbers, so the cites print as they did without it (the cite
// popup's Use natbib).
export const packageLine = (p: Package): string =>
  p === 'quantikz2'
    ? '\\usetikzlibrary{quantikz2}'
    : p === 'pgfplots'
      ? '\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.18}'
      : p === 'natbib'
        ? '\\usepackage[numbers]{natbib}'
        : `\\usepackage{${p}}`;

// The TikZ libraries the preamble loads with \usetikzlibrary, and where the
// last of those lines ends.
function tikzLibraries(preamble: string): { names: Set<string>; lastEnd: number | null } {
  const names = new Set<string>();
  let lastEnd: number | null = null;
  for (let at = findToken(preamble, '\\usetikzlibrary'); at !== null; at = findToken(preamble, '\\usetikzlibrary', at + 1)) {
    const arg = braceAfter(preamble, at, 'usetikzlibrary');
    if (!arg) continue;
    for (const name of preamble.slice(arg.open + 1, arg.close).split(',')) {
      const n = name.replace(/%[^\n]*/g, '').trim();
      if (n) names.add(n);
    }
    if (lastEnd === null || arg.close + 1 > lastEnd) lastEnd = arg.close + 1;
  }
  return { names, lastEnd };
}

function documentClass(preamble: string): { name: string; end: number } | null {
  const at = findToken(preamble, '\\documentclass');
  const arg = at === null ? null : braceAfter(preamble, at, 'documentclass');
  return arg && { name: preamble.slice(arg.open + 1, arg.close).trim(), end: arg.close + 1 };
}

// Does the preamble already give what `pkg` gives? amsmath also comes with
// mathtools, physics and the AMS classes; \ket and \bra with physics, or
// with the preamble's own definitions of them; TikZ and its quantikz2 library
// with the quantikz package, which loads both.
export function provides(preamble: string, pkg: Package): boolean {
  const { names } = loadedPackages(preamble);
  if (names.has(pkg)) return true;
  if (pkg === 'amsmath') return names.has('mathtools') || names.has('physics') || /^ams(art|book|proc)$/.test(documentClass(preamble)?.name ?? '');
  if (pkg === 'braket') return names.has('physics') || findToken(preamble, '\\ket') !== null || findToken(preamble, '\\bra') !== null;
  if (pkg === 'amsthm') return names.has('thmtools') || /^ams(art|book|proc)$/.test(documentClass(preamble)?.name ?? '');
  if (pkg === 'tikz') return names.has('quantikz');
  if (pkg === 'array') return names.has('tabularx');
  if (pkg === 'graphicx') return names.has('adjustbox');
  if (pkg === 'quantikz2') return names.has('quantikz') || tikzLibraries(preamble).names.has('quantikz2');
  return false;
}

// The preamble with a line for each of `pkgs` (\usepackage, or
// \usetikzlibrary for quantikz2), in ORDER, after the line of
// the last \usepackage (or else after \documentclass's line, or else at the
// top). Nothing is removed.
export function addPackages(preamble: string, pkgs: Package[]): string {
  if (!pkgs.length) return preamble;
  const newline = preamble.includes('\r\n') ? '\r\n' : '\n';
  const lines = [...pkgs].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).map((p) => packageLine(p).replace(/\n/g, newline));
  // After the last line loading a package or a TikZ library, so a library
  // stays next to TikZ.
  const ends = [loadedPackages(preamble).lastEnd, tikzLibraries(preamble).lastEnd].filter((e) => e !== null);
  const after = ends.length ? Math.max(...ends) : (documentClass(preamble)?.end ?? null);
  if (after === null) return lines.map((l) => l + newline).join('') + preamble;
  const eol = lineContentEnd(preamble, after);
  if (eol === preamble.length) return preamble + lines.map((l) => newline + l).join('');
  const next = preamble.startsWith('\r\n', eol) ? eol + 2 : eol + 1;
  return preamble.slice(0, next) + lines.map((l) => l + newline).join('') + preamble.slice(next);
}

// ---- Columns --------------------------------------------------------------------

// Is the document set in two columns? A circuit can then be set across both
// (Full width). Two columns: the class's twocolumn option, IEEEtran (two
// columns unless told onecolumn), or a \twocolumn in the preamble or in
// `body` (raw LaTeX blocks).
export function twoColumn(preamble: string | null, body: string[] = []): boolean {
  if (preamble !== null) {
    const at = findToken(preamble, '\\documentclass');
    const options = at === null ? null : /^\\documentclass\s*\[([^\]]*)\]/.exec(preamble.slice(at));
    const list = new Set((options?.[1] ?? '').split(',').map((o) => o.replace(/%[^\n]*/g, '').trim()));
    if (list.has('twocolumn')) return true;
    if (documentClass(preamble)?.name === 'IEEEtran' && !list.has('onecolumn')) return true;
    if (findToken(preamble, '\\twocolumn') !== null) return true;
  }
  return body.some((t) => findToken(t, '\\twocolumn') !== null);
}
