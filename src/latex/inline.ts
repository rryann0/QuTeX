// Inline content: reading a stretch of LaTeX into text, math and reference
// nodes, and writing them back. A stretch that uses anything beyond the inline
// markup of docs/SPEC.md ("Reading a .tex back into blocks") is refused
// (parseInline returns null), and its block is kept as raw LaTeX.
//
// The title, author and date take a little more (parseTitleField), for the
// title block to draw them as the PDF does. They are only drawn, never
// written back from these nodes.

import type { Inline, Mark, RefCommand } from './model.ts';
import { bracesBalanced, hasComment } from './scan.ts';
import { citeNotes, isCite } from './cites.ts';

// What a title field may hold besides the inline markup: typewriter type,
// a size (\small and the like), a line break (\\) and a \thanks footnote.
export const SIZES = ['tiny', 'scriptsize', 'footnotesize', 'small', 'large', 'Large', 'LARGE', 'huge', 'Huge'] as const;
export type Size = (typeof SIZES)[number];
export type TitleMark = Mark | 'typewriter' | Size;
const isSize = (name: string): name is Size => (SIZES as readonly string[]).includes(name);
export type TitleNode =
  | { type: 'text'; text: string; marks: TitleMark[] }
  | { type: 'math'; latex: string; delim: 'dollar' | 'paren'; marks: TitleMark[] }
  | { type: 'ref'; command: RefCommand; key: string; notes?: string[]; marks: TitleMark[] }
  | { type: 'break' }
  | { type: 'thanks' };

const MARK_COMMANDS: Record<string, Mark> = { textbf: 'bold', textit: 'italic', emph: 'emph' };
const COMMAND_OF: Record<Mark, string> = { bold: 'textbf', italic: 'textit', emph: 'emph' };
// \ref, \eqref and the citations (src/latex/cites.ts).
const isRef = (name: string) => name === 'ref' || name === 'eqref' || isCite(name);
const ESCAPED = '%&_#${}';
// Commands the writer uses for characters that have no escape of their own.
const CHAR_COMMANDS: Record<string, string> = {
  textasciitilde: '~',
  textasciicircum: '^',
  textbackslash: '\\',
  textless: '<',
  textgreater: '>',
  textbar: '|',
};

const isSpace = (c: string) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

function skipSpaces(s: string, i: number, to: number): number {
  while (i < to && isSpace(s[i])) i++;
  return i;
}

