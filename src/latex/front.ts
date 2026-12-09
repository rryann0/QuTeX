// The front matter (docs/SPEC.md, "The title block"): the document class and
// what it changes in how a paper prints, and the title, authors and date,
// wherever the file sets them. article sets them in the preamble; IEEE's and
// APS's own templates set them after \begin{document}, and REVTeX allows
// nowhere else (checked 2026-12-07: "Undefined control sequence" in the
// preamble). The reader makes those lines a front block (read.ts).
//
// Authors are written five ways, and each is read and written here:
//   plain       \author{Name \\ Affiliation \\ \texttt{email} \and Name …}
//   authblk     \author[1]{Name} … \affil[1]{Affiliation} (the authblk package)
//   ieee        \author{\IEEEauthorblockN{Name} \IEEEauthorblockA{Line \\ Line \\ email} \and …}
//   ieeejournal \author{Name\thanks{Affiliation (e-mail: email).}, Name, and Name}, IEEE's
//               journal form: the names in a line, each affiliation and email
//               an unmarked footnote (bare_jrnl.tex; his pick of 2026-12-08)
//   revtex      \author{Name} \email{email} \affiliation{Affiliation} …, also quantumarticle
// A change to the Authors list rewrites the authors' commands in the same
// form; the title, the date and everything around them keep their bytes.

import { isBlank, lineContentEnd, matchBrace } from './scan.ts';

// ---- The class -----------------------------------------------------------------

export type ClassKind = 'article' | 'ieee' | 'revtex' | 'quantum';

export interface DocClass {
  kind: ClassKind;
  name: string; // as \documentclass names it: article, IEEEtran, revtex4-2
  options: string[];
}

// Comments blanked out, so offsets still point into the text.
const uncommented = (s: string) => s.replace(/(?<!\\)%[^\n]*/g, (c) => ' '.repeat(c.length));

export function documentClass(preamble: string | null): DocClass {
  const m = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/.exec(uncommented(preamble ?? ''));
  const name = m ? m[2].trim() : 'article';
  const options = m?.[1] ? m[1].split(',').map((o) => o.trim()).filter(Boolean) : [];
  const kind: ClassKind = name === 'IEEEtran' ? 'ieee' : /^revtex4/.test(name) ? 'revtex' : name === 'quantumarticle' ? 'quantum' : 'article';
  return { kind, name, options };
}

// REVTeX's societies other than APS and AIP (revtex4-2.cls's options).
export const OTHER_SOCIETIES = ['sor', 'aapm', 'osa', 'osameet', 'opex', 'tops', 'josa'];

// APS's journals as REVTeX 4.2 names them (aps4-2.rtx in TeX Live 2026,
// read 2026-12-07); PRA when none is given.
export const APS_JOURNALS = ['prl', 'pra', 'prb', 'prc', 'prd', 'pre', 'prx', 'prapplied', 'prfluids', 'prmaterials', 'prab', 'prper', 'rmp'] as const;
export const JOURNAL_NAMES: Record<(typeof APS_JOURNALS)[number], string> = {
  prl: 'Physical Review Letters',
  pra: 'Physical Review A',
  prb: 'Physical Review B',
  prc: 'Physical Review C',
  prd: 'Physical Review D',
  pre: 'Physical Review E',
  prx: 'Physical Review X',
  prapplied: 'Physical Review Applied',
  prfluids: 'Physical Review Fluids',
  prmaterials: 'Physical Review Materials',
  prab: 'Physical Review Accelerators and Beams',
  prper: 'Physical Review Physics Education Research',
  rmp: 'Reviews of Modern Physics',
};

// The \bibliographystyle a References block gets in this class: IEEE's own;
// none in REVTeX, which picks APS's (apsrev4-2) itself; plain elsewhere.
export function bibStyleFor(cls: ClassKind): string | null {
  return cls === 'ieee' ? 'IEEEtran' : cls === 'revtex' ? null : 'plain';
}

