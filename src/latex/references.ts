// The References block (docs/SPEC.md, "Citations"), read and written.
//
// Two forms. A .bib beside the document:
//
//   \bibliographystyle{plain}
//   \bibliography{paper}
//
// each line alone, in either order, or the \bibliography line alone (the
// style set elsewhere). Or a thebibliography written in the file, read as
// the text before its first \bibitem (the \begin line and anything after
// it), each \bibitem's key, label and text, and the \end line; also inside
// a group that sets its type size, as his paper's is ({\footnotesize …}). A list read
// and changed keeps every item it didn't change byte for byte, with the
// line breaks around it.

import type { BibItem, ReferencesData } from './model.ts';
import { bibitems, readBbl } from './bib.ts';
import type { Printed } from './bib.ts';
import { citeEntries, citeStyle, revtexOf } from './cites.ts';
import { documentClass, lookOf } from './front.ts';
import type { CiteEntry, CiteStyle, NatbibSetup } from './cites.ts';

export const STYLES = ['plain', 'unsrt'] as const; // the Style menu's (his pick of 2026-12-07)

const STYLE_LINE = /^\\bibliographystyle\s*\{([^{}\s%\\]+)\}[ \t]*$/;
// One .bib or several, \bibliography{refs,more}.
const BIB_LINE = /^\\bibliography\s*\{([^{}%\\]+)\}[ \t]*$/;

// The lines starting a References block of the .bib form, or null. `line`
// and `next` are the first line and the one after it, without their indent.
export function readBibLines(line: string, next: string | null): { data: ReferencesData; lines: 1 | 2 } | null {
  // A \bibliography that names no file isn't one.
  const named = (m: RegExpExecArray | null) => (m && bibNames(m[1]).length ? m : null);
  const style = STYLE_LINE.exec(line);
  const bib = named(BIB_LINE.exec(line));
  const nextStyle = next === null ? null : STYLE_LINE.exec(next);
  const nextBib = next === null ? null : named(BIB_LINE.exec(next));
  if (style && nextBib) return { data: bibData(nextBib[1].trim(), style[1], false), lines: 2 };
  if (bib && nextStyle) return { data: bibData(bib[1].trim(), nextStyle[1], true), lines: 2 };
  if (bib) return { data: bibData(bib[1].trim(), null, false), lines: 1 };
  return null;
}

// The .bib files a block names, in order: "refs, more" is refs and more.
export const bibNames = (name: string): string[] =>
  name
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);

export const bibData = (name: string, style: string | null, styleAfter = false): ReferencesData => ({
  kind: 'references',
  form: 'bib',
  name,
  style,
  styleAfter,
  head: '',
  items: [],
  end: '',
});

// What may come before a thebibliography inside a group around it, as in
// {\footnotesize \begin{thebibliography}…\end{thebibliography}}: type
// sizes and spacing for the list.
const GROUP_START =
  /^\{(?:\s*(?:\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE)(?![A-Za-z])|\\setlength\s*\{[^{}]*\}\s*\{[^{}]*\}|\\linespread\s*\{[^{}]*\}|\\selectfont(?![A-Za-z])))*\s*$/;

// A thebibliography environment's whole text, \begin to \end, as a block;
// or a group holding one and the type size it is set in, { to }.
export function readList(text: string): ReferencesData | null {
  const beginAt = text.indexOf('\\begin{thebibliography}');
  const endAt = text.lastIndexOf('\\end{thebibliography}');
  if (beginAt === -1 || endAt < beginAt) return null;
  const after = text.slice(endAt + '\\end{thebibliography}'.length);
  if (beginAt === 0 ? after !== '' : !GROUP_START.test(text.slice(0, beginAt)) || !/^\s*\}$/.test(after)) return null;
  const found = bibitems(text);
  const items: BibItem[] = found.map((b) => ({
    key: b.key,
    label: b.label,
    text: text.slice(b.textFrom, b.textTo).replace(/^\s+/, ''),
    source: text.slice(b.at, b.textTo),
    gap: text.slice(b.textTo, b.next),
  }));
  return {
    kind: 'references',
    form: 'list',
    name: '',
    style: null,
    styleAfter: false,
    head: text.slice(0, found.length ? found[0].at : endAt),
    items,
    end: text.slice(endAt),
  };
}