// The "}" closing the "{" at `open`, or null. Refuses comments.
function closeBrace(s: string, open: number, to: number): number | null {
  let depth = 0;
  for (let i = open; i < to; i++) {
    const c = s[i];
    if (c === '\\') i++;
    else if (c === '%') return null;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return null;
}

// The "]" closing the "[" at `open`, outside braces, or null. Refuses
// comments and an unclosed brace.
function closeBracket(s: string, open: number, to: number): number | null {
  let depth = 0;
  for (let i = open + 1; i < to; i++) {
    const c = s[i];
    if (c === '\\') i++;
    else if (c === '%') return null;
    else if (c === '{') depth++;
    else if (c === '}' && --depth < 0) return null;
    else if (c === ']' && depth === 0) return i;
  }
  return null;
}

// Math between delimiters, with its line breaks turned into spaces.
function mathLatex(raw: string): string | null {
  if (hasComment(raw) || !bracesBalanced(raw)) return null;
  return raw.replace(/[ \t]*\r?\n[ \t]*/g, ' ');
}

// Reads s[from, to) into `out`, with `marks` applied. false when it holds
// markup outside the inline set (or, with `title`, the title field's set).
function parseSeq(s: string, from: number, to: number, marks: TitleMark[], out: TitleNode[], title = false): boolean {
  let buf = '';
  // A size command changes the marks for the rest of the group.
  let cur = marks;
  const flush = () => {
    if (buf) out.push({ type: 'text', text: buf, marks: cur });
    buf = '';
  };
  let i = from;
  while (i < to) {
    const c = s[i];
    if (isSpace(c)) {
      if (!buf.endsWith(' ')) buf += ' ';
      i++;
      continue;
    }
    if (c === '$') {
      if (s[i + 1] === '$') return false; // display math belongs in an equation block
      let k = i + 1;
      while (k < to && s[k] !== '$') k += s[k] === '\\' ? 2 : 1;
      if (k >= to) return false;
      const latex = mathLatex(s.slice(i + 1, k));
      if (latex === null || latex.trim() === '') return false;
      flush();
      out.push({ type: 'math', latex, delim: 'dollar', marks: cur });
      i = k + 1;
      continue;
    }
    if (c === '\\') {
      const n = s[i + 1];
      if (n === '(') {
        let k = i + 2;
        while (k < to && !(s[k] === '\\' && s[k + 1] === ')')) k += s[k] === '\\' ? 2 : 1;
        if (k >= to) return false;
        const latex = mathLatex(s.slice(i + 2, k));
        if (latex === null || latex.trim() === '') return false;
        flush();
        out.push({ type: 'math', latex, delim: 'paren', marks: cur });
        i = k + 2;
        continue;
      }
      if (n !== undefined && ESCAPED.includes(n)) {
        buf += n;
        i += 2;
        continue;
      }
      if (title && n === '\\') {
        // A line break, with an optional length after it: \\[2pt].
        flush();
        out.push({ type: 'break' });
        i = skipSpaces(s, i + 2, to);
        if (s[i] === '[') {
          const close = s.indexOf(']', i);
          if (close < 0 || close >= to) return false;
          i = skipSpaces(s, close + 1, to); // a new line starts without a space
        }
        continue;
      }
      const m = /^[A-Za-z]+/.exec(s.slice(i + 1, Math.min(to, i + 40)));
      if (!m) return false; // \\, \, and other control symbols
      const name = m[0];
      let j = i + 1 + name.length;
      if (name in CHAR_COMMANDS) {
        if (!s.startsWith('{}', j)) return false;
        buf += CHAR_COMMANDS[name];
        i = j + 2;
        continue;
      }
      if (title && (isSize(name) || name === 'normalsize')) {
        // A size, from here to the end of the group; spaces after it go.
        flush();
        cur = [...cur.filter((m) => !isSize(m)), ...(isSize(name) ? [name] : [])];
        i = skipSpaces(s, j, to);
        continue;
      }
      if (title && name === 'vspace' && s[j] === '*') j++;
      j = skipSpaces(s, j, to);
      // A starred citation: \citet*{key}.
      let command = name;
      if (s[j] === '*' && isCite(`${name}*`)) {
        command = `${name}*`;
        j = skipSpaces(s, j + 1, to);
      }
      // A citation's notes: \cite[p.~3]{key}, \citep[see][p.~3]{key}.
      const notes: string[] = [];
      while (isCite(command) && s[j] === '[' && notes.length < citeNotes(command)) {
        const end = closeBracket(s, j, to);
        if (end === null) return false;
        notes.push(s.slice(j + 1, end));
        j = skipSpaces(s, end + 1, to);
      }
      if (s[j] !== '{') return false; // no other optional arguments, no bare commands
      const close = closeBrace(s, j, to);
      if (close === null) return false;
      const mark: TitleMark | undefined =
        MARK_COMMANDS[name] ?? (title && name === 'texttt' ? 'typewriter' : undefined);
      if (mark) {
        // A style inside the same style (\emph{a \emph{b}}) can print
        // differently from the style alone, so it stays raw LaTeX.
        if (cur.includes(mark)) return false;
        flush();
        if (!parseSeq(s, j + 1, close, [...cur, mark], out, title)) return false;
      } else if (title && name === 'thanks') {
        flush();
        out.push({ type: 'thanks' });
      } else if (title && name === 'vspace') {
        // Space the PDF leaves; not drawn.
      } else if (isRef(command)) {
        const key = s.slice(j + 1, close);
        if (/[\\{}%]/.test(key)) return false;
        flush();
        out.push({ type: 'ref', command: command as RefCommand, key, ...(notes.length ? { notes } : {}), marks: cur });
      } else {
        return false;
      }
      i = close + 1;
      continue;
    }
    if (c === '{') {
      if (s[i + 1] === '}') {
        i += 2; // an empty {} only breaks a ligature
        continue;
      }
      // In a title field, a group: {\small …} keeps its size inside.
      const close = title ? closeBrace(s, i, to) : null;
      if (close === null) return false;
      flush();
      if (!parseSeq(s, i + 1, close, cur, out, title)) return false;
      i = close + 1;
      continue;
    }
    if (c === '}' || c === '%' || c === '&' || c === '#' || c === '^' || c === '_') return false;
    if (c === '~') buf += '\u00a0';
    else if (s.startsWith('---', i)) {
      buf += '—';
      i += 3;
      continue;
    } else if (s.startsWith('--', i)) {
      buf += '–';
      i += 2;
      continue;
    } else if (s.startsWith('``', i)) {
      buf += '“';
      i += 2;
      continue;
    } else if (s.startsWith("''", i)) {
      buf += '”';
      i += 2;
      continue;
    } else if (c === "'") buf += '’';
    else if (c === '`') buf += '‘';
    else buf += c;
    i++;
  }
  flush();
  return true;
}

const sameMarks = (a: TitleMark[], b: TitleMark[]) => a.length === b.length && a.every((m, i) => m === b[i]);

// Trims the ends, merges neighbouring text with the same marks and drops
// empty text.
export function normalize<T extends TitleNode>(nodes: T[]): T[] {
  const out: T[] = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    if (n.type === 'text' && prev?.type === 'text' && sameMarks(prev.marks, n.marks)) {
      out[out.length - 1] = { ...prev, text: (prev.text + n.text).replace(/ {2,}/g, ' ') };
    } else out.push(n);
  }
  const first = out[0];
  if (first?.type === 'text') out[0] = { ...first, text: first.text.replace(/^ +/, '') };
  const last = out[out.length - 1];
  if (last?.type === 'text') out[out.length - 1] = { ...last, text: last.text.replace(/ +$/, '') };
  return out.filter((n) => n.type !== 'text' || n.text !== '');
}

