// What a citation prints (docs/SPEC.md, "Citations"): \cite in plain LaTeX,
// and with natbib \cite, \citep and \citet, each with its notes
// (\citep[see][p.~3]{key}), worked out as natbib 8.31b (2010/09/13, in TeX
// Live 2026 here) prints them, and checked against pdfLaTeX's PDF
// (scripts/compile-fixtures.ts). \nocite prints nothing: it puts a
// reference in the list without citing it, and \nocite{*} puts in all.
//
// natbib's punctuation comes from its package options, taken in the order
// natbib declares them, not as written; then the preamble's \setcitestyle,
// \bibpunct and \citestyle; and last from the bibliography style (plainnat
// gives [ ] and commas), unless an option or one of those commands came
// first. Whether it prints numbers or authors and years comes from the same
// places, and from the list: a \bibitem without "Author(Year)" makes it
// numbers.

import { citeKeys, plainBib } from './bib.ts';

export const CITE_COMMANDS = ['cite', 'citep', 'citet', 'nocite'] as const;
export type CiteCommand = (typeof CITE_COMMANDS)[number];
export const isCite = (command: string): command is CiteCommand => (CITE_COMMANDS as readonly string[]).includes(command);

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

// A piece of punctuation as LaTeX prints it: ~ a space, $<$ a <, braces gone.
const punctText = (latex: string): string =>
  latex
    .replace(/\$([<>])\$/g, '$1')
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

export function natbibSetup(preamble: string | null): NatbibSetup | null {
  const text = uncommented(preamble ?? '');
  let at = -1;
  let given: string[] = [];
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
  const s: NatbibSetup = {
    punct: { open: '(', close: ')', sep: ';', aysep: ',', yysep: ',', notesep: ', ', numbers: false, superscript: false },
    bibstyle: true,
    sort: false,
    compress: false,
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
  year: string; // "1994"
  exlab: string; // "a" of 1994a
  date: string; // "1994a"
}

// natbib's label Names(Date)Full names, split; null for another label.
export function authorYear(label: string): { name: string; date: string } | null {
  let depth = 0;
  let open = -1;
  for (let i = 0; i < label.length; i++) {
    const c = label[i];
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 0 && c === '(' && open === -1) open = i;
    else if (depth === 0 && c === ')' && open !== -1) {
      const date = label.slice(open + 1, i).replace(/\\natexlab\s*\{([^{}]*)\}/g, '$1');
      return { name: plainBib(label.slice(0, open)), date: plainBib(date) };
    }
  }
  return null;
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
    const m = /^([^A-Za-z]{0,4})([A-Za-z])/.exec(date);
    if (!out.has(it.key)) out.set(it.key, { order, num, authorYear: !!ay, name: ay?.name ?? '', year: m ? m[1] : date, exlab: m ? m[2] : '', date });
  });
  return out;
}

// ---- What a cite prints -----------------------------------------------------------

export interface CiteStyle {
  natbib: boolean;
  punct: Punct;
  sort: boolean;
  compress: boolean;
  authorYear: boolean; // natbib prints authors and years, not numbers
}

const PLAIN: Punct = { open: '[', close: ']', sep: ',', aysep: '', yysep: ',', notesep: ', ', numbers: true, superscript: false };

