// Theorem blocks (docs/SPEC.md, "Theorem"): every environment the preamble's
// \newtheorem lines make (theorem, lemma, a paper's own "conj"), thmtools'
// \declaretheorem and keytheorems' \newkeytheorem lines too, and proof.
// This file reads what the preamble says about them (each kind's printed
// name, its amsthm style and its counter), how the document prints them
// (amsthm's look, plain LaTeX's, or IEEEtran's own), and an environment's
// head: the note in brackets and its own \label.
//
// What papers do, from 50 quant-ph sources of 2026-12-08 (scripts/arxiv/):
// 20 define theorem-like environments, 17 of them with amsthm; 246 of 349
// uses start with their own \label; 233 hold display math; 50 of 79
// theorems have a note.

import type { Block } from './model.ts';
import { documentClass } from './front.ts';
import { parts } from './listLabel.ts';

// amsthm's three styles: plain (bold name, italic body), definition (bold
// name, upright body) and remark (italic name, upright body).
export type TheoremStyle = 'plain' | 'definition' | 'remark';

// How the document prints theorems, checked against pdfLaTeX's PDFs on
// 2026-12-09: amsthm (also thmtools, amsart and amsbook) "Theorem 1
// (Note)." with the name bold and the note not; plain LaTeX "Theorem 1
// (Note)" all bold with no full stop, every kind italic (REVTeX and iopart
// without amsthm print this way); IEEEtran's own "Theorem 1 (Note):" in
// italics, indented, the body upright.
export type TheoremLook = 'amsthm' | 'latex' | 'ieee';

export interface TheoremKind {
  env: string; // the environment's name, as \begin names it
  title: string; // what it prints: "Theorem"
  style: TheoremStyle;
  // The counter it steps: its own name, the one it shares
  // (\newtheorem{lemma}[theorem]{Lemma}), or null for \newtheorem*.
  counter: string | null;
  within?: string; // the sectioning its counter starts again at: "section"
  made?: keyof typeof OPTIONS; // the package whose line makes it: \cref calls it by its own name
}

// The packages whose theorems take options in their brackets
// ([name=…, restate=…]), and the options that say so.
const OPTIONS = {
  thmtools: /^(?:name|label|restate\*?|continues|listhack)$/,
  keytheorems: /^(?:note|name|label|store\*?|restate\*?|restate-keys|continues\*?|short-note|short-name|ignore|listhack|manual-num|seq|tcb-append)$/,
};

export interface Theorems {
  look: TheoremLook;
  options?: keyof typeof OPTIONS; // the one the document loads
  kinds: Map<string, TheoremKind>; // by environment
}

// Environment names papers use for the common kinds, so a theorem defined
// where the editor can't see it (a file \input in the preamble, a .sty) is
// still read as one, printed with this name and its own counter.
const COMMON: Record<string, string> = {
  theorem: 'Theorem',
  thm: 'Theorem',
  lemma: 'Lemma',
  lem: 'Lemma',
  proposition: 'Proposition',
  prop: 'Proposition',
  corollary: 'Corollary',
  cor: 'Corollary',
  definition: 'Definition',
  defn: 'Definition',
  remark: 'Remark',
  rem: 'Remark',
  example: 'Example',
  conjecture: 'Conjecture',
  conj: 'Conjecture',
  claim: 'Claim',
  fact: 'Fact',
  observation: 'Observation',
  assumption: 'Assumption',
  problem: 'Problem',
  question: 'Question',
};

// The kinds the insert menus offer, in this order, with the style each is
// given when the app adds its \newtheorem line (docs/SPEC.md, "Theorem"):
// the seven used in the 50 arXiv papers counted (his pick of 2026-12-09).
export const OFFERED: { env: string; title: string; style: TheoremStyle }[] = [
  { env: 'theorem', title: 'Theorem', style: 'plain' },
  { env: 'lemma', title: 'Lemma', style: 'plain' },
  { env: 'proposition', title: 'Proposition', style: 'plain' },
  { env: 'corollary', title: 'Corollary', style: 'plain' },
  { env: 'definition', title: 'Definition', style: 'definition' },
  // Styled as the papers that give them one do (and as amsthm's guide says).
  { env: 'example', title: 'Example', style: 'definition' },
  { env: 'remark', title: 'Remark', style: 'remark' },
];

const uncommented = (s: string) => s.replace(/(?<!\\)%[^\n]*/g, '');

