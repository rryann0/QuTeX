// What a citation prints (docs/SPEC.md, "Citations"): \cite in plain LaTeX,
// and with natbib \cite, \citep, \citet and the rest of its commands
// (\citealt, \citeauthor, \citeyear, …, starred for the full author lists,
// capitalised to start a sentence), each with its notes
// (\citep[see][p.~3]{key}), worked out as natbib 8.31b (2010/09/13, in TeX
// Live 2026 here) prints them, and checked against pdfLaTeX's PDF
// (scripts/compile-fixtures.ts). \nocite prints nothing: it puts a
// reference in the list without citing it, and \nocite{*} puts in all.
//
// natbib is loaded by \usepackage{natbib}, or by the class: REVTeX 4.1 and
// 4.2 (its journal style sets the punctuation) and elsarticle. Its
// punctuation comes from its package options, taken in the order natbib
// declares them, not as written; then from the class's journal style; then
// the preamble's \setcitestyle, \bibpunct and \citestyle; and last from
// the bibliography style (plainnat gives [ ] and commas), unless an option
// or one of those commands came first. Whether it prints numbers or authors
// and years comes from the same places, and from the list: a \bibitem
// without "Author(Year)" makes it numbers.

import { citeKeys, plainBib } from './bib.ts';
import { OTHER_SOCIETIES } from './front.ts';

export const CITE_COMMANDS = [
  'cite',
  'citep',
  'citet',
  'nocite',
  'citealt',
  'citealp',
  'citeauthor',
  'citeyear',
  'citeyearpar',
  'citenum',
  'citefullauthor',
  'citet*',
  'citep*',
  'citealt*',
  'citealp*',
  'citeauthor*',
  'Citet',
  'Citep',
  'Citealt',
  'Citealp',
  'Citeauthor',
  'Citet*',
  'Citep*',
  'Citealt*',
  'Citealp*',
  'Citeauthor*',
  'citetalias', // the name \defcitealias gives a reference
  'citepalias',
  'onlinecite', // REVTeX's
] as const;
export type CiteCommand = (typeof CITE_COMMANDS)[number];
export const isCite = (command: string): command is CiteCommand => (CITE_COMMANDS as readonly string[]).includes(command);

// How many notes in [ ] a citation's reader takes: two for natbib's
// commands and \cite (LaTeX's own \cite takes one; citeText shows the keys
// in grey when there are more), none for \nocite and \citenum.
export const citeNotes = (command: CiteCommand): number => (command === 'nocite' || command === 'citenum' ? 0 : 2);

// natbib's \NAT@open, \NAT@close, \NAT@sep, \NAT@aysep, \NAT@yrsep and
// \NAT@cmt, as text, and its numbers and super switches.
export interface Punct {
  open: string;
  close: string;
  sep: string;
  aysep: string;
  yysep: string;
  notesep: string;
  numbers: boolean;
  superscript: boolean;
}

// natbib as the preamble loads and sets it, before the bibliography style
// has its say; null when natbib isn't loaded.
export interface NatbibSetup {
  punct: Punct;
  bibstyle: boolean; // the bibliography style may still set the punctuation
  sort: boolean;
  compress: boolean;
  merge: boolean; // REVTeX: a number cited twice in a row prints once
  revtex: boolean; // REVTeX's raised numbers: no prenote, the postnote after them in ( )
  citep: boolean; // \cite is \citep (REVTeX's RMP)
  aliases: Map<string, string>; // \defcitealias: a reference's name of its own, by key
}

// The preamble without its comments.
const uncommented = (s: string) => s.replace(/(?<!\\)%[^\n]*/g, '');