// How the class prints a paper, as far as the editor draws it.
export interface Look {
  cls: ClassKind;
  // IEEEtran: conference or journal (its default when neither is named).
  ieee?: 'conference' | 'journal';
  // REVTeX: whose journals (APS's, AIP's or another society's), reprint
  // (the journal's columns) or preprint (one column).
  society?: 'aps' | 'aip' | 'other';
  layout?: 'reprint' | 'preprint';
  journal?: string; // REVTeX's APS journal; none for the other societies
  // How sections are numbered: 1, 1.1 (article); I, A, 1) (IEEE); I, A, 1
  // (REVTeX); none (REVTeX's PRL, which sets secnumdepth below zero).
  sections: 'arabic' | 'ieee' | 'revtex' | 'none';
}

export function lookOf(preamble: string | null): Look {
  const c = documentClass(preamble);
  if (c.kind === 'ieee') return { cls: 'ieee', ieee: c.options.includes('conference') ? 'conference' : 'journal', sections: 'ieee' };
  if (c.kind === 'revtex') {
    const society = c.options.includes('aip') ? 'aip' : c.options.some((o) => OTHER_SOCIETIES.includes(o)) ? 'other' : 'aps';
    if (society !== 'aps') {
      // AIP's journals print one column unless reprint is asked for (its
      // PDFs, checked 2026-12-08); APS's print their headings as in the
      // reprint unless preprint is.
      const reprint = society === 'aip' ? c.options.includes('reprint') : !c.options.includes('preprint');
      return { cls: 'revtex', society, layout: reprint ? 'reprint' : 'preprint', sections: 'revtex' };
    }
    const journal = c.options.find((o) => (APS_JOURNALS as readonly string[]).includes(o)) ?? 'pra';
    return { cls: 'revtex', society, layout: c.options.includes('preprint') ? 'preprint' : 'reprint', journal, sections: journal === 'prl' ? 'none' : 'revtex' };
  }
  return { cls: c.kind, sections: 'arabic' };
}

// The preamble with the class's options changed: `drop` taken out, `add`
// put where the first dropped one was (or at the end). Nothing else in the
// line moves, spaces around the options included.
export function setClassOption(preamble: string, drop: string[], add: string): string {
  const m = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{[^{}]+\}/.exec(uncommented(preamble));
  if (!m) return preamble;
  if (m[1] === undefined) return preamble.slice(0, m.index) + m[0].replace('\\documentclass', `\\documentclass[${add}]`) + preamble.slice(m.index + m[0].length);
  const opts = m[1].split(',');
  const has = opts.some((o) => o.trim() === add && !drop.includes(add));
  const out: string[] = [];
  let placed = has;
  for (const o of opts) {
    if (!drop.includes(o.trim())) out.push(o);
    else if (!placed) {
      out.push(o.replace(o.trim(), add));
      placed = true;
    }
  }
  if (!placed) out.push(add);
  const open = m.index + m[0].indexOf('[');
  return preamble.slice(0, open + 1) + out.join(',') + preamble.slice(open + 1 + m[1].length);
}

// ---- Commands -------------------------------------------------------------------

interface Cmd {
  name: string;
  opt: string | null; // [..], when given
  arg: string | null; // {..}, null for a command without one (\noaffiliation)
  start: number;
  end: number; // after the closing brace
}

// The control word at `i`, its optional argument and its argument.
function commandAt(s: string, i: number): Cmd | null {
  const m = /^\\([A-Za-z]+)/.exec(s.slice(i, i + 40));
  if (!m) return null;
  let k = i + m[0].length;
  const skip = () => {
    while (k < s.length && (s[k] === ' ' || s[k] === '\t')) k++;
  };
  skip();
  let opt: string | null = null;
  if (s[k] === '[') {
    const close = s.indexOf(']', k);
    if (close < 0 || s.slice(k, close).includes('\n')) return null;
    opt = s.slice(k + 1, close);
    k = close + 1;
    skip();
  }
  if (s[k] !== '{') return { name: m[1], opt, arg: null, start: i, end: i + m[0].length };
  const close = matchBrace(s, k);
  if (close === null) return null;
  return { name: m[1], opt, arg: s.slice(k + 1, close), start: i, end: close + 1 };
}

// What may stand in the front matter, and what each takes: an argument, or
// none.
export const FRONT_COMMANDS: Record<string, 'arg' | 'none'> = {
  title: 'arg',
  author: 'arg',
  date: 'arg',
  thanks: 'arg',
  affiliation: 'arg',
  affil: 'arg',
  email: 'arg',
  homepage: 'arg',
  altaffiliation: 'arg',
  orcid: 'arg',
  collaboration: 'arg',
  noaffiliation: 'none',
};

