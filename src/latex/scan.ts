// Low-level scanning of LaTeX source: comments, escapes, braces, environments.
// Everything works on offsets into one string, so the reader can cut the file
// into pieces without changing a byte.

// Environments whose contents TeX reads as plain characters: a % inside them
// is not a comment and \end{...} of another name means nothing.
export const VERBATIM_ENVS = new Set([
  'verbatim',
  'verbatim*',
  'Verbatim',
  'Verbatim*',
  'BVerbatim',
  'LVerbatim',
  'lstlisting',
  'minted',
  'comment',
  'filecontents',
  'filecontents*',
]);

const isLetter = (c: string | undefined) => c !== undefined && /[A-Za-z@]/.test(c);

// Offset of the line break that ends the line holding `i` (or the end of `s`).
// For "\r\n" this is the offset of the "\r".
export function lineContentEnd(s: string, i: number): number {
  let k = s.indexOf('\n', i);
  if (k < 0) return s.length;
  if (k > i && s[k - 1] === '\r') k--;
  return k;
}

// Does `s` hold the control word \name at `i` (and not a longer one such as
// \itemsep for \item)?
export function isControlWord(s: string, i: number, name: string): boolean {
  return s.startsWith('\\' + name, i) && !isLetter(s[i + 1 + name.length]);
}

// The name inside \begin{name} when `i` points just after "\begin{".
export function readEnvName(s: string, i: number): string | null {
  const close = s.indexOf('}', i);
  if (close < 0) return null;
  const name = s.slice(i, close);
  return /^[A-Za-z@*]+$/.test(name) ? name : null;
}

// Skips \verb|...| or \verb*|...| starting at `i`; returns the offset after it,
// or null when `i` is not a \verb.
function skipVerb(s: string, i: number): number | null {
  if (!s.startsWith('\\verb', i)) return null;
  let j = i + 5;
  if (s[j] === '*') j++;
  const delim = s[j];
  if (delim === undefined || isLetter(delim) || /\s/.test(delim)) return null;
  const close = s.indexOf(delim, j + 1);
  const eol = lineContentEnd(s, j + 1);
  return close < 0 || close > eol ? eol : close + 1;
}

export interface Span {
  start: number;
  end: number;
}

// Calls `visit` at every backslash that TeX would read as the start of a
// command: not inside a comment, \verb or a verbatim environment. `visit`
// returns the offset to continue from, or undefined to step over the command
// by two characters. Returns the offset where `visit` asked to stop (by
// returning -1), or null when it reached `to`.
function walk(s: string, from: number, to: number, visit: (i: number) => number | undefined): number | null {
  let i = from;
  while (i < to) {
    const c = s[i];
    if (c === '%') {
      i = lineContentEnd(s, i);
      continue;
    }
    if (c !== '\\') {
      i++;
      continue;
    }
    const verb = skipVerb(s, i);
    if (verb !== null) {
      i = verb;
      continue;
    }
    if (s.startsWith('\\begin{', i)) {
      const name = readEnvName(s, i + 7);
      if (name && VERBATIM_ENVS.has(name)) {
        const res = visit(i);
        if (res === -1) return i;
        const endTok = `\\end{${name}}`;
        const k = s.indexOf(endTok, i + 8 + name.length);
        if (k < 0 || k >= to) return null;
        i = k + endTok.length;
        continue;
      }
    }
    const res = visit(i);
    if (res === -1) return i;
    i = res ?? i + 2;
  }
  return null;
}

// The first `token` (such as "\begin{document}") that TeX would read as
// a command, at or after `from`.
export function findToken(s: string, token: string, from = 0, to = s.length): number | null {
  return walk(s, from, to, (i) => (s.startsWith(token, i) ? -1 : undefined));
}

// The \end{name} matching a \begin{name} whose "\begin{name}" ends just
// before `from`, counting nested environments of the same name.
export function findEnvEnd(s: string, from: number, name: string, to = s.length): Span | null {
  const endTok = `\\end{${name}}`;
  if (VERBATIM_ENVS.has(name)) {
    const k = s.indexOf(endTok, from);
    return k < 0 || k + endTok.length > to ? null : { start: k, end: k + endTok.length };
  }
  const beginTok = `\\begin{${name}}`;
  let depth = 1;
  const at = walk(s, from, to, (i) => {
    if (s.startsWith(endTok, i)) {
      depth--;
      return depth === 0 ? -1 : i + endTok.length;
    }
    if (s.startsWith(beginTok, i)) {
      depth++;
      return i + beginTok.length;
    }
    return undefined;
  });
  return at === null ? null : { start: at, end: at + endTok.length };
}

// The "}" closing the "{" at `open`, counting nested braces and skipping
// escapes (\{ \}) and comments. null if it never closes before `to`.
export function matchBrace(s: string, open: number, to = s.length): number | null {
  let depth = 0;
  let i = open;
  while (i < to) {
    const c = s[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '%') {
      i = lineContentEnd(s, i);
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return null;
}

// Does `s` (a stretch of LaTeX) hold a comment?
export function hasComment(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '%') return true;
  }
  return false;
}

// `s` as TeX reads it, without its comments, each with the line break after
// it and the next line's indent; and the comments, each with where it stood
// in that text. A bare % isn't one: it only keeps a line break out.
export function uncomment(s: string): { text: string; comments: { at: number; text: string }[] } {
  let text = '';
  const comments: { at: number; text: string }[] = [];
  for (let i = 0; i < s.length; ) {
    if (s[i] === '\\') {
      text += s.slice(i, i + 2);
      i += 2;
    } else if (s[i] === '%') {
      const m = /^(.*)(?:\r?\n[ \t]*)?/.exec(s.slice(i))!;
      if (m[1].trim() !== '%') comments.push({ at: text.length, text: m[1].trim() });
      i += m[0].length;
    } else text += s[i++];
  }
  return { text, comments };
}

// Are the braces in `s` balanced (ignoring \{ and \})?
export function bracesBalanced(s: string): boolean {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

export const isBlank = (s: string) => /^[ \t\r\n\f]*$/.test(s);

// The argument of the first \name{…} in `s`, or undefined when there is none.
// null when it is there but not in that form (\caption[short]{long}).
export function commandArgument(s: string, name: string): string | null | undefined {
  const token = '\\' + name;
  for (let at = findToken(s, token); at !== null; at = findToken(s, token, at + 1)) {
    const open = at + token.length;
    if (/[A-Za-z@]/.test(s[open] ?? '')) continue; // a longer command, such as \captionsetup
    if (s[open] !== '{') return null;
    const close = matchBrace(s, open);
    return close === null ? null : s.slice(open + 1, close);
  }
  return undefined;
}
