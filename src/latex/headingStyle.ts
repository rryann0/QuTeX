import { matchBrace } from './scan.ts';

// Which heading levels a document's preamble changes the look of (headings
// shown as printed, 2026-12-17): titlesec's \titleformat, sectsty's
// \sectionfont and the like, \section defined anew. titlesec loaded with
// options, or sectsty's \allsectionsfont, changes them all. Spacing alone
// (\titlespacing) doesn't count, nor anything in a comment.

const LEVEL: Record<string, 1 | 2 | 3> = { section: 1, subsection: 2, subsubsection: 3 };
const ONE = /\\titleformat\s*\*?\s*\{?\s*\\(section|subsection|subsubsection)\b|\\(section|subsection|subsubsection)font\b|\\(?:renewcommand|def|let)\s*\*?\s*\{?\s*\\(section|subsection|subsubsection)\b/g;

export function restyledHeadings(preamble: string): Set<1 | 2 | 3> {
  const text = preamble
    .split('\n')
    .map((l) => l.replace(/(^|[^\\])%.*$/, '$1'))
    .join('\n');
  if (/\\usepackage\s*\[[^\]]*\]\s*\{[^}]*\btitlesec\b/.test(text) || /\\allsectionsfont\b/.test(text)) return new Set([1, 2, 3]);
  return new Set([...text.matchAll(ONE)].map((m) => LEVEL[m[1] ?? m[2] ?? m[3]]));
}

// The levels whose number the document doesn't print: titlesec's long form,
// \titleformat{\section}[shape]{format}{label}{sep}{before}[after], with an
// empty label. The counter still steps, so \ref keeps its number.
export function unnumberedHeadings(preamble: string): Set<1 | 2 | 3> {
  const text = preamble.replace(/(?<!\\)%[^\n]*/g, '');
  const out = new Set<1 | 2 | 3>();
  const skip = (i: number) => {
    while (/\s/.test(text[i] ?? '')) i++;
    return i;
  };
  for (const m of text.matchAll(/\\titleformat\s*(?:\{\s*)?\\(section|subsection|subsubsection)\b\s*\}?/g)) {
    let i = skip(m.index + m[0].length);
    if (text[i] === '[') i = skip(text.indexOf(']', i) + 1); // the shape
    if (text[i] !== '{') continue;
    const format = matchBrace(text, i);
    if (format === null) continue;
    const open = skip(format + 1);
    if (text[open] !== '{') continue;
    const close = matchBrace(text, open);
    if (close !== null && !text.slice(open + 1, close).trim()) out.add(LEVEL[m[1]]);
  }
  return out;
}