// The commands of a run of front matter lines, in order; null when anything
// else is there (text, another command, a comment).
export function frontCommands(text: string): Cmd[] | null {
  const out: Cmd[] = [];
  let i = 0;
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i++;
      continue;
    }
    const c = commandAt(text, i);
    if (!c) return null;
    const takes = FRONT_COMMANDS[c.name] ?? (c.name === 'maketitle' ? 'none' : undefined);
    if (takes === undefined || (takes === 'arg') !== (c.arg !== null)) return null;
    out.push(c);
    i = c.end;
  }
  return out;
}

// Where a run of front matter lines starting at `from` ends in `s`: after the
// last line of front commands, \maketitle included when it follows. null when
// the line at `from` doesn't start one.
export function frontRunEnd(s: string, from: number): number | null {
  const starts = (at: number) => /^\\(title|author)(?![A-Za-z])/.test(s.slice(at, at + 8));
  let end: number | null = null;
  let i = from;
  for (;;) {
    while (i < s.length && /[ \t\r\n]/.test(s[i])) i++;
    if (i >= s.length) return end;
    const lineStart = i;
    let k = i;
    let made = false;
    // The commands on this line; a command's argument may run over lines.
    for (;;) {
      const c = commandAt(s, k);
      const takes = c ? (FRONT_COMMANDS[c.name] ?? (c.name === 'maketitle' ? 'none' : undefined)) : undefined;
      if (!c || takes === undefined || (takes === 'arg') !== (c.arg !== null)) break;
      made = true;
      k = c.end;
      while (s[k] === ' ' || s[k] === '\t') k++;
      if (c.name === 'maketitle') {
        // Nothing after \maketitle joins the run, and a run doesn't start with it.
        if (end === null && !starts(lineStart)) return null;
        const lineEnd = lineContentEnd(s, k);
        return isBlank(s.slice(k, lineEnd)) ? lineEnd : end;
      }
      if (k >= s.length || s[k] === '\n' || s[k] === '\r') break;
    }
    const lineEnd = lineContentEnd(s, k);
    if (!made || !isBlank(s.slice(k, lineEnd))) return end;
    // A run starts only with the title or an author.
    if (end === null && !starts(lineStart)) return null;
    end = lineEnd;
    i = lineEnd;
  }
}

// ---- Title and date --------------------------------------------------------------

// The argument of the first \name{…} in the front matter text, or null.
export function frontArgument(text: string, name: string): string | null {
  const cmds = frontCommands(text) ?? [];
  const c = cmds.find((x) => x.name === name);
  if (c) return c.arg;
  // In a preamble, the commands sit among others.
  const re = new RegExp(`\\\\${name}(?![A-Za-z])\\s*\\{`, 'g');
  for (const m of uncommented(text).matchAll(re)) {
    const open = m.index! + m[0].length - 1;
    const close = matchBrace(text, open);
    if (close !== null) return text.slice(open + 1, close);
  }
  return null;
}

// ---- Authors ------------------------------------------------------------------------

export interface Author {
  name: string; // as LaTeX
  affiliations: string[]; // each as LaTeX; IEEE's address lines are one each
  email: string; // '' when none
}

export type AuthorForm = 'plain' | 'authblk' | 'ieee' | 'ieeejournal' | 'revtex';

export function authorForm(cls: ClassKind, text: string): AuthorForm {
  if (cls === 'revtex' || cls === 'quantum') return 'revtex';
  if (/\\IEEEauthorblock[NA]/.test(text)) return 'ieee';
  if (cls === 'ieee') return 'ieeejournal';
  if (/\\affil(?![A-Za-z])/.test(text) || /\\usepackage(\[[^\]]*\])?\{authblk\}/.test(text)) return 'authblk';
  return 'plain';
}

// Whether a form has an email field.
export const hasEmail = (form: AuthorForm) => form !== 'authblk';

// Splits at \and (or at \\, with `lines`) outside braces.
function splitTop(s: string, at: 'and' | 'lines'): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '\\') {
      if (depth === 0 && at === 'and' && /^\\and(?![A-Za-z])/.test(s.slice(i, i + 5))) {
        parts.push(s.slice(start, i));
        start = i + 4;
        i += 3;
        continue;
      }
      if (depth === 0 && at === 'lines' && s[i + 1] === '\\') {
        parts.push(s.slice(start, i));
        start = i + 2;
        i++;
        continue;
      }
      i++;
    }
  }
  parts.push(s.slice(start));
  return parts.map((p) => p.trim());
}

