// A reference's LaTeX as the PDF prints it, near enough to read (the
// References block and panel draw it with src/view/BibText.tsx; docs/SPEC.md,
// "Citations"): BibTeX's \newblock, {\em …}, \emph{…} and \textit{…} in
// italics, \textbf{…} in bold, \url and \href as their text, accents as
// letters, -- and ~ as a dash and a space, comments and braces dropped. The
// commands of REVTeX's and elsarticle's styles print as their .bbl and
// class define them: \bibinfo{field}{text} as its text, \enquote{…} in
// quotes, \BibitemShut{NoStop} a full stop, \urlprefix "URL ".

import { plainBib } from './bib.ts';

// Text, or a run of it in italics, bold or a link's type.
export type BibPiece = string | { style: 'italic' | 'bold' | 'url'; children: BibPiece[] };

// Commands whose last argument is what prints: \href{url}{text},
// \bibinfo{field}{text}, \bibfield{field}{text}, \href@noop{}{text} and
// \Eprint{url}{text} (the REVTeX styles).
const TWO_ARGS = /^\\(?:href@noop|href|bibinfo|bibfield|Eprint)\s*\{/;
// Commands that print nothing.
const SILENT = /^\\(?:newblock|BibitemOpen|penalty0|relax|allowbreak|natexlab\{[^{}]*\}|BibitemShut\s*\{Stop\}|EOS|selectlanguage\s*\{[^{}]*\}|bibAnnoteFile\s*\{[^{}]*\}|bibAnnote\s*\{[^{}]*\}\s*\{[^{}]*\})(?![A-Za-z])\s*/;
// Commands that print words: an entry's closing full stop, the prefixes
// before a URL, DOI or arXiv number, and a line break.
const WORDS: Record<string, string> = { NoStop: '.', urlprefix: 'URL ', URLprefix: 'URL: ', DOIprefix: 'doi:', ArXivprefix: 'arXiv:', Pubmedprefix: 'pmid:', newline: ' ' };
const WORD = /^\\(?:BibitemShut\s*\{(NoStop)\}|(urlprefix|URLprefix|DOIprefix|ArXivprefix|Pubmedprefix|newline)(?![A-Za-z]))\s*/;
const ITALIC = /^(?:\{\\(?:em|it|itshape|sl)(?![A-Za-z])\s*|\\(?:emph|textit|textsl)\s*\{)/;
const BOLD = /^(?:\{\\(?:bf|bfseries)(?![A-Za-z])\s*|\\textbf\s*\{)/;
// A group in another type ({\tt …}), drawn in the list's own.
const TYPE = /^\{\\(?:tt|rm|sf|sc|ttfamily|rmfamily|sffamily|scshape|upshape|normalfont)(?![A-Za-z])\s*/;
// \enquote{…} in quotes, \translation{…} in brackets.
const QUOTED = /^\\(enquote|translation)\s*\{/;
const URL = /^\\(?:url|path|doi)\s*\{/;

// The brace that closes the one at `open`.
function closing(s: string, open: number): number {
  let depth = 0;
  for (let j = open; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return j;
  }
  return s.length;
}

// Plain text, keeping a space at either edge (plainBib trims).
function plain(s: string): string {
  if (!s) return '';
  const lead = /^(?:[\s~]|\\\s)/.test(s) ? ' ' : '';
  const trail = /[\s~]$/.test(s) && s.trim() !== '' ? ' ' : '';
  const body = plainBib(s);
  return body ? lead + body + trail : lead || trail;
}

// The entry, without the spaces at its ends (REVTeX's start with
// \BibitemOpen on a line of its own).
export function bibPieces(latex: string): BibPiece[] {
  // Comments go first: to the line's end, with the line break. REVTeX's
  // \BibitemShut takes the space before it away (\unskip), so its full
  // stop follows the text.
  const out = pieces(latex.replace(/(?<!\\)%[^\n]*(?:\n[ \t]*)?/g, '').replace(/(?:\s|\\\s)+(?=(?:\}|\s|\\\s)*\\BibitemShut(?![A-Za-z]))/g, ''));
  if (typeof out[0] === 'string') out[0] = out[0].trimStart();
  const last = out.length - 1;
  if (typeof out[last] === 'string') out[last] = out[last].trimEnd();
  return out.filter((p) => p !== '');
}

function pieces(s: string): BibPiece[] {
  const out: BibPiece[] = [];
  let text = '';
  const flush = () => {
    if (text) out.push(plain(text));
    text = '';
  };
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m: RegExpExecArray | null;
    if ((m = SILENT.exec(rest))) {
      text += m[0].endsWith(' ') || /\s$/.test(m[0]) ? ' ' : '';
      i += m[0].length;
    } else if ((m = WORD.exec(rest))) {
      text += WORDS[m[1] ?? m[2]] + (/\s$/.test(m[0]) ? ' ' : '');
      i += m[0].length;
    } else if ((m = TYPE.exec(rest))) {
      const close = closing(s, i);
      flush();
      out.push(...pieces(s.slice(i + m[0].length, close)));
      i = close + 1;
    } else if ((m = QUOTED.exec(rest))) {
      const close = closing(s, i + m[0].length - 1);
      const [before, after] = m[1] === 'enquote' ? ['“', '”'] : ['[', ']'];
      flush();
      out.push(before, ...pieces(s.slice(i + m[0].length, close)), after);
      i = close + 1;
    } else if ((m = ITALIC.exec(rest)) || (m = BOLD.exec(rest))) {
      const italic = ITALIC.test(rest);
      const open = m[0].startsWith('{') ? i : i + m[0].length - 1;
      const close = closing(s, open);
      flush();
      out.push({ style: italic ? 'italic' : 'bold', children: pieces(s.slice(i + m[0].length, close)) });
      i = close + 1;
    } else if ((m = URL.exec(rest))) {
      const close = closing(s, i + m[0].length - 1);
      flush();
      out.push({ style: 'url', children: [s.slice(i + m[0].length, close)] });
      i = close + 1;
    } else if ((m = TWO_ARGS.exec(rest))) {
      const first = closing(s, i + m[0].length - 1);
      const open = s.slice(first + 1).search(/\S/) + first + 1;
      if (s[open] !== '{') {
        text += s[i];
        i++;
        continue;
      }
      const close = closing(s, open);
      flush();
      out.push(...pieces(s.slice(open + 1, close)));
      i = close + 1;
    } else {
      text += s[i];
      i++;
    }
  }
  flush();
  return out;
}

// The text alone, with spaces as one: what the PDF's text holds.
export function bibPlain(latex: string): string {
  const text = (pieces: BibPiece[]): string => pieces.map((p) => (typeof p === 'string' ? p : text(p.children))).join('');
  return text(bibPieces(latex)).replace(/\s+/g, ' ').trim();
}
