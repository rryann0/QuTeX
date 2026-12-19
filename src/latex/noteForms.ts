// A footnote in a heading or a caption (docs/SPEC.md, "Footnotes"). In the
// app it is a plain \footnote{…} in the title or the caption; in the file it
// is written so that LaTeX prints it (tried in article, KOMA, memoir, amsart,
// IEEEtran and REVTeX, with pdfLaTeX and Tectonic, 2026-12-19):
//
// - a heading: \section[Title]{Title\protect\footnote{…}}, so the note stays
//   out of the contents. REVTeX sets a heading's letters in capitals, the
//   note's too without \NoCaseChange, and has no short form;
// - a caption: LaTeX loses a note's text in a float, and sets a long caption
//   twice, so the numbers are taken before it and the texts follow the float:
//
//     \addtocounter{footnote}{1}
//     \caption[Text]{Text\footnotemark[\value{footnote}]}
//   \end{figure}
//   \footnotetext[\value{footnote}]{…}
//
// - in REVTeX, whose floats letter notes of their own:
//   \caption{Text\protect\footnotemark[1]} and \footnotetext[1]{…} before \end.

import { findToken, isBlank, lineContentEnd, matchBrace } from './scan.ts';

const NOTE = '\\footnote{';

// `s` with each \footnote{…} in it put through `f`.
function eachNote(s: string, f: (text: string, i: number) => string): string {
  let out = '';
  let from = 0;
  for (let i = 0; ; i++) {
    const at = findToken(s, NOTE, from);
    const close = at === null ? null : matchBrace(s, at + NOTE.length - 1);
    if (at === null || close === null) return out + s.slice(from);
    out += s.slice(from, at) + f(s.slice(at + NOTE.length, close), i);
    from = close + 1;
  }
}
const withoutNotes = (s: string) => eachNote(s, () => '');
// A ] in an optional argument would end it.
const option = (s: string) => (s.includes(']') ? `[{${s}}]` : `[${s}]`);
// The number of note `i` of `n`, once the counter stands at the last one's.
const numberOf = (i: number, n: number) => (i === n - 1 ? '\\value{footnote}' : `\\numexpr\\value{footnote}-${n - 1 - i}\\relax`);

const HEADING = /^\s*\\(?:section|subsection|subsubsection)(\*?)/;

// A heading or a figure or table written fresh, its notes put where LaTeX
// prints them.
export function placeNotes(latex: string, revtex: boolean, nl = '\n'): string {
  const heading = HEADING.exec(latex);
  const at = heading ? heading[0].length : findToken(latex, '\\caption{');
  const open = at === null ? -1 : latex.indexOf('{', at);
  const close = open < 0 ? null : matchBrace(latex, open);
  if (at === null || close === null) return latex;
  const inner = latex.slice(open + 1, close);
  const notes: string[] = [];
  const plain = eachNote(inner, (text) => (notes.push(text), ''));
  if (!notes.length) return latex;
  const rest = latex.slice(close + 1);
  if (heading) {
    const title = eachNote(inner, (t) => (revtex ? `\\protect\\NoCaseChange{\\protect${NOTE}${t}}}` : `\\protect${NOTE}${t}}`));
    return `${latex.slice(0, at)}${revtex || heading[1] ? '' : option(plain)}{${title}}${rest}`;
  }
  if (revtex) {
    const end = rest.lastIndexOf('\\end{');
    const texts = notes.map((t, i) => `  \\footnotetext[${i + 1}]{${t}}${nl}`).join('');
    return `${latex.slice(0, open)}{${eachNote(inner, (_, i) => `\\protect\\footnotemark[${i + 1}]`)}}${rest.slice(0, end)}${texts}${rest.slice(end)}`;
  }
  const marked = eachNote(inner, (_, i) => `\\footnotemark[${numberOf(i, notes.length)}]`);
  const texts = notes.map((t, i) => `${nl}\\footnotetext[${numberOf(i, notes.length)}]{${t}}`).join('');
  return `${latex.slice(0, at)}\\addtocounter{footnote}{${notes.length}}${nl}  \\caption${option(plain)}{${marked}}${rest}${texts}`;
}

// The offset after the optional argument at `open`, and its text.
function optionAt(s: string, open: number): { text: string; end: number } | null {
  for (let i = open + 1; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '{') i = matchBrace(s, i) ?? s.length;
    else if (s[i] === ']') {
      const text = s.slice(open + 1, i);
      return { text: /^\{.*\]/s.test(text) && matchBrace(text, 0) === text.length - 1 ? text.slice(1, -1) : text, end: i + 1 };
    }
  }
  return null;
}