// Reads inline LaTeX (a paragraph, a heading, a list item). null when it holds
// anything outside the inline set, or a blank line.
export function parseInline(src: string): Inline[] | null {
  if (/\n[ \t\r]*\n/.test(src)) return null;
  const out: TitleNode[] = [];
  if (!parseSeq(src, 0, src.length, [], out)) return null;
  return normalize(out as Inline[]);
}

// Reads \title{}, \author{} or \date{} for drawing: the inline markup plus
// \texttt{}, sizes, braces, \\ and \thanks{}, with \vspace{} left out. null when the field
// holds anything else (the title block then shows its LaTeX).
export function parseTitleField(src: string): TitleNode[] | null {
  if (/\n[ \t\r]*\n/.test(src)) return null;
  const out: TitleNode[] = [];
  if (!parseSeq(src, 0, src.length, [], out, true)) return null;
  return normalize(out);
}

// ---- Writing ----------------------------------------------------------

const TEXT_OUT: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  '%': '\\%',
  '&': '\\&',
  '#': '\\#',
  _: '\\_',
  $: '\\$',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  // pdfLaTeX's default fonts print a bare < > | as ¡ ¿ —.
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
  '\u00a0': '~',
  '–': '--',
  '—': '---',
  '“': '``',
  '”': "''",
  '‘': '`',
  '’': "'",
};

// Characters that TeX joins into one when they meet: "--" is a dash, "``" and
// "''" are quotes. Written next to each other they need a {} between them.
const LIGATURE = new Set(['-', '`', "'"]);

function append(out: string, piece: string): string {
  if (piece && LIGATURE.has(piece[0]) && out.endsWith(piece[0])) return out + '{}' + piece;
  return out + piece;
}

function textLatex(out: string, text: string): string {
  for (const ch of text) out = append(out, TEXT_OUT[ch] ?? ch);
  return out;
}

function nodeLatex(out: string, n: Inline): string {
  switch (n.type) {
    case 'text':
      return textLatex(out, n.text);
    case 'math':
      return out + (n.delim === 'paren' ? `\\(${n.latex}\\)` : `$${n.latex}$`);
    case 'ref':
      return out + `\\${n.command}${(n.notes ?? []).map((t) => `[${t}]`).join('')}{${n.key}}`;
  }
}

// Writes inline nodes as one line of LaTeX. Marks are kept in the order they
// nest, outermost first, so \textbf{a \emph{b} c} reads back and writes again
// the same way.
export function writeInline(nodes: Inline[]): string {
  let out = '';
  const open: Mark[] = [];
  for (const n of nodes) {
    if (n.type === 'math' && n.latex === '') continue;
    let keep = 0;
    while (keep < open.length && keep < n.marks.length && open[keep] === n.marks[keep]) keep++;
    while (open.length > keep) {
      out += '}';
      open.pop();
    }
    for (let k = keep; k < n.marks.length; k++) {
      out += `\\${COMMAND_OF[n.marks[k]]}{`;
      open.push(n.marks[k]);
    }
    out = nodeLatex(out, n);
  }
  return out + '}'.repeat(open.length);
}

// The text of inline nodes, as plain characters (for outlines and titles).
export function plainText(nodes: Inline[]): string {
  return nodes.map((n) => (n.type === 'text' ? n.text : n.type === 'math' ? n.latex : n.key)).join('');
}