// natbib's own table (\bibstyle@plainnat and the rest): open, close,
// separator, mode (n numbers, s superscript, a authors and years), the
// separator after the authors, and the one between years.
type Table = [string, string, string, 'n' | 's' | 'a', string, string];
const NUMBERED: Table = ['[', ']', ',', 'n', '', ','];
const NATBIB: Table = ['[', ']', ',', 'a', ',', ','];
const ROUND: Table = ['(', ')', ';', 'a', ',', ','];
const HARVARD: Table = ['(', ')', ',', 'a', '', ','];
const STYLES: Record<string, Table> = {
  chicago: ROUND,
  named: ['[', ']', ';', 'a', ',', ','],
  agu: ['[', ']', ';', 'a', ',', ', '],
  copernicus: ROUND,
  egu: ROUND,
  egs: ROUND,
  agsm: HARVARD,
  kluwer: HARVARD,
  dcu: ['(', ')', ';', 'a', ';', ','],
  aa: ['(', ')', ';', 'a', '', ','],
  pass: ROUND,
  anngeo: ROUND,
  nlinproc: ROUND,
  cospar: ['/', '/', ',', 'n', '', ''],
  esa: ['(Ref. ', ')', ',', 'n', '', ''],
  nature: ['', '', ',', 's', '', ','],
  plain: NUMBERED,
  alpha: NUMBERED,
  abbrv: NUMBERED,
  unsrt: NUMBERED,
  plainnat: NATBIB,
  abbrvnat: NATBIB,
  unsrtnat: NATBIB,
};

// A piece of punctuation as LaTeX prints it: ~ a space, $<$ a <, braces and
// \textsuperscript (REVTeX's raised comma) gone.
const punctText = (latex: string): string =>
  latex
    .replace(/\$([<>])\$/g, '$1')
    .replace(/\\textsuperscript\s*/g, '')
    .replace(/\\\{|\\\}|[{}]/g, (m) => (m.length === 2 ? m[1] : ''))
    .replace(/~/g, ' ');

// \bibpunct[notesep]{open}{close}{sep}{mode}{aysep}{yysep}, set in `p`.
function bibpunct(p: Punct, t: Table, notesep = ', '): Punct {
  const [open, close, sep, mode, aysep, yysep] = t.map(punctText) as Table;
  return Object.assign(p, {
    open,
    close,
    sep,
    aysep,
    yysep,
    notesep: punctText(notesep),
    numbers: mode === 'n' || mode === 's',
    superscript: mode === 'n' ? false : mode === 's' ? true : p.superscript,
  });
}

// The options, in the order natbib declares them.
const OPTIONS = ['numbers', 'super', 'authoryear', 'round', 'square', 'angle', 'curly', 'comma', 'semicolon', 'colon', 'nobibstyle', 'bibstyle', 'sort', 'compress', 'sort&compress'];

// ---- Classes that load natbib ---------------------------------------------------

// How a class loads natbib: its options, then what the class's journal style
// sets (as \bibpunct does, after the options).
interface ClassLoad {
  options: string[];
  table?: Table;
  sort?: boolean;
  compress?: boolean;
  merge?: boolean;
  revtex?: boolean;
  citep?: boolean;
}

// REVTeX's journals (the .rtx files of TeX Live 2026), the default first.
const REVTEX_JOURNALS: Record<string, Record<string, string[]>> = {
  'revtex4-2': {
    aps: ['pra', 'prb', 'prc', 'prd', 'pre', 'prl', 'prab', 'prper', 'rmp', 'prx', 'prapplied', 'prmaterials', 'prfluids', 'physrev'],
    aip: ['cha', 'jcp', 'pop', 'rsi', 'jap', 'apl', 'apm', 'pof', 'bmf', 'rse', 'jmp', 'adv', 'sd', 'jor', 'cp'],
  },
  'revtex4-1': {
    aps: ['pra', 'prb', 'prc', 'prd', 'pre', 'prl', 'prstab', 'prstper', 'rmp'],
    aip: ['cha', 'jcp', 'pop', 'rsi', 'jap', 'apl', 'pof', 'bmf', 'rse', 'jmp'],
  },
};
// Societies REVTeX has a style for that aren't read here.