// The \footnotetext[number]{…} at `at`, past the spaces before it.
function textAt(s: string, at: number, number: string): { text: string; end: number } | null {
  const from = at + /^\s*/.exec(s.slice(at))![0].length;
  const head = `\\footnotetext[${number}]{`;
  const close = s.startsWith(head, from) ? matchBrace(s, from + head.length - 1) : null;
  return close === null ? null : { text: s.slice(from + head.length, close), end: close + 1 };
}

// The heading, or the figure or table, at `from` to `to` in a file, when its
// notes are written as above: the plain form, and where it ends with the
// texts after it. Null when they aren't.
export function plainNotes(s: string, from: number, to: number): { latex: string; to: number } | null {
  const latex = s.slice(from, to);
  const heading = HEADING.exec(latex);
  if (heading) {
    const cmd = heading[0];
    const short = latex[cmd.length] === '[' ? optionAt(latex, cmd.length) : null;
    const open = short?.end ?? cmd.length;
    const close = latex[open] === '{' ? matchBrace(latex, open) : null;
    if (close === null) return null;
    const written = latex.slice(open + 1, close);
    const CASED = '\\protect\\NoCaseChange{';
    let title = written;
    for (let at = title.indexOf(CASED); at !== -1; at = title.indexOf(CASED, at + 1)) {
      const end = matchBrace(title, at + CASED.length - 1);
      const inside = end === null ? '' : title.slice(at + CASED.length, end);
      if (inside.startsWith(`\\protect${NOTE}`) && matchBrace(inside, `\\protect${NOTE}`.length - 1) === inside.length - 1) title = title.slice(0, at) + inside + title.slice(end! + 1);
    }
    title = title.replaceAll(`\\protect${NOTE}`, NOTE);
    const plain = withoutNotes(title);
    if (plain === title || (short ? short.text !== plain : title === written)) return null;
    return { latex: `${cmd}{${title}}${latex.slice(close + 1)}`, to };
  }
  const taken = /\\addtocounter\{footnote\}\{(\d+)\}\r?\n[ \t]*\\caption(?=\[)/.exec(latex);
  const at = taken ? taken.index + taken[0].length : findToken(latex, '\\caption{');
  if (at === null) return null;
  const short = taken ? optionAt(latex, at) : null;
  const open = taken ? (short?.end ?? -1) : at + '\\caption'.length;
  const close = latex[open] === '{' ? matchBrace(latex, open) : null;
  if (close === null) return null;
  const marks = [...latex.slice(open + 1, close).matchAll(taken ? /\\footnotemark\[((?:[^\]\\]|\\[a-z]+(?:\{footnote\})?)*)\]/g : /\\protect\\footnotemark\[(\d+)\]/g)];
  const n = marks.length;
  if (!n || (taken && n !== Number(taken[1])) || marks.some((m, i) => m[1] !== (taken ? numberOf(i, n) : String(i + 1)))) return null;
  // The texts: after the float, or in REVTeX at its end.
  const last = latex.lastIndexOf('\\end{');
  const head = textsStart(latex, close + 1, last);
  if (!taken && head === null) return null;
  const texts: string[] = [];
  let end = taken ? to : from + head!;
  for (let i = 0; i < n; i++) {
    const t = textAt(s, end, marks[i][1]);
    if (!t) return null;
    texts.push(t.text);
    end = t.end;
  }
  if (taken ? !isBlank(s.slice(end, lineContentEnd(s, end))) : !isBlank(s.slice(end, from + last))) return null;
  let i = 0;
  const caption = latex.slice(open + 1, close).replace(taken ? /\\footnotemark\[(?:[^\]\\]|\\[a-z]+(?:\{footnote\})?)*\]/g : /\\protect\\footnotemark\[\d+\]/g, () => `${NOTE}${texts[i++]}}`);
  if (taken && short!.text !== withoutNotes(caption)) return null;
  const rest = taken ? latex.slice(close + 1) : latex.slice(close + 1, head!) + latex.slice(last);
  return { latex: `${latex.slice(0, taken ? taken.index : at)}\\caption{${caption}}${rest}`, to: taken ? end : to };
}

// Where REVTeX's \footnotetext lines start before the float's end.
function textsStart(latex: string, from: number, end: number): number | null {
  const at = latex.slice(from, end).search(/^[ \t]*\\footnotetext\[1\]/m);
  return at < 0 ? null : from + at;
}