// \newtheorem's printed name, less the simple styling some papers give it.
const plainTitle = (t: string) =>
  t
    .replace(/\\(?:textbf|textit|textsc|emph|textup|textnormal)\s*\{([^{}]*)\}/g, '$1')
    .replace(/[{}]/g, '')
    .trim();

const usesPackage = (text: string, name: string) =>
  new RegExp(`\\\\(?:usepackage|RequirePackage)\\s*(?:\\[[^\\]]*\\])?\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`).test(text);

// What the preamble says about theorems. With no preamble (a chapter meant
// for \input), amsthm's look and the common kinds.
export function theoremsOf(preamble: string | null): Theorems {
  const kinds = new Map<string, TheoremKind>();
  if (preamble === null) return { look: 'amsthm', kinds };
  const text = uncommented(preamble);
  const cls = documentClass(preamble);
  const options = usesPackage(text, 'keytheorems') ? 'keytheorems' : usesPackage(text, 'thmtools') || usesPackage(text, 'thm-restate') ? 'thmtools' : undefined;
  const ams = usesPackage(text, 'amsthm') || options !== undefined || /^ams(art|book|proc)$/.test(cls.name);
  const look: TheoremLook = ams ? 'amsthm' : cls.kind === 'ieee' ? 'ieee' : 'latex';
  let style: TheoremStyle = 'plain';
  const DEF =
    /\\theoremstyle\s*\{(\w+)\}|\\newtheorem(\*?)\s*\{([^{}]+)\}\s*(?:\[([^\]]+)\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}(?:\s*\[(\w+)\])?|\\(?:declaretheorem\s*(?:\[([^\]]*)\])?|newkeytheorem)\s*\{([^{}]+)\}(?:\s*\[([^\]]*)\])?/g;
  for (const m of text.matchAll(DEF)) {
    if (m[1] !== undefined) {
      // Styles a package makes (thmtools, a paper's own) print as plain.
      style = m[1] === 'definition' || m[1] === 'remark' ? m[1] : 'plain';
      continue;
    }
    const add = (env: string, title: string, look: TheoremStyle, numbered: boolean, shared?: string, within?: string, made?: TheoremKind['made']) => {
      const counter = !numbered ? null : shared ? (kinds.get(shared)?.counter ?? shared) : env;
      kinds.set(env, { env, title: plainTitle(title), style: ams ? look : 'plain', counter, ...(counter === env && within && { within }), ...(made && { made }) });
    };
    if (m[8] !== undefined) {
      const o = keyed(m[7] ?? m[9] ?? '');
      const own = o.get('style');
      for (const env of m[8].split(',').map((e) => e.trim()))
        add(
          env,
          o.get('name') ?? o.get('title') ?? o.get('heading') ?? env.charAt(0).toUpperCase() + env.slice(1),
          own === 'definition' || own === 'remark' ? own : 'plain',
          !/^(?:no|false)$/.test(o.get('numbered') ?? '') && !o.has('unnumbered'),
          o.get('sibling') ?? o.get('numberlike') ?? o.get('sharenumber'),
          o.get('parent') ?? o.get('numberwithin') ?? o.get('within'),
          options,
        );
    } else add(m[3].trim(), m[5], style, !m[2], m[4]?.trim(), m[6]);
  }
  return { look, kinds, ...(options && { options }) };
}

// key=value options, a value's braces off.
const keyed = (options: string): Map<string, string> =>
  new Map(
    parts(options).map((p) => {
      const at = p.indexOf('=');
      const key = (at < 0 ? p : p.slice(0, at)).trim();
      return [key, at < 0 ? '' : p.slice(at + 1).trim().replace(/^\{([^]*)\}$/, '$1')];
    }),
  );

// The kind an environment is, when it is a theorem-like one: from the
// preamble, else a common name; null for anything else. Proof isn't one.
export function kindOf(thms: Theorems, env: string): TheoremKind | null {
  const k = thms.kinds.get(env);
  if (k) return k;
  const title = COMMON[env];
  return title ? { env, title, style: 'plain', counter: env } : null;
}

// Is `env` read as a theorem block: a theorem-like environment, or proof
// (amsthm's; IEEEtran's is IEEEproof)?
export const isTheoremEnv = (thms: Theorems, env: string) => env === 'proof' || env === 'IEEEproof' || kindOf(thms, env) !== null;
export const isProof = (env: string) => env === 'proof' || env === 'IEEEproof';

// ---- An environment's head --------------------------------------------------------

export interface Head {
  note?: string; // the LaTeX between [ and ] after \begin{env}
  label?: string;
  bodyStart: number; // where the body starts in `inner`
}