function documentClass(text: string): { cls: string; opts: string[] } | null {
  const m = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{\s*([^{}\s]+)\s*\}/.exec(text);
  if (!m) return null;
  const opts = (m[1] ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return { cls: m[2], opts };
}

// A REVTeX document's society and journal: the first society named (aps
// when none is) reads its style file, and the first journal of it the
// journal's own part. society is one not read here (sor, osa, …) or null for
// another class.
export interface Revtex {
  cls: 'revtex4-2' | 'revtex4-1';
  society: string;
  journal: string | null; // null for a society not read here
}
export function revtexOf(preamble: string | null): Revtex | null {
  const dc = documentClass(uncommented(preamble ?? ''));
  const journals = dc ? REVTEX_JOURNALS[dc.cls] : undefined;
  if (!dc || !journals) return null;
  const society = dc.opts.find((o) => o in journals || OTHER_SOCIETIES.includes(o)) ?? 'aps';
  const journal = society in journals ? (dc.opts.find((o) => journals[society].includes(o)) ?? journals[society][0]) : null;
  return { cls: dc.cls as Revtex['cls'], society, journal };
}

// What the class does about natbib: undefined when it doesn't load it, null
// when it does in a way not read here (the cites then show as without
// natbib).
function classLoad(text: string): ClassLoad | null | undefined {
  const dc = documentClass(text);
  if (!dc) return undefined;
  const { cls, opts } = dc;
  const rev = revtexOf(text);
  if (rev) {
    // REVTeX loads natbib with sort&compress.
    const { society, journal } = rev;
    if (journal === null) return null;
    const merge = !opts.includes('nomerge');
    const load: ClassLoad = { options: ['sort&compress'], merge };
    if (society === 'aps') {
      // RMP: authors and years, \cite as \citep, nothing compressed or merged.
      if (journal === 'rmp') return { ...load, table: ['(', ')', ';', 'a', ',', ','], compress: false, merge: false, citep: true };
      // REVTeX 4.1's PRB raised its numbers; the other journals bracket them.
      if (cls === 'revtex4-1' && journal === 'prb') return { ...load, table: ['', '', ',', 's', '', '\\textsuperscript{,}'], revtex: true };
      return { ...load, table: ['[', ']', ',', 'n', '', ','] };
    }
    // AIP: raised numbers, J. Rheol. authors and years. J. Math. Phys. and
    // the author-numerical option print theirs otherwise.
    if (journal === 'jmp' || opts.includes('author-numerical')) return null;
    if (journal === 'jor') return { ...load, table: ['(', ')', '; ', 'a', ',', ','], sort: false, compress: false };
    return { ...load, table: ['', '', ',', 's', '', '\\textsuperscript{,}'], revtex: true };
  }
  if (cls === 'elsarticle') {
    // natbib with [numbers], [round,authoryear] for the authoryear option
    // (numbers wins when both are given), and what \biboptions{…} adds;
    // none with nonatbib.
    if (opts.includes('nonatbib')) return undefined;
    const ay = opts.includes('authoryear') && !opts.includes('numbers') && !opts.includes('number');
    const more = [...text.matchAll(/\\biboptions\s*\{([^{}]*)\}/g)].flatMap((b) => b[1].split(',').map((o) => o.trim()));
    return { options: [...(ay ? ['round', 'authoryear'] : ['numbers']), ...more] };
  }
  return undefined;
}

export function natbibSetup(preamble: string | null): NatbibSetup | null {
  const text = uncommented(preamble ?? '');
  const byClass = classLoad(text);
  if (byClass === null) return null;
  let at = 0;
  let given: string[] = byClass?.options ?? [];
  if (!byClass) {
    at = -1;
    for (const m of text.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/g)) {
      if (!m[2].split(',').some((p) => p.trim() === 'natbib')) continue;
      at = m.index + m[0].length;
      given = (m[1] ?? '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
      break;
    }
    if (at === -1) return null;
  }
  const s: NatbibSetup = {
    punct: { open: '(', close: ')', sep: ';', aysep: ',', yysep: ',', notesep: ', ', numbers: false, superscript: false },
    bibstyle: true,
    sort: false,
    compress: false,
    merge: false,
    revtex: false,
    citep: false,
    aliases: aliasesIn(text),
  };
  const p = s.punct;
  const run = (o: string) => {
    if (o === 'numbers') {
      p.numbers = true;
      ['square', 'comma', 'nobibstyle'].forEach(run);
    } else if (o === 'super') {
      p.superscript = p.numbers = true;
      p.open = p.close = '';
      run('nobibstyle');
    } else if (o === 'authoryear') {
      p.numbers = false;
      ['round', 'semicolon', 'bibstyle'].forEach(run);
    } else if (o === 'round' || o === 'square' || o === 'angle' || o === 'curly') {
      [p.open, p.close] = { round: ['(', ')'], square: ['[', ']'], angle: ['<', '>'], curly: ['{', '}'] }[o];
      run('nobibstyle');
    } else if (o === 'comma' || o === 'semicolon' || o === 'colon') {
      p.sep = o === 'comma' ? ',' : ';';
      run('nobibstyle');
    } else if (o === 'nobibstyle') s.bibstyle = false;
    else if (o === 'bibstyle') s.bibstyle = true;
    else if (o === 'sort') s.sort = true;
    else if (o === 'compress') s.compress = true;
    else if (o === 'sort&compress') s.sort = s.compress = true;
  };
  for (const o of OPTIONS) if (given.includes(o)) run(o);
  if (byClass?.table) {
    bibpunct(p, byClass.table);
    s.bibstyle = false;
  }
  if (byClass) {
    s.sort = byClass.sort ?? s.sort;
    s.compress = byClass.compress ?? s.compress;
    s.merge = byClass.merge ?? false;
    s.revtex = byClass.revtex ?? false;
    s.citep = byClass.citep ?? false;
  }

  // What the preamble sets after loading it, in order.
  const SET = /\\setcitestyle\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}|\\citestyle\s*\{([^{}]*)\}|\\bibpunct\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}\s*\{([^{}]*)\}\s*\{([^{}]*)\}\s*\{([^{}]*)\}\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g;
  for (const m of text.slice(at).matchAll(SET)) {
    if (m[1] !== undefined) {
      for (const item of m[1].split(',').map((i) => i.trim())) {
        const eq = item.indexOf('=');
        if (eq === -1) {
          if (item === 'round' || item === 'square' || item === 'angle' || item === 'curly')
            [p.open, p.close] = { round: ['(', ')'], square: ['[', ']'], angle: ['<', '>'], curly: ['{', '}'] }[item];
          else if (item === 'semicolon' || item === 'colon') p.sep = ';';
          else if (item === 'comma') p.sep = ',';
          else if (item === 'authoryear') p.numbers = false;
          else if (item === 'numbers') [p.numbers, p.superscript] = [true, false];
          else if (item === 'super') p.numbers = p.superscript = true;
          continue;
        }
        const name = item.slice(0, eq).trim();
        const value = punctText(item.slice(eq + 1).trim());
        if (name === 'open') p.open = value;
        else if (name === 'close') p.close = value;
        else if (name === 'aysep') p.aysep = value;
        else if (name === 'yysep') p.yysep = value;
        else if (name === 'notesep') p.notesep = value;
        else if (name === 'citesep') p.sep = value;
      }
    } else if (m[2] !== undefined) {
      const t = STYLES[m[2].trim()];
      if (t) bibpunct(p, t);
    } else {
      const mode = m[7].trim();
      bibpunct(p, [m[4], m[5], m[6], mode === 'n' || mode === 's' ? mode : 'a', m[8], m[9]], m[3] ?? ', ');
    }
    s.bibstyle = false;
  }
  return s;
}