// {[Email]} is written braced so LaTeX doesn't read it after \\ as a space
// to leave (\\[1em]); read, it is [Email].
const unbrace = (s: string) => (/^\{\[[^{}]*\]\}$/.test(s) ? s.slice(1, -1) : s);
const brace = (s: string) => (s.startsWith('[') ? `{${s}}` : s);
const looksLikeEmail = (s: string) => s.includes('@') || /^\[e-?mail\]$/i.test(s);
const TEXTTT = /^\\texttt\{([^{}]*)\}$/;

// The authors and where their commands sit in `text`: from `from` to `to`.
// null when they can't be shown as a list (something the list can't keep).
export function readAuthors(text: string, form: AuthorForm): { authors: Author[]; from: number; to: number } | null {
  const cmds = frontCommands(text) ?? preambleCommands(text);
  if (!cmds) return null;
  if (form === 'plain' || form === 'ieee' || form === 'ieeejournal') {
    const c = cmds.find((x) => x.name === 'author');
    if (!c || c.arg === null || c.opt !== null) return null;
    const authors = form === 'plain' ? plainAuthors(c.arg) : form === 'ieee' ? ieeeAuthors(c.arg) : journalAuthors(c.arg);
    return authors && { authors, from: c.start, to: c.end };
  }
  // The authors' commands, one after another with nothing else between.
  const mine = form === 'authblk' ? ['author', 'affil'] : ['author', 'email', 'affiliation'];
  const first = cmds.findIndex((x) => x.name === 'author');
  if (first < 0) return null;
  let last = first;
  while (last + 1 < cmds.length && mine.includes(cmds[last + 1].name)) last++;
  const run = cmds.slice(first, last + 1);
  if (cmds.some((x, i) => (i < first || i > last) && mine.includes(x.name))) return null;
  // In a preamble other lines may sit between them; then they aren't one list.
  if (run.some((c, i) => i > 0 && !isBlank(text.slice(run[i - 1].end, c.start)))) return null;
  const authors = form === 'authblk' ? authblkAuthors(run) : revtexAuthors(run);
  return authors && { authors, from: run[0].start, to: run[run.length - 1].end };
}

// The front commands among a preamble's other lines: only lines that start
// with one count.
function preambleCommands(text: string): Cmd[] {
  const out: Cmd[] = [];
  const re = /(^|\n)[ \t]*\\(author|affil|affiliation|email)(?![A-Za-z])/g;
  for (const m of text.matchAll(re)) {
    const c = commandAt(text, m.index! + m[0].length - m[2].length - 1);
    if (c && c.arg !== null) out.push(c);
  }
  return out;
}

function plainAuthors(arg: string): Author[] | null {
  if (isBlank(arg)) return [];
  return splitTop(arg, 'and').map((part) => {
    const [name, ...rest] = splitTop(part, 'lines').map(unbrace);
    const tt = rest.length ? TEXTTT.exec(rest[rest.length - 1]) : null;
    const email = tt && looksLikeEmail(tt[1]) ? tt[1] : '';
    return { name, affiliations: email ? rest.slice(0, -1) : rest, email };
  });
}

function ieeeAuthors(arg: string): Author[] | null {
  const authors: Author[] = [];
  for (const part of splitTop(arg, 'and')) {
    const cmds = frontish(part);
    if (!cmds || cmds.length < 1 || cmds.length > 2 || cmds[0].name !== 'IEEEauthorblockN' || (cmds[1] && cmds[1].name !== 'IEEEauthorblockA')) return null;
    const lines = cmds[1] ? splitTop(cmds[1].arg ?? '', 'lines').map(unbrace) : [];
    const email = lines.length && looksLikeEmail(lines[lines.length - 1]) ? lines.pop()! : '';
    authors.push({ name: (cmds[0].arg ?? '').trim(), affiliations: lines, email });
  }
  return authors;
}