// The note and the label at the start of an environment's contents (`inner`,
// the text after \begin{env}). The note: a [ … ] straight after it, or after
// spaces on the same line; the label: a \label{…} before anything else, on
// that line or the next. null when the note doesn't close or holds a
// paragraph break.
export function readHead(inner: string): Head | null {
  let i = 0;
  let note: string | undefined;
  const sameLine = /^[ \t]*\[/.exec(inner);
  if (sameLine) {
    const open = sameLine[0].length - 1;
    let depth = 0;
    let close = -1;
    for (let k = open + 1; k < inner.length; k++) {
      const c = inner[k];
      if (c === '\\') k++;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === ']' && depth === 0) {
        close = k;
        break;
      }
    }
    if (close < 0) return null;
    note = inner.slice(open + 1, close);
    if (/\n[ \t]*\n/.test(note) || /(?<!\\)%/.test(note)) return null;
    i = close + 1;
  }
  let label: string | undefined;
  const lab = /^[ \t]*(?:\r?\n[ \t]*)?\\label\{([^{}\\%]*)\}/.exec(inner.slice(i));
  if (lab) {
    label = lab[1];
    i += lab[0].length;
  }
  return { ...(note !== undefined && { note }), ...(label !== undefined && { label }), bodyStart: i };
}

// What the brackets hold where they can hold options (thmtools, keytheorems;
// checked against both, 2026-12-19): the note, and a label given as one.
// Anything without an option in it is the note, "The case $A=B$" too.
const optionsIn = (brackets: string, thms: Theorems): Map<string, string> | null => {
  const known = thms.options && OPTIONS[thms.options];
  const o = known ? keyed(brackets) : null;
  return o && parts(brackets).some((p) => p.includes('=') && known!.test(p.split('=')[0].trim())) ? o : null;
};
export function noteIn(brackets: string | null, thms: Theorems): { note: string | null; label?: string } {
  const o = brackets === null ? null : optionsIn(brackets, thms);
  if (!o) return { note: brackets };
  const label = o.get('label');
  return { note: o.get('name') ?? (thms.options === 'keytheorems' ? o.get('note') : undefined) ?? null, ...(label && { label }) };
}

// The brackets with another note in them, their other options as they are.
export function withNote(brackets: string | null, note: string | null, thms: Theorems): string | null {
  if (brackets === null || !optionsIn(brackets, thms)) return note;
  const isNote = (p: string) => /^\s*(?:name|note)\s*=/.test(p) && (thms.options === 'keytheorems' || /^\s*name/.test(p));
  const all = parts(brackets);
  const value = note !== null && /[,=[\]]/.test(note) ? `{${note}}` : note;
  const at = all.findIndex(isNote);
  if (at < 0) return value === null ? brackets : `${thms.options === 'keytheorems' ? 'note' : 'name'}=${value}, ${brackets.trimStart()}`;
  if (value === null) return all.filter((_, i) => i !== at).join(',').trim() || null;
  all[at] = all[at].replace(/(=\s*)[^]*$/, (_, eq: string) => eq + (all[at].includes('{') ? `{${note}}` : value));
  return all.join(',');
}

// The \begin line the app writes.
export const headLatex = (env: string, note: string | undefined, label: string | undefined) =>
  `\\begin{${env}}${note !== undefined ? `[${note}]` : ''}${label !== undefined ? `\\label{${label}}` : ''}`;

// The blocks a theorem may hold: text, display math, lists and raw LaTeX.
// Anything else found in one is kept as its raw LaTeX.
export const INSIDE = new Set<Block['kind']>(['paragraph', 'equation', 'list', 'raw', 'table']);

// A note's text can be typed as plain words; anything else keeps its LaTeX.
export const noteIsPlain = (note: string) => !/[\\{}$%]/.test(note);

// Does `note` have balanced braces and no ] outside them, so it can be
// written between [ and ]?
export function noteFits(note: string): boolean {
  let depth = 0;
  for (let i = 0; i < note.length; i++) {
    const c = note[i];
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}' && --depth < 0) return false;
    else if (c === ']' && depth === 0) return false;
  }
  return depth === 0 && !/\n[ \t]*\n/.test(note);
}

// ---- Adding kinds to the preamble ----------------------------------------------

// The environment a menu's kind goes in as: the document's own for that name
// when it has one ("thm" for Theorem), else the usual one ("theorem").
export function envFor(thms: Theorems, title: string): string {
  for (const k of thms.kinds.values()) if (k.title === title) return k.env;
  return OFFERED.find((o) => o.title === title)?.env ?? title.toLowerCase().replace(/[^a-z]/g, '');
}