// An item as the app writes it.
export function itemLatex(it: Pick<BibItem, 'key' | 'label' | 'text'>, nl = '\n'): string {
  const text = it.text.trim().replace(/\r?\n/g, nl);
  return `\\bibitem${it.label !== null ? `[${it.label}]` : ''}{${it.key}}${text ? ' ' + text : ''}`;
}

export function referencesLatex(b: ReferencesData, nl = '\n'): string {
  if (b.form === 'bib') {
    const bib = `\\bibliography{${b.name}}`;
    if (b.style === null) return bib;
    const style = `\\bibliographystyle{${b.style}}`;
    return b.styleAfter ? bib + nl + style : style + nl + bib;
  }
  return b.head + b.items.map((it) => (it.source ?? itemLatex(it, nl)) + it.gap).join('') + b.end;
}

// ---- Changing a list ----------------------------------------------------------

// A new item goes last, with the gap the last one had before \end, which
// then takes the gap the items mostly have between them (the first such
// when it's a tie).
export function addItem(items: BibItem[], key: string, text: string, nl = '\n'): BibItem[] {
  if (!items.length) return [{ key, label: null, text, gap: nl }];
  const last = items[items.length - 1];
  const gaps = items.slice(0, -1).map((it) => it.gap);
  const count = (g: string) => gaps.filter((x) => x === g).length;
  const between = gaps.reduce<string | null>((best, g) => (best === null || count(g) > count(best) ? g : best), null) ?? last.gap;
  return [...items.slice(0, -1), { ...last, gap: between }, { key, label: null, text, gap: last.gap }];
}

// Taking the last item out, the one before it takes its gap before \end.
export function removeItem(items: BibItem[], index: number): BibItem[] {
  const kept = items.filter((_, i) => i !== index);
  if (index === items.length - 1 && kept.length) kept[kept.length - 1] = { ...kept[kept.length - 1], gap: items[index].gap };
  return kept;
}

export function changeItem(items: BibItem[], index: number, change: Partial<Pick<BibItem, 'key' | 'text'>>): BibItem[] {
  return items.map((it, i) => {
    if (i !== index) return it;
    const next = { ...it, ...change };
    delete next.source;
    return next;
  });
}

