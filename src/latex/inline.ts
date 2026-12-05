// Inline content: reading a stretch of LaTeX into text, math and reference
// nodes, and writing them back. A stretch that uses anything beyond the inline
// markup of docs/SPEC.md ("Reading a .tex back into blocks") is refused
// (parseInline returns null), and its block is kept as raw LaTeX.

import type { Inline, Mark } from './model.ts';
import { bracesBalanced, hasComment } from './scan.ts';

const MARK_COMMANDS: Record<string, Mark> = { textbf: 'bold', textit: 'italic', emph: 'emph' };
const COMMAND_OF: Record<Mark, string> = { bold: 'textbf', italic: 'textit', emph: 'emph' };
const REF_COMMANDS = new Set(['ref', 'eqref', 'cite']);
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

// Math between delimiters, with its line breaks turned into spaces.
function mathLatex(raw: string): string | null {
  if (hasComment(raw) || !bracesBalanced(raw)) return null;
  return raw.replace(/[ \t]*\r?\n[ \t]*/g, ' ');
}

// Reads s[from, to) into `out`, with `marks` applied. false when it holds
// markup outside the inline set.
function parseSeq(s: string, from: number, to: number, marks: Mark[], out: Inline[]): boolean {
  let buf = '';
  const flush = () => {
    if (buf) out.push({ type: 'text', text: buf, marks });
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
      out.push({ type: 'math', latex, delim: 'dollar', marks });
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
        out.push({ type: 'math', latex, delim: 'paren', marks });
        i = k + 2;
        continue;
      }
      if (n !== undefined && ESCAPED.includes(n)) {
        buf += n;
        i += 2;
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
      j = skipSpaces(s, j, to);
      if (s[j] !== '{') return false; // no optional arguments, no bare commands
      const close = closeBrace(s, j, to);
      if (close === null) return false;
      if (name in MARK_COMMANDS) {
        flush();
        if (!parseSeq(s, j + 1, close, [...marks, MARK_COMMANDS[name]], out)) return false;
      } else if (REF_COMMANDS.has(name)) {
        const key = s.slice(j + 1, close);
        if (/[\\{}%]/.test(key)) return false;
        flush();
        out.push({ type: 'ref', command: name as 'ref' | 'eqref' | 'cite', key, marks });
      } else {
        return false;
      }
      i = close + 1;
      continue;
    }
    if (c === '{') {
      if (s[i + 1] !== '}') return false; // an empty {} only breaks a ligature
      i += 2;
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
    } else buf += c;
    i++;
  }
  flush();
  return true;
}

const sameMarks = (a: Mark[], b: Mark[]) => a.length === b.length && a.every((m, i) => m === b[i]);

// Trims the ends, merges neighbouring text with the same marks and drops
// empty text.
function normalize(nodes: Inline[]): Inline[] {
  const out: Inline[] = [];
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
  const out: Inline[] = [];
  if (!parseSeq(src, 0, src.length, [], out)) return null;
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
      return out + `\\${n.command}{${n.key}}`;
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