// IEEE's journal form. A name may hold accents (\' \c{c}) and ~, and ends
// with its \thanks when it has one; anything else (\IEEEmembership, a line
// break) leaves the authors out of the list.
const NAME_WORDS = new Set(['c', 'v', 'u', 'H', 'r', 'd', 'b', 't', 'k', 'i', 'j', 'o', 'O', 'l', 'L', 'aa', 'AA', 'ss', 'ae', 'AE', 'oe', 'OE']);
function journalAuthors(arg: string): Author[] | null {
  if (isBlank(arg)) return [];
  // The names: split at commas and at "and" outside braces.
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < arg.length; i++) {
    const c = arg[i];
    if (c === '\\') {
      const w = /^\\([A-Za-z]+)/.exec(arg.slice(i, i + 30));
      if (w) {
        if (depth === 0 && w[1] !== 'thanks' && !NAME_WORDS.has(w[1])) return null;
        i += w[0].length - 1;
      } else if (arg[i + 1] === '\\') return null;
      else i++;
    } else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 0 && c === ',') {
      parts.push(arg.slice(start, i));
      start = i + 1;
    } else if (depth === 0 && /\s/.test(c)) {
      const m = /^\s+and[\s~]+/.exec(arg.slice(i));
      if (m) {
        parts.push(arg.slice(start, i));
        start = i + m[0].length;
        i = start - 1;
      }
    }
  }
  parts.push(arg.slice(start));
  const authors: Author[] = [];
  for (const raw of parts) {
    const part = raw.trim().replace(/^and[\s~]+/, '');
    if (part === '') continue;
    const at = part.search(/\\thanks(?![A-Za-z])/);
    let name = part;
    let affiliations: string[] = [];
    let email = '';
    if (at >= 0) {
      const c = commandAt(part, at);
      if (!c || c.arg === null || c.opt !== null || !isBlank(part.slice(c.end))) return null;
      name = part.slice(0, at);
      ({ affiliations, email } = journalThanks(c.arg));
    }
    name = name.trim();
    authors.push({ name: name === '{}' ? '' : name, affiliations, email });
  }
  return authors;
}

// A journal \thanks: "Affiliation (e-mail: email)." as IEEE writes it.
function journalThanks(t: string): { affiliations: string[]; email: string } {
  let s = t.trim();
  if (s.endsWith('.')) s = s.slice(0, -1);
  const both = /^([\s\S]*?)\s*\(e-?mail:\s*([^()]*)\)$/i.exec(s);
  if (both) return { affiliations: both[1].trim() ? [both[1].trim()] : [], email: both[2].trim() };
  const only = /^e-?mail:\s*([\s\S]*)$/i.exec(s);
  if (only) return { affiliations: [], email: only[1].trim() };
  return { affiliations: s ? [s] : [], email: '' };
}
export const journalThanksText = (a: Author): string => {
  const aff = a.affiliations.join(', ');
  if (!aff && !a.email) return '';
  return `${aff && a.email ? `${aff} (e-mail: ${a.email})` : aff || `e-mail: ${a.email}`}.`;
};

// The authors as the journal form keeps them: one affiliation, its lines
// joined, as it is one footnote.
export function asJournal(authors: Author[]): Author[] {
  return authors.map((a) => ({ ...a, affiliations: a.affiliations.length ? [a.affiliations.join(', ')] : [] }));
}

// Commands with arguments and nothing else (spaces, \\ between them).
function frontish(s: string): Cmd[] | null {
  const out: Cmd[] = [];
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) i++;
    else if (s.startsWith('\\\\', i)) i += 2;
    else {
      const c = commandAt(s, i);
      if (!c || c.arg === null || c.opt !== null) return null;
      out.push(c);
      i = c.end;
    }
  }
  return out;
}

function authblkAuthors(run: Cmd[]): Author[] | null {
  const authors: (Author & { marks: string[] | null })[] = [];
  const affils = new Map<string, string>();
  let waiting: Author[] = []; // unmarked authors waiting for their \affil
  for (const c of run) {
    const marks = c.opt === null ? null : c.opt.split(',').map((x) => x.trim());
    if (c.name === 'author') {
      const a = { name: (c.arg ?? '').trim(), affiliations: [], email: '', marks };
      authors.push(a);
      if (!marks) waiting.push(a);
    } else if (marks) for (const m of marks) affils.set(m, (c.arg ?? '').trim());
    else {
      for (const a of waiting) a.affiliations.push((c.arg ?? '').trim());
      waiting = [];
    }
  }
  for (const a of authors) for (const m of a.marks ?? []) {
    const text = affils.get(m);
    if (text === undefined) return null;
    a.affiliations.push(text);
  }
  return authors.map(({ name, affiliations, email }) => ({ name, affiliations, email }));
}

