// Inline content: reading a stretch of LaTeX into text, math and reference
// nodes, and writing them back. A command beyond the inline markup of
// docs/SPEC.md ("Reading a .tex back into blocks") is kept as a piece of
// LaTeX in its place ('tex': \SI{5}{\micro\second}, a comment
// at a line's end), so the text around it stays text (v0.5 step 7). A stretch
// that can't be cut that way (a display, a definition, a loose &) is refused
// (parseInline returns null), and its block is kept as raw LaTeX.
//
// The title, author and date take a little more (parseTitleField), for the
// title block to draw them as the PDF does. They are only drawn, never
// written back from these nodes.

import type { Edges, Inline, Mark, RefCommand } from './model.ts';
import { bracesBalanced, hasComment } from './scan.ts';
import { citeNotes, isCite } from './cites.ts';
import { LETTERS } from './complexity.ts';
import { packageCommands } from './mathCommands.ts';
import { ACCENTS, WORDS, accented, printedText } from './printed.ts';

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
// What parseSeq reads: 'strict', the inline markup alone; 'pieces', anything
// else kept as a piece of LaTeX too; 'title', a title field's set.
type Mode = 'strict' | 'pieces' | 'title';
// The names the file being read gives a meaning of its own (\renewcommand{\v}
// for a bold vector), so \v{E} in it isn't the letter Ě: those stay pieces.
let own: ReadonlySet<string> = new Set();
export function withNames<T>(names: Iterable<string>, read: () => T): T {
  const was = own;
  own = new Set(names);
  try {
    return read();
  } finally {
    own = was;
  }
}
export const namesIn = (preamble: string): string[] => {
  const text = preamble.replace(/(^|[^\\])%.*$/gm, '$1');
  const defined = [...text.matchAll(/\\(?:def|let|(?:re)?newcommand\*?|DeclareRobustCommand\*?|DeclareMathOperator\*?|(?:New|Renew|Declare)DocumentCommand)\s*\{?\s*\\([A-Za-z]+|['`^"~=.])/g)].map((m) => m[1]);
  const packages = packageCommands(text);
  return [...defined, ...LETTERS.filter((n) => packages.has(n))];
};

type AnyNode = TitleNode | { type: 'tex'; latex: string; marks: TitleMark[] } | { type: 'footnote'; content: Inline[]; marks: TitleMark[] };

const MARK_COMMANDS: Record<string, Mark> = { textbf: 'bold', textit: 'italic', emph: 'emph' };
const COMMAND_OF: Record<Mark, string> = { bold: 'textbf', italic: 'textit', emph: 'emph' };
// \ref, \eqref, cleveref's and hyperref's (crossref.ts) and the citations
// (src/latex/cites.ts).
const isRef = (name: string) => /^(ref|eqref|cref|Cref|autoref)$/.test(name) || isCite(name);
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

// Commands for characters that text holds as the character itself. The rest of
// printed.ts's list stay pieces: pdfLaTeX doesn't take all of them typed.
const CHARS = new Set(['AA', 'aa', 'ss', 'ae', 'AE', 'oe', 'OE', 'o', 'O', 'l', 'L', 'S', 'P', 'dag', 'ddag', 'copyright', 'pounds', 'ldots', 'dots', 'textellipsis']);
// Commands that act past their own place (a display, a definition, a page
// break, a group left open): the block that holds one stays raw LaTeX.
const REFUSED =
  /^(begin|end|item|bibitem|input|include|subfile|includegraphics|caption|par|if[a-zA-Z]*|else|fi|let|[egx]?def|(re)?new[a-z]+|provide[a-z]+|Declare[A-Za-z]+|makeat(letter|other)|(set|addto|step|refstep)counter|(set|addto)length|(begin|end|b|e)group|clear(double)?page|(new|no)?page(break|style)?|newpage|thispagestyle|(one|two)column(grid)?|maketitle|appendix|appendices|tableofcontents|bibliography(style)?|documentclass|usepackage|part|chapter|(sub)*section|(sub)?paragraph|title|author|date|affiliation|email|address|verb|[vh]box|halign|noalign|expandafter|csname|catcode|global|long)$/;

const isSpace = (c: string) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

function skipSpaces(s: string, i: number, to: number): number {
  while (i < to && isSpace(s[i])) i++;
  return i;
}

// The "}" closing the "{" at `open`, or null. Refuses comments, or with
// `past` goes on after them.
function closeBrace(s: string, open: number, to: number, past = false): number | null {
  let depth = 0;
  for (let i = open; i < to; i++) {
    const c = s[i];
    if (c === '\\') i++;
    else if (c === '%') {
      if (!past) return null;
      const nl = s.indexOf('\n', i);
      if (nl < 0) return null;
      i = nl;
    }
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

// Where the piece of LaTeX at the backslash `i` ends: the command, its star
// and its arguments, past spaces as TeX finds them (\footnote {x}), and the
// space a command named by letters (and "\ ", a space) takes with it. What
// may be an argument is one: taken as text it would lose its braces. null
// when it can't stand as a piece.
function pieceEnd(s: string, i: number, to: number): number | null {
  const name = /^\\([A-Za-z@]+\*?|[^A-Za-z@])/.exec(s.slice(i, Math.min(to, i + 80)));
  if (!name || REFUSED.test(name[1].replace(/\*$/, '')) || '[]()'.includes(name[1])) return null;
  let j = i + name[0].length;
  if (isSpace(name[1])) return skipSpaces(s, j, to);
  const newline = name[1] === '\\';
  if (newline && s[skipSpaces(s, j, to)] === '*') j = skipSpaces(s, j, to) + 1;
  const spaced = /[A-Za-z@*\\'`"^~=.]$/.test(name[1]);
  // Does another argument follow the one that ends before `k`?
  const more = (k: number) => /^\s*[[{]/.test(s.slice(k, to));
  let bare = true; // no arguments
  for (;;) {
    const k = spaced ? skipSpaces(s, j, to) : j;
    let close: number | null;
    if (k < to && s[k] === '{' && !newline) {
      // {}[ keeps a bracket typed after the piece from being its argument.
      const typed = s[k + 1] === '}' && s[k + 2] === '[' && k + 2 < to;
      const end = typed ? closeBracket(s, k + 2, to) : null;
      if (typed && (end === null ? !s.slice(k, to).includes('%') : !more(end + 1))) break;
      close = closeBrace(s, k, to);
    } else if (k < to && s[k] === '[') {
      close = closeBracket(s, k, to);
      if (k > j && (close === null ? !s.slice(k, to).includes('%') : !bare && !more(close + 1))) break;
    } else break;
    if (close === null) return null;
    j = close + 1;
    bare = false;
  }
  return bare && (newline || /[A-Za-z@*]$/.test(name[1])) ? skipSpaces(s, j, to) : j;
}

// A piece as it is kept: on one line, a space for a line break.
const pieceLatex = (raw: string) => raw.replace(/\s+/g, ' ');

// Reads s[from, to) into `out`, with `marks` applied. false when it holds
// markup outside what `mode` takes.
function parseSeq(s: string, from: number, to: number, marks: TitleMark[], out: AnyNode[], mode: Mode): boolean {
  const title = mode === 'title';
  const pieces = mode === 'pieces';
  let buf = '';
  // A size command changes the marks for the rest of the group.
  let cur = marks;
  const flush = () => {
    if (buf) out.push({ type: 'text', text: buf, marks: cur });
    buf = '';
  };
  let i = from;
  // The command or group at `i` kept as a piece; where to go on from.
  const piece = (end: number | null): boolean => {
    if (!pieces || end === null || hasComment(s.slice(i, end))) return false;
    flush();
    out.push({ type: 'tex', latex: pieceLatex(s.slice(i, end)), marks: cur });
    i = end;
    return true;
  };
  while (i < to) {
    const c = s[i];
    if (pieces && c === '%') {
      // A comment, to its line's end; TeX skips the next line's indent.
      const nl = s.indexOf('\n', i);
      const end = nl < 0 || nl >= to ? to : nl;
      flush();
      out.push({ type: 'tex', latex: `${s.slice(i, end).trimEnd()}\n`, marks: cur });
      i = skipSpaces(s, end, to);
      continue;
    }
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
      if (!title && (n === ',' || n === '-')) {
        buf += n === ',' ? '\u2009' : '\u00ad';
        i += 2;
        continue;
      }
      const accent = pieces ? accentAt(s, i, to) : null;
      if (accent) {
        buf += accent.char;
        i = accent.next;
        continue;
      }
      const m = /^[A-Za-z]+/.exec(s.slice(i + 1, Math.min(to, i + 40)));
      if (!m) {
        if (piece(pieceEnd(s, i, to))) continue;
        return false; // \\, \; and other control symbols
      }
      const name = m[0];
      let j = i + 1 + name.length;
      if (name in CHAR_COMMANDS && s.startsWith('{}', j)) {
        buf += CHAR_COMMANDS[name];
        i = j + 2;
        continue;
      }
      // Given an argument (\S{atom}), it is the file's own command.
      if (pieces && CHARS.has(name) && !own.has(name) && !/^\{[^}]/.test(s.slice(j, j + 2))) {
        buf += WORDS[name];
        i = s.startsWith('{}', j) ? j + 2 : skipSpaces(s, j, to);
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
      const close = s[j] === '{' ? closeBrace(s, j, to, pieces) : null;
      if (close === null) {
        // Another optional argument, or a command without one.
        if (piece(pieceEnd(s, i, to))) continue;
        return false;
      }
      const mark: TitleMark | undefined =
        MARK_COMMANDS[name] ?? (title && name === 'texttt' ? 'typewriter' : undefined);
      if (mark) {
        // A style inside the same style (\emph{a \emph{b}}) can print
        // differently from the style alone, so it stays raw LaTeX.
        if (cur.includes(mark)) {
          if (piece(close + 1)) continue;
          return false;
        }
        flush();
        if (!parseSeq(s, j + 1, close, [...cur, mark], out, mode)) return false;
      } else if (title && name === 'thanks') {
        flush();
        out.push({ type: 'thanks' });
      } else if (title && name === 'vspace') {
        // Space the PDF leaves; not drawn.
      } else if (isRef(command)) {
        const key = s.slice(j + 1, close);
        if (/[\\{}%]/.test(key)) {
          if (piece(close + 1)) continue;
          return false;
        }
        flush();
        out.push({ type: 'ref', command: command as RefCommand, key, ...(notes.length ? { notes } : {}), marks: cur });
      } else {
        // \footnote{…} is text of its own, in its own type; one inside
        // another stays a piece, and so does \footnote[3]{…}.
        const note: AnyNode[] = [];
        if (pieces && name === 'footnote' && !own.has(name) && !notes.length && parseSeq(s, j + 1, close, [], note, mode) && !note.some((n) => n.type === 'footnote')) {
          flush();
          out.push({ type: 'footnote', content: normalize(note) as Inline[], marks: cur });
          i = close + 1;
          continue;
        }
        if (piece(pieceEnd(s, i, to))) continue;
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
      const close = mode === 'strict' ? null : closeBrace(s, i, to, pieces);
      if (close === null) return false;
      const inside: AnyNode[] = [];
      if (!parseSeq(s, i + 1, close, cur, inside, mode)) return false;
      // In text, a group whose command may reach to its end ({\bf (a)}) is a
      // piece as a whole, and so is one after a piece, whose argument it may
      // be (\textcolor{red}% on the line before); any other only held its
      // text together.
      if (pieces && (inside.some((n) => n.type === 'tex') || (!buf.trim() && out.at(-1)?.type === 'tex'))) {
        if (!piece(close + 1)) return false;
        continue;
      }
      flush();
      out.push(...inside);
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

// An accented letter at `i` (\'e, \"{o}, \v{c}) as the letter, or null: one
// pdfLaTeX takes typed (Latin-1 and Latin Extended-A), else it stays a piece.
function accentAt(s: string, i: number, to: number): { char: string; next: number } | null {
  const m = /^\\(?:(['`^"~=.])\s*|([uvHckr])(?:\s+|(?=\{)))(?:\{\s*(\\[ij]|[A-Za-z])\s*\}|(\\[ij])(?![A-Za-z])\s*|([A-Za-z]))/.exec(s.slice(i, Math.min(to, i + 20)));
  if (!m) return null;
  const accent = m[1] ?? m[2];
  const char = accent in ACCENTS && !own.has(accent) ? accented(accent, m[3] ?? m[4] ?? m[5]) : null;
  return char && char.length === 1 && char <= '\u017f' ? { char, next: i + m[0].length } : null;
}

const sameMarks = (a: TitleMark[], b: TitleMark[]) => a.length === b.length && a.every((m, i) => m === b[i]);

// Trims the ends, merges neighbouring text with the same marks and drops
// empty text.
export function normalize<T extends AnyNode>(nodes: T[]): T[] {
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

// Reads inline LaTeX (a paragraph, a heading, a list item), commands outside
// the inline set kept as pieces; with 'strict', refused (a table's cell, kept
// whole as its LaTeX). null when it can't be cut into those, or has a blank line.
export function parseInline(src: string, mode: 'pieces' | 'strict' = 'pieces'): Inline[] | null {
  if (/\n[ \t\r]*\n/.test(src)) return null;
  const out: AnyNode[] = [];
  if (!parseSeq(src, 0, src.length, [], out, mode)) return null;
  return normalize(out as Inline[]);
}

// The spaces at the ends of a caption's or a heading's text (model.ts,
// Edges); a \label there prints nothing, and a % takes its line's end.
export function edgesOf(src: string): Edges | undefined {
  const t = src.replace(/\\label\{[^{}\\%]*(?:\{[^{}\\%]*\}[^{}\\%]*)*\}/g, '').replace(/(?<!\\)%[^\n]*\n?\s*$/, '');
  if (!/\S/.test(t)) return undefined;
  const before = /^\s/.test(t);
  const after = /\s$/.test(t);
  return before || after ? { ...(before && { before: true as const }), ...(after && { after: true as const }) } : undefined;
}
export const withEdges = (text: string, e?: Edges | null): string => `${e?.before ? ' ' : ''}${text}${e?.after ? ' ' : ''}`;

// Does it hold text, math or a reference, and not only pieces of LaTeX (a
// line of \vspace or \label)?
export const hasText = (nodes: Inline[]): boolean => nodes.some((n) => (n.type === 'text' ? /[\p{L}\p{N}]/u.test(n.text) : n.type !== 'tex')) || !nodes.some((n) => n.type === 'tex');

// Reads \title{}, \author{} or \date{} for drawing: the inline markup plus
// \texttt{}, sizes, braces, \\ and \thanks{}, with \vspace{} left out. null when the field
// holds anything else (the title block then shows its LaTeX).
export function parseTitleField(src: string): TitleNode[] | null {
  if (/\n[ \t\r]*\n/.test(src)) return null;
  const out: AnyNode[] = [];
  if (!parseSeq(src, 0, src.length, [], out, 'title')) return null;
  return normalize(out as TitleNode[]);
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
  '\u2009': '\\,',
  '\u00ad': '\\-',
  '–': '--',
  '—': '---',
  '“': '``',
  '”': "''",
  '‘': '`',
  '’': "'",
};

// Letters and signs typed as themselves, as their commands (ö as \"{o}), for
// a file whose encoding may not take them; keys, file names and comments stay.
const TYPED = /(?<!\\)%[^\n]*|\\(?:(?:eq|page|auto|[cC])?ref|label|[A-Za-z]*cite[a-z]*\*?|includegraphics|input)\s*(?:\[[^\]]*\]\s*)*\{[^}]*\}|[\u00a3\u00a7\u00a9\u00b6\u00c0-\u017f\u2020\u2021\u2026]/g;
export const asCommands = (latex: string): string =>
  latex.replace(TYPED, (c) => {
    if (c.length > 1) return c;
    const word = [...CHARS].find((name) => WORDS[name] === c);
    if (word) return `\\${word}{}`;
    const [base, mark] = c.normalize('NFD');
    const accent = Object.keys(ACCENTS).find((a) => ACCENTS[a] === mark);
    return accent ? `\\${accent}{${base === 'i' || base === 'j' ? `\\${base}` : base}}` : c;
  });

// Characters that TeX joins into one when they meet: "--" is a dash, "``" and
// "''" are quotes. Written next to each other they need a {} between them.
const LIGATURE = new Set(['-', '`', "'"]);

function append(out: string, piece: string): string {
  // The one in an accent (\`) is no quote: a {} would be the accent's argument.
  if (piece && LIGATURE.has(piece[0]) && out.endsWith(piece[0]) && !/(?<!\\)(?:\\\\)*\\$/.test(out.slice(0, -1))) return out + '{}' + piece;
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
    case 'tex':
      return out + n.latex;
    case 'footnote':
      return `${out}\\footnote{${writeInline(n.content)}}`;
  }
}

// What keeps a piece apart from what is written after it: a command named by
// letters would run on into a letter and take a space with it, and a bracket,
// brace or star would become its argument.
function apart(piece: string, next: string): string {
  const word = /\\[A-Za-z@]+$/.test(piece);
  if (word && /^[A-Za-z@]/.test(next)) return ' ';
  if ((word || /\s$/.test(piece)) && /^\s/.test(next)) return '{}';
  if (/^(?:\\\s$|[{%])/.test(piece)) return '';
  const newline = piece.trim() === '\\\\';
  return (newline ? /^\s*[[*]/ : word ? /^[[{*]/ : /^[[{]/).test(next) ? '{}' : '';
}

// Writes inline nodes as one line of LaTeX (a comment ends its line, with
// `nl`). Marks are kept in the order they nest, outermost first, so
// \textbf{a \emph{b} c} reads back and writes again the same way.
export function writeInline(nodes: Inline[], nl = '\n'): string {
  let out = '';
  const open: Mark[] = [];
  let last: Inline | null = null;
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
    if (last?.type === 'tex' && out.endsWith(last.latex)) out += apart(last.latex, nodeLatex('', n));
    out = nodeLatex(out, n);
    last = n;
  }
  out += '}'.repeat(open.length);
  return nl === '\n' ? out : out.replaceAll('\n', nl);
}

// The text of inline nodes, as plain characters (for outlines and titles).
export function plainText(nodes: Inline[]): string {
  return nodes.map((n) => (n.type === 'text' ? n.text : n.type === 'math' ? n.latex : n.type === 'tex' ? printedText(n.latex) : n.type === 'footnote' ? '' : n.key)).join('');
}

