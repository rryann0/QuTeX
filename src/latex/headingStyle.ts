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