// Where the app's \newtheorem lines go and how they number: after the last
// \newtheorem or \theoremstyle line, numbered as the document's own lines
// are (sharing the counter most of them share, or each its own), each its
// own counter in a document with none yet (as LaTeX's plain \newtheorem).
function lastLineEnd(preamble: string, re: RegExp): number | null {
  let end: number | null = null;
  const text = preamble.replace(/(?<!\\)%[^\n]*/g, (c) => ' '.repeat(c.length));
  for (const m of text.matchAll(re)) end = m.index + m[0].length;
  return end;
}

export interface TheoremLines {
  preamble: string;
  amsthm: boolean; // \usepackage{amsthm} is needed and not there
  added: string[]; // the lines added, for the notice
}

// The preamble with \newtheorem lines for `envs` (kinds it doesn't define;
// proof needs none), and whether amsthm must be loaded: for a proof (plain
// LaTeX has none; IEEEtran's is IEEEproof), and for the first kinds of a
// document that has none, so theorems print as most papers print them. The
// \usepackage line itself is added by addPackages (preamble.ts).
export function addTheoremLines(preamble: string, envs: string[]): TheoremLines {
  const thms = theoremsOf(preamble);
  const wanted = [...new Set(envs)].filter((e) => !isProof(e) && !thms.kinds.has(e));
  const proof = envs.some((e) => e === 'proof');
  const amsthm = thms.look === 'latex' && ((proof && !/\\newenvironment\s*\{proof\}/.test(preamble)) || (thms.kinds.size === 0 && wanted.length > 0));
  if (!wanted.length) return { preamble, amsthm, added: [] };
  const ams = thms.look === 'amsthm' || amsthm;
  const nl = preamble.includes('\r\n') ? '\r\n' : '\n';
  // The counter the document's lines share most, if any share one.
  const shared = new Map<string, number>();
  for (const k of thms.kinds.values()) if (k.counter && k.counter !== k.env) shared.set(k.counter, (shared.get(k.counter) ?? 0) + 1);
  const counter = [...shared.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  // The style in force where the lines go.
  const at = lastLineEnd(preamble, /\\(?:newtheorem\*?\s*\{[^{}]+\}\s*(?:\[[^\]]+\])?\s*\{(?:[^{}]|\{[^{}]*\})*\}(?:\s*\[[^\]]+\])?|theoremstyle\s*\{\w+\})/g);
  const before = at === null ? '' : preamble.slice(0, at);
  let style: TheoremStyle = ([...before.matchAll(/\\theoremstyle\s*\{(\w+)\}/g)].pop()?.[1] as TheoremStyle | undefined) ?? 'plain';
  const lines: string[] = [];
  for (const env of wanted) {
    const offered = OFFERED.find((o) => o.env === env);
    const title = offered?.title ?? COMMON[env] ?? env.replace(/^./, (c) => c.toUpperCase());
    const want: TheoremStyle = offered?.style ?? 'plain';
    if (ams && want !== style) {
      lines.push(`\\theoremstyle{${want}}`);
      style = want;
    }
    lines.push(`\\newtheorem{${env}}${counter && counter !== env ? `[${counter}]` : ''}{${title}}`);
  }
  const added = lines.filter((l) => l.startsWith('\\newtheorem'));
  if (at === null) return { preamble: appendLines(preamble, lines, nl), amsthm, added };
  const eol = preamble.indexOf('\n', at);
  const next = eol < 0 ? preamble.length : eol + 1;
  const block = lines.map((l) => l + nl).join('');
  return { preamble: eol < 0 ? preamble + nl + block.slice(0, -nl.length) : preamble.slice(0, next) + block + preamble.slice(next), amsthm, added };
}

// After the last \usepackage line (or \documentclass's, or at the top),
// as addPackages puts a package.
function appendLines(preamble: string, lines: string[], nl: string): string {
  const at = lastLineEnd(preamble, /\\(?:usepackage|RequirePackage|usetikzlibrary|pgfplotsset)\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}/g) ?? lastLineEnd(preamble, /\\documentclass\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}/g);
  if (at === null) return lines.map((l) => l + nl).join('') + preamble;
  const eol = preamble.indexOf('\n', at);
  if (eol < 0) return preamble + lines.map((l) => nl + l).join('');
  return preamble.slice(0, eol + 1) + lines.map((l) => l + nl).join('') + preamble.slice(eol + 1);
}