// ---- The list's entries, as a cite prints them ----------------------------------------

export interface CiteEntry {
  order: number; // its place in the list
  num: string; // the number, or the label given in [ ]
  authorYear: boolean; // natbib's \bibitem[Nielsen and Chuang(2010)]{key}
  name: string; // "Nielsen and Chuang", "Bennett et al."
  full: string; // the full author list after the date, else the name
  year: string; // "1994", as natbib reads it from the date
  exlab: string; // "a" of 1994a; ? when the date has no letter
  date: string; // "1994a"
  numDate: string; // the date with numbers, where \natexlab prints nothing: "1994"
}

// natbib's label Names(Date)Full names, split; null for another label. A
// label that is one group, {…}, as REVTeX's styles write it, is read
// inside it, as TeX takes the braces off.
export function authorYear(label: string): { name: string; date: string; numDate: string; full: string } | null {
  const inner = /^\{[\s\S]*\}$/.test(label) && groupClose(label, 0) === label.length - 1 ? label.slice(1, -1) : label;
  let depth = 0;
  let open = -1;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 0 && c === '(' && open === -1) open = i;
    else if (depth === 0 && c === ')' && open !== -1) {
      const date = inner.slice(open + 1, i);
      const name = plainBib(inner.slice(0, open));
      return {
        name,
        date: plainBib(date.replace(/\\natexlab\s*\{([^{}]*)\}/g, '$1')),
        numDate: plainBib(date.replace(/\\natexlab\s*\{[^{}]*\}/g, '')),
        full: plainBib(inner.slice(i + 1)) || name,
      };
    }
  }
  return null;
}