// natbib's punctuation once the bibliography style (bst) has had its say,
// and the mode the list leaves it in.
export function citeStyle(setup: NatbibSetup | null, bst: string | null, entries: Map<string, CiteEntry> | null): CiteStyle {
  if (!setup) return { natbib: false, punct: PLAIN, sort: false, compress: false, authorYear: false };
  const t = setup.bibstyle && bst ? STYLES[bst] : undefined;
  const punct = t ? bibpunct({ ...setup.punct }, t) : setup.punct;
  const all = entries ? [...entries.values()] : [];
  return { natbib: true, punct, sort: setup.sort, compress: setup.compress, authorYear: !punct.numbers && all.every((e) => e.authorYear) };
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

const isInt = (s: string) => /^\d+$/.test(s);

// The numbers of a parenthetical cite, runs of three or more as 2–4 with
// compress; `sep` between them (with natbib's space after it, none for super).
function numberList(items: CiteEntry[], sep: string, compress: boolean): string {
  const out: string[] = [];
  for (let i = 0; i < items.length; ) {
    let j = i;
    if (compress) while (j + 1 < items.length && isInt(items[j].num) && isInt(items[j + 1].num) && +items[j + 1].num === +items[j].num + 1) j++;
    if (j - i >= 2) {
      out.push(`${items[i].num}–${items[j].num}`);
      i = j + 1;
    } else out.push(items[i++].num);
  }
  return out.join(sep);
}

// What a \cite, \citep, \citet or \nocite shows: what the PDF prints, or
// its keys, in grey, until each has its entry (or when LaTeX can't print it:
// \citep without natbib).
export function citeText(c: Cite, entries: Map<string, CiteEntry> | null, style: CiteStyle): CiteShown {
  const keys = citeKeys(c.key);
  if (c.command === 'nocite') return { text: keys.includes('*') ? 'lists every reference' : `listed: ${keys.join(', ')}`, known: true };
  const notes = (c.notes ?? []).map(noteText);
  const found = keys.map((k) => entries?.get(k));
  const fine = style.natbib ? notes.length <= 2 : c.command === 'cite' && notes.length <= 1;
  const keysOnly = (): CiteShown => ({ text: `[${[...keys, ...notes.filter(Boolean)].join(', ')}]`, known: false });
  if (!fine || !keys.length) return keysOnly();
  // LaTeX's \cite: [1, 2], or [1, p. 3]; a key with no number yet shows as
  // itself, where the PDF has ?.
  if (!style.natbib) return { text: `[${keys.map((k, i) => found[i]?.num ?? k).join(', ')}${notes.length ? `, ${notes[0]}` : ''}]`, known: found.every(Boolean) };
  if (found.some((e) => !e)) return keysOnly();
  const items = found as CiteEntry[];
  const { punct: p } = style;

  const paren = c.command === 'citep' || (c.command === 'cite' && (notes.length > 0 || !style.authorYear));
  const [pre, post] = notes.length === 2 ? notes : ['', notes[0] ?? ''];
  if (style.sort) items.sort((a, b) => a.order - b.order);
  const postText = post ? p.notesep + post : '';
  const preText = pre ? pre + ' ' : '';

  if (!style.authorYear) {
    if (paren) {
      // super: the numbers raised right after the text (4;2), the
      // prenote before them and the postnote after a space.
      if (p.superscript) return { text: `${pre}${numberList(items, p.sep, style.compress)}${post ? ' ' + post : ''}`, known: true, superscript: true };
      return { text: `${p.open}${preText}${numberList(items, p.sep + ' ', style.compress)}${postText}${p.close}`, known: true };
    }
    // \citet: each author's name, then their numbers.
    let out = '';
    let last: string | null = null;
    for (const e of items) {
      const name = e.name || '(author?)';
      if (last !== null && name === last) out += p.yysep + ' ';
      else out += (last === null ? '' : p.close + p.sep + ' ') + name + ' ' + p.open;
      out += preText + e.num;
      last = name;
    }
    return { text: out + postText + p.close, known: true };
  }

  // Authors and years; one author's run of years is joined (Grover, 1996,
  // 1997), as is one year's run of letters (Shor, 1994a,b).
  let out = '';
  let lastName: string | null = null;
  let lastYear: string | null = null;
  let between = '';
  for (const e of items) {
    if (!e.date) out += between + e.name;
    else if (lastName !== null && e.name === lastName) out += p.yysep + (e.year === lastYear ? e.exlab : ' ' + e.date);
    else out += paren ? between + e.name + p.aysep + ' ' + e.date : between + e.name + ' ' + p.open + preText + e.date;
    between = paren || !e.date ? p.sep + ' ' : p.close + p.sep + ' ';
    lastName = e.name;
    lastYear = e.year;
  }
  if (paren) return { text: `${p.open}${preText}${out}${postText}${p.close}`, known: true };
  return { text: out + postText + (items[items.length - 1].date ? p.close : ''), known: true };
}