function revtexAuthors(run: Cmd[]): Author[] | null {
  const authors: Author[] = [];
  let group: Author[] = [];
  let lastWasAffiliation = false;
  for (const c of run) {
    if (c.opt !== null) return null;
    const arg = (c.arg ?? '').trim();
    if (c.name === 'author') {
      if (lastWasAffiliation) group = [];
      const a = { name: arg, affiliations: [], email: '' };
      authors.push(a);
      group.push(a);
      lastWasAffiliation = false;
    } else if (c.name === 'email') {
      const a = authors[authors.length - 1];
      if (a.email) return null;
      a.email = arg;
    } else {
      for (const a of group) a.affiliations.push(arg);
      lastWasAffiliation = true;
    }
  }
  return authors;
}

// The authors' commands written in `form`, for the span readAuthors found.
export function writeAuthors(authors: Author[], form: AuthorForm, nl = '\n'): string {
  const fresh = authors.length ? authors : [{ name: '', affiliations: [], email: '' }];
  switch (form) {
    case 'plain':
      return `\\author{${fresh
        .map((a) => [a.name, ...a.affiliations, ...(a.email ? [`\\texttt{${a.email}}`] : [])].map((l, i) => (i ? brace(l) : l)).join(' \\\\ '))
        .join(' \\and ')}}`;
    case 'ieee':
      return `\\author{${fresh
        .map((a) => {
          const lines = [...a.affiliations, ...(a.email ? [a.email] : [])];
          return `\\IEEEauthorblockN{${a.name}}` + (lines.length ? `${nl}\\IEEEauthorblockA{${lines.map((l, i) => (i ? brace(l) : l)).join(`\\\\${nl}`)}}` : '');
        })
        .join(`${nl}\\and${nl}`)}}`;
    case 'ieeejournal': {
      // "A", "A and B", "A, B, and C", each name with its footnote.
      const names = fresh.map((a) => {
        const t = journalThanksText(a);
        return (a.name === '' ? '{}' : a.name) + (t ? `\\thanks{${t}}` : '');
      });
      const joined = names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
      return `\\author{${joined}}`;
    }
    case 'revtex': {
      // Authors in a row with the same affiliations share them, written once
      // after the last of them, as REVTeX groups them.
      const lines: string[] = [];
      fresh.forEach((a, i) => {
        lines.push(`\\author{${a.name}}`, ...(a.email ? [`\\email{${a.email}}`] : []));
        const next = fresh[i + 1];
        if (!next || next.affiliations.join('\n') !== a.affiliations.join('\n')) lines.push(...a.affiliations.map((x) => `\\affiliation{${x}}`));
      });
      return lines.join(nl);
    }
    case 'authblk': {
      // Everyone with the same affiliations: no marks. Else each affiliation
      // numbered once.
      const order: string[] = [];
      for (const a of fresh) for (const x of a.affiliations) if (!order.includes(x)) order.push(x);
      if (fresh.every((a) => a.affiliations.join('\n') === order.join('\n')))
        return [...fresh.map((a) => `\\author{${a.name}}`), ...order.map((x) => `\\affil{${x}}`)].join(nl);
      const marks = (a: Author) => a.affiliations.map((x) => order.indexOf(x) + 1).join(',');
      return [...fresh.map((a) => (a.affiliations.length ? `\\author[${marks(a)}]{${a.name}}` : `\\author{${a.name}}`)), ...order.map((x, i) => `\\affil[${i + 1}]{${x}}`)].join(nl);
    }
  }
}

// `text` with its authors replaced, written in `to` (IEEE's blocks or its
// journal form when the layout changes), or null when they can't be read as
// a list.
export function setAuthors(text: string, form: AuthorForm, authors: Author[], nl = '\n', to: AuthorForm = form): string | null {
  const at = readAuthors(text, form);
  if (!at) return null;
  return text.slice(0, at.from) + writeAuthors(authors, to, nl) + text.slice(at.to);
}
