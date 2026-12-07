// A reference's LaTeX as the PDF prints it, near enough to read: BibTeX's
// \newblock, {\em …}, \emph{…} and \textit{…} in italics, \textbf{…} in
// bold, \url and \href as their text, accents as letters, -- and ~ as a
// dash and a space, comments and braces dropped (docs/SPEC.md, "Citations").

import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { plainBib } from '../latex/bib.ts';

// Commands whose last argument is what prints: \href{url}{text},
// \bibinfo{field}{text} and \bibfield{field}{text} (the REVTeX styles).
const TWO_ARGS = /^\\(?:href|bibinfo|bibfield)\s*\{/;
// Commands that print nothing.
const SILENT = /^\\(?:newblock|BibitemOpen|penalty0|relax|allowbreak|natexlab\{[^{}]*\}|BibitemShut\s*\{[^{}]*\}|EOS|bibAnnoteFile\s*\{[^{}]*\}|bibAnnote\s*\{[^{}]*\}\s*\{[^{}]*\})(?![A-Za-z])\s*/;
const ITALIC = /^(?:\{\\(?:em|it|itshape|sl)(?![A-Za-z])\s*|\\(?:emph|textit|textsl)\s*\{)/;
const BOLD = /^(?:\{\\(?:bf|bfseries)(?![A-Za-z])\s*|\\textbf\s*\{)/;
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
  const lead = /^[\s~]/.test(s) ? ' ' : '';
  const trail = /[\s~]$/.test(s) && s.trim() !== '' ? ' ' : '';
  const body = plainBib(s);
  return body ? lead + body + trail : lead || trail;
}

export function bibNodes(latex: string): ReactNode[] {
  // Comments go first: to the line's end, with the line break.
  const s = latex.replace(/(?<!\\)%[^\n]*(?:\n[ \t]*)?/g, '');
  const out: ReactNode[] = [];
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
    } else if ((m = ITALIC.exec(rest)) || (m = BOLD.exec(rest))) {
      const italic = ITALIC.test(rest);
      const open = m[0].startsWith('{') ? i : i + m[0].length - 1;
      const close = closing(s, open);
      flush();
      const inner = bibNodes(s.slice(i + m[0].length, close));
      out.push(italic ? <em key={out.length}>{inner}</em> : <strong key={out.length}>{inner}</strong>);
      i = close + 1;
    } else if ((m = URL.exec(rest))) {
      const close = closing(s, i + m[0].length - 1);
      flush();
      out.push(<span key={out.length} className="bib-url">{s.slice(i + m[0].length, close)}</span>);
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
      out.push(<Fragment key={out.length}>{bibNodes(s.slice(open + 1, close))}</Fragment>);
      i = close + 1;
    } else {
      text += s[i];
      i++;
    }
  }
  flush();
  return out;
}

export function BibText({ latex }: { latex: string }) {
  return <>{bibNodes(latex)}</>;
}