// Why a key can't be used: it holds what \cite would split or LaTeX would
// read as a command, or it is already taken.
export function keyProblem(key: string, taken: string[]): string | null {
  if (!key.trim()) return 'A reference needs a key, the name \\cite uses.';
  if (/[\s,{}%\\#~]/.test(key)) return 'A key can’t hold spaces, commas, braces or \\ % # ~.';
  if (taken.includes(key)) return `${key} is already a key here.`;
  return null;
}

// ---- What the document prints ---------------------------------------------------

// The list as the PDF prints it, and what each key's cite prints: from the
// file's own thebibliography, or from BibTeX's .bbl for a .bib (null until
// there is one). With natbib, cites follow its style (src/latex/cites.ts),
// and a list of authors and years has no numbers.
export interface Printing {
  entries: Printed[]; // with \natexlab{a} as it prints: "a", or nothing when natbib prints numbers
  labels: Map<string, string>; // what the list prints before each entry, [1] or [Gro96]; none for authors and years
  cites: Map<string, CiteEntry>;
  style: CiteStyle;
}

// `natbib`: natbib as the preamble loads it, null without it; `bst`: the
// bibliography style, the block's or the preamble's.
export function printing(b: ReferencesData | null, bbl: string | null, natbib: NatbibSetup | null = null, bst: string | null = b?.style ?? null): Printing | null {
  if (!b) return null;
  const entries = b.form === 'list' ? b.items.map((it) => ({ key: it.key, label: it.label, text: it.text })) : bbl === null ? null : readBbl(bbl);
  if (!entries) return null;
  const cites = citeEntries(entries, natbib !== null);
  const style = citeStyle(natbib, bst, cites);
  const labels = new Map(style.authorYear ? [] : [...cites].map(([key, e]) => [key, e.num]));
  // A year's letter (1994a) prints with authors and years, and without
  // natbib, as the .bbl defines \natexlab; natbib's numbers drop it.
  const letters = !style.natbib || style.authorYear;
  const shown = entries.map((e) => ({ ...e, text: e.text.replace(/\\natexlab\s*\{([^{}]*)\}/g, letters ? '$1' : '') }));
  return { entries: shown, labels, cites, style };
}

// The heading the list prints under: \refname in an article, \bibname in a
// report or book.
export const listHeading = (preamble: string | null): string =>
  /\\documentclass\s*(\[[^\]]*\])?\s*\{\s*(report|book|memoir|scrbook|scrreprt)\s*\}/.test(preamble ?? '') ? 'Bibliography' : 'References';

// What the PDF prints over the list: a heading, or for REVTeX's APS journals
// (all but RMP) no heading, only a short rule across the middle, `rule` of
// the column wide (aps4-2.rtx's \bibsection: 72pt of a PRL column, 245.5pt
// of the others' text width), or nothing at all (AIP's reprint). Checked in
// the PDFs on 2026-12-07: APS's prl and pra print none; rmp, AIP's jcp and
// jor print REFERENCES; on 2026-12-08: AIP's jcp with reprint prints the list
// under no heading. The page sets the heading as the class sets its
// unnumbered sections (capitals in REVTeX).
export function listHead(preamble: string | null): { text: string } | { rule: number } | null {
  const rev = revtexOf(preamble);
  if (rev?.society === 'aps' && rev.journal !== 'rmp') return { rule: rev.journal === 'prl' ? 72 / 246 : 245.5 / 510 };
  if (rev?.society === 'aip' && lookOf(preamble).layout === 'reprint') return null;
  return { text: listHeading(preamble) };
}

// How the list prints each number, as REVTeX's \place@bibnumber does (read
// in TeX Live 2026's revtex4-2.cls, aip4-2.rtx, aps4-2.rtx, sor4-2.rtx,
// aapm4-2.rtx and the 4.1 files): raised in AIP's journals but Conference
// Proceedings, which prints "1.", in SOR's and AAPM's, in 4.1's PRB and with
// the superbib option; in brackets elsewhere.
export function listNumber(preamble: string | null): 'brackets' | 'raised' | 'dot' {
  const rev = revtexOf(preamble);
  if (!rev) return 'brackets';
  if (rev.society === 'aip') return rev.journal === 'cp' ? 'dot' : 'raised';
  if (rev.society === 'sor' || rev.society === 'aapm' || documentClass(preamble).options.includes('superbib')) return 'raised';
  return rev.cls === 'revtex4-1' && rev.journal === 'prb' ? 'raised' : 'brackets';
}

// natbib's own version of a standard style, which prints its list the same
// way and gives natbib the authors and years.
const NATBIB_TWINS: Record<string, string> = { plain: 'plainnat', unsrt: 'unsrtnat', abbrv: 'abbrvnat' };
export const natbibTwin = (style: string | null): string | null => (style ? (NATBIB_TWINS[style] ?? null) : null);

// The .bib a block names, beside the document at `doc`: "refs" is refs.bib
// in the document's folder.
export function bibPath(doc: string, name: string): string {
  const folder = doc.slice(0, doc.lastIndexOf('/') + 1);
  return folder + (name.endsWith('.bib') ? name : `${name}.bib`);
}

export const bibFileName = (name: string): string => {
  const file = name.split('/').pop()!;
  return file.endsWith('.bib') ? file : `${file}.bib`;
};

// "refs.bib", "refs.bib and more.bib", "a.bib, b.bib and c.bib".
export function bibFilesText(names: string[]): string {
  const files = names.map(bibFileName);
  return files.length < 2 ? (files[0] ?? '') : `${files.slice(0, -1).join(', ')} and ${files[files.length - 1]}`;
}

// A name for a new .bib: the document's own ("paper" for paper.tex), kept
// to what \bibliography takes.
export const newBibName = (doc: string): string =>
  (doc.split('/').pop() ?? 'references').replace(/\.tex$/, '').replace(/[^A-Za-z0-9_.-]/g, '-') || 'references';

// ---- A style set outside the block ----------------------------------------------

const STYLE_ANYWHERE = /^([^%\n]*?(?:^|[^\\%\n]))\\bibliographystyle\s*\{([^{}]*)\}/m;

// The style a \bibliographystyle outside the block sets (in the preamble,
// say), or null.
export function styleIn(text: string | null): string | null {
  const m = text === null ? null : STYLE_ANYWHERE.exec(text);
  return m ? m[2].trim() : null;
}

// The text with that \bibliographystyle's style changed.
export function setStyleIn(text: string, style: string): string {
  return text.replace(STYLE_ANYWHERE, (_all, before: string) => `${before}\\bibliographystyle{${style}}`);
}