// The "}" closing the "{" at `open`, or -1.
function groupClose(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

// natbib's \NAT@parse@date: a letter among the first four characters ends
// the year and is its extra label; else the year is four characters and the
// fifth is the label, ? when there is none.
function yearOf(date: string): { year: string; exlab: string } {
  const c = [...date];
  const at = c.slice(0, 4).findIndex((x) => /[A-Za-z]/.test(x));
  if (at !== -1) return { year: c.slice(0, at).join(''), exlab: c[at] };
  return { year: c.slice(0, 4).join(''), exlab: c[4] ?? '?' };
}

// Each key's entry. In plain LaTeX a \bibitem with a [label] prints it and
// doesn't step the number; natbib steps it for every \bibitem.
export function citeEntries(items: { key: string; label: string | null }[], natbib: boolean): Map<string, CiteEntry> {
  const out = new Map<string, CiteEntry>();
  let n = 0;
  items.forEach((it, order) => {
    if (natbib || it.label === null) n++;
    const ay = natbib && it.label !== null ? authorYear(it.label) : null;
    const num = it.label === null || ay ? String(n) : plainBib(it.label);
    const date = ay?.date ?? '';
    if (!out.has(it.key))
      out.set(it.key, { order, num, authorYear: !!ay, name: ay?.name ?? '', full: ay?.full ?? '', ...yearOf(date), date, numDate: ay?.numDate ?? '' });
  });
  return out;
}

// ---- What a cite prints -----------------------------------------------------------

export interface CiteStyle {
  natbib: boolean;
  punct: Punct;
  sort: boolean;
  compress: boolean;
  merge: boolean;
  revtex: boolean;
  citep: boolean; // \cite is \citep
  authorYear: boolean; // natbib prints authors and years, not numbers
  aliases: Map<string, string>;
}

// The names \defcitealias{key}{Paper I} gives in `latex`.
export const aliasesIn = (latex: string): Map<string, string> =>
  new Map([...uncommented(latex).matchAll(/\\defcitealias\s*\{([^{}]*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => [m[1].trim(), noteText(m[2])]));

const PLAIN: Punct = { open: '[', close: ']', sep: ',', aysep: '', yysep: ',', notesep: ', ', numbers: true, superscript: false };

// natbib's punctuation once the bibliography style (bst) has had its say,
// and the mode the list leaves it in.
export function citeStyle(setup: NatbibSetup | null, bst: string | null, entries: Map<string, CiteEntry> | null): CiteStyle {
  if (!setup) return { natbib: false, punct: PLAIN, sort: false, compress: false, merge: false, revtex: false, citep: false, authorYear: false, aliases: new Map() };
  const t = setup.bibstyle && bst ? STYLES[bst] : undefined;
  const punct = t ? bibpunct({ ...setup.punct }, t) : setup.punct;
  const all = entries ? [...entries.values()] : [];
  const { sort, compress, merge, revtex, citep } = setup;
  return { natbib: true, punct, sort, compress, merge, revtex, citep, authorYear: !punct.numbers && all.every((e) => e.authorYear), aliases: new Map(setup.aliases) };
}

// A note as it prints: p.~3 is "p. 3".
export const noteText = (latex: string): string =>
  plainBib(
    latex
      .replace(/\\S(?![A-Za-z])\s*/g, '§')
      .replace(/\\P(?![A-Za-z])\s*/g, '¶')
      .replace(/\\[,;: ]/g, ' '),
  );

export interface Cite {
  command: string;
  key: string;
  notes?: string[];
}

export interface CiteShown {
  text: string;
  known: boolean; // every key has its entry in the list, and LaTeX can print it
  superscript?: boolean;
}

const isInt = (s: string) => /^\d+$/.test(s) && +s > 0;

// How natbib sets up a command (natbib.sty's \citet and the rest):
// parenthetical (\NAT@swa) or in the text; what it prints of each
// reference (\NAT@ctype: the cite, the authors or the year); whether it
// prints the brackets (\NAT@par); the full author lists (a star);
// capitals (\Citet and the rest); \citenum, always numbers.
interface Kind {
  paren: boolean;
  ctype: 'cite' | 'author' | 'year';
  brackets: boolean;
  full: boolean;
  capital: boolean;
  num: boolean;
}
const KINDS: Record<string, Pick<Kind, 'paren' | 'ctype' | 'brackets'>> = {
  cite: { paren: true, ctype: 'cite', brackets: true },
  citet: { paren: false, ctype: 'cite', brackets: true },
  citep: { paren: true, ctype: 'cite', brackets: true },
  citealt: { paren: false, ctype: 'cite', brackets: false },
  citealp: { paren: true, ctype: 'cite', brackets: false },
  citeauthor: { paren: false, ctype: 'author', brackets: false },
  citefullauthor: { paren: false, ctype: 'author', brackets: false },
  citeyear: { paren: false, ctype: 'year', brackets: false },
  citeyearpar: { paren: true, ctype: 'year', brackets: true },
  citenum: { paren: true, ctype: 'cite', brackets: false },
  onlinecite: { paren: true, ctype: 'cite', brackets: false }, // REVTeX: \citealp, on the line where the numbers are raised
};

function kindOf(command: string, notes: number, style: CiteStyle): Kind | null {
  const full = command.endsWith('*') || command === 'citefullauthor';
  const base = command.replace(/\*$/, '');
  const k = KINDS[base[0].toLowerCase() + base.slice(1)];
  if (!k) return null;
  const kind: Kind = { ...k, full, capital: base[0] !== base[0].toLowerCase(), num: base === 'citenum' };
  // \cite in the text when natbib prints authors and years and it has no
  // note; REVTeX's RMP makes it \citep.
  if (base === 'cite' && !notes && style.authorYear && !style.citep) kind.paren = false;
  // With raised numbers \citeyearpar is \citeyear.
  if (base === 'citeyearpar' && style.punct.numbers && style.punct.superscript) Object.assign(kind, KINDS.citeyear);
  return kind;
}

// natbib's \NAT@citexnum: numbers, and for \citet, \citeauthor and
// \citeyear in that mode names and years. `pre` and `post` are the notes.
function numbersCite(items: CiteEntry[], k: Kind, pre: string, post: string, s: CiteStyle): string {
  const p = s.punct;
  const space = p.superscript ? '' : ' '; // \NAT@space
  const open = k.brackets ? p.open : '';
  const close = k.brackets ? p.close : '';
  const name = (e: CiteEntry) => (k.full ? e.full : e.name) || '(author?)';
  let out = '';
  let citea = '';
  if (k.paren) {
    let last: string | null = null; // \NAT@last@num
    let run: string | null = null; // \NAT@last@yr: the end of a run of numbers, kept until it ends
    for (const e of items) {
      const prev = last;
      last = e.num;
      if (k.ctype === 'year') out += citea + (e.numDate || '(year?)');
      else if (s.compress) {
        const n = isInt(e.num) ? +e.num : -2;
        const before = prev !== null && isInt(prev) ? +prev : -1;
        if (n === before) {
          if (!s.merge) {
            out += (run ?? '') + citea + e.num;
            run = null;
          }
        } else if (n === before + 1) run = (run === null ? citea : '–') + e.num;
        else {
          out += (run ?? '') + citea + e.num;
          run = null;
        }
      } else if (!(s.merge && prev === e.num)) out += citea + e.num;
      citea = p.sep + space;
    }
    return out + (run ?? '');
  }
  let lastName: string | null = null;
  for (const e of items) {
    if (k.ctype === 'cite') {
      if (lastName !== null && name(e) === lastName) out += p.yysep + space;
      else out += citea + name(e) + ' ' + open;
      out += (pre ? pre + ' ' : '') + e.num;
      citea = close + p.sep + ' ';
    } else {
      out += citea + (k.ctype === 'author' ? name(e) : e.numDate || '(year?)');
      citea = p.sep + ' ';
    }
    lastName = name(e);
  }
  return out + (k.ctype === 'cite' && post ? p.notesep + post : '') + close;
}

// natbib's \NAT@citex: authors and years. One author's run of years is
// joined (Grover, 1996, 1997), as is one year's run of letters (Shor,
// 1994a,b). Capitals (\Citet) take the first letter of each name up.
function authorYearCite(items: CiteEntry[], k: Kind, pre: string, post: string, s: CiteStyle): string {
  const p = s.punct;
  const open = k.brackets ? p.open : '';
  const close = k.brackets ? p.close : '';
  const shown = (name: string) => (k.capital ? name.charAt(0).toUpperCase() + name.slice(1) : name);
  let out = '';
  let citea = '';
  let lastName: string | null = null;
  let lastYear = '';
  let date = '';
  for (const e of items) {
    const name = k.full ? e.full : e.name;
    date = e.date;
    if (k.ctype === 'author') out += citea + shown(name);
    else if (k.ctype === 'year') out += citea + date;
    else if (!date) out += citea + shown(name);
    else if (lastName !== null && name === lastName) out += p.yysep + (e.year === lastYear ? e.exlab : ' ' + date);
    else if (k.paren) out += citea + shown(name) + p.aysep + ' ' + date;
    else out += citea + shown(name) + ' ' + open + (pre ? pre + ' ' : '') + date;
    citea = (k.paren || !date ? '' : close) + p.sep + ' ';
    lastName = name;
    lastYear = e.year;
  }
  if (k.paren) return out;
  return out + (post ? p.notesep + post : '') + (date ? close : '');
}

// What a citation shows: what the PDF prints, or its keys, in grey, until
// each has its entry (or when LaTeX can't print it: \citep without
// natbib).
export function citeText(c: Cite, entries: Map<string, CiteEntry> | null, style: CiteStyle): CiteShown {
  const keys = citeKeys(c.key);
  if (c.command === 'nocite') return { text: keys.includes('*') ? 'lists every reference' : `listed: ${keys.join(', ')}`, known: true };
  const notes = (c.notes ?? []).map(noteText);
  const found = keys.map((k) => entries?.get(k));
  const keysOnly = (): CiteShown => ({ text: `[${[...keys, ...notes.filter(Boolean)].join(', ')}]`, known: false });
  if (!keys.length) return keysOnly();
  // LaTeX's \cite: [1, 2], or [1, p. 3]; a key with no number yet shows as
  // itself, where the PDF has ?.
  if (!style.natbib) {
    if (c.command !== 'cite' || notes.length > 1) return keysOnly();
    return { text: `[${keys.map((k, i) => found[i]?.num ?? k).join(', ')}${notes.length ? `, ${notes[0]}` : ''}]`, known: found.every(Boolean) };
  }
  // natbib's aliases: the name in the place of the authors and year, with any
  // style; "(alias?)" for a reference without one.
  if (c.command === 'citetalias' || c.command === 'citepalias') {
    if (notes.length > 2 || found.some((e) => !e)) return keysOnly();
    const { open, close, sep, notesep } = style.punct;
    const [pre, post] = notes.length === 2 ? notes : ['', notes[0] ?? ''];
    const names = keys.map((key) => style.aliases.get(key) ?? '(alias?)').join(`${sep} `) + (post ? notesep + post : '');
    return { text: c.command === 'citetalias' ? names : `${open}${pre ? pre + ' ' : ''}${names}${close}`, known: keys.every((key) => style.aliases.has(key)) };
  }
  const k = kindOf(c.command, notes.length, style);
  if (!k || notes.length > (k.num ? 0 : 2) || found.some((e) => !e)) return keysOnly();
  const items = found as CiteEntry[];
  const p = style.punct;
  if (style.sort) items.sort((a, b) => a.order - b.order);
  const [pre, post] = notes.length === 2 ? notes : ['', notes[0] ?? ''];
  const tidy = (shown: CiteShown): CiteShown => ({ ...shown, text: shown.text.replace(/ {2,}/g, ' ') });

  const numbers = !style.authorYear || k.num;
  const body = numbers ? numbersCite(items, k, pre, post, style) : authorYearCite(items, k, pre, post, style);
  if (!k.paren) return tidy({ text: body, known: true });
  // natbib's \@cite: the brackets and notes around a parenthetical cite.
  // Raised numbers (super) print the prenote before them and the postnote
  // after; REVTeX's print no prenote and the postnote in ( ). \citenum is
  // never raised.
  if (numbers && p.superscript) {
    if (k.num || c.command === 'onlinecite') return tidy({ text: `${pre ? pre + ' ' : ''}${body}${post ? p.notesep + post : ''}`, known: true });
    if (style.revtex) return tidy({ text: `${body}${post ? ` (${post})` : ''}`, known: true, superscript: true });
    return tidy({ text: `${pre}${body}${post ? ' ' + post : ''}`, known: true, superscript: true });
  }
  const open = k.brackets ? p.open : '';
  const close = k.brackets ? p.close : '';
  return tidy({ text: `${open}${pre ? pre + ' ' : ''}${body}${post ? p.notesep + post : ''}${close}`, known: true });
}
