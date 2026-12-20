// How a list labels its items: enumitem's options (\begin{enumerate}[label=…,
// start=…, resume]), its short labels and the enumerate package's ([(i)]),
// and \setlist in the preamble. What is drawn and what a \ref to an item
// shows were checked against pdfLaTeX's PDFs on 2026-12-19
// (tests/lists.test.ts).

import type { List } from './model.ts';
import { letter } from './footnotes.ts';
import { printedText } from './printed.ts';
import type { Macros } from './printed.ts';
import { roman } from './roman.ts';

export interface ListFormat {
  label?: string;
  after?: boolean; // label*=…: goes after the outer item's label
  short?: boolean; // [(i)]
  ref?: string;
  font?: string;
  start?: number;
  resume?: string; // goes on from the last list, or from the series it names
  again?: boolean; // resume*: with that list's label too
  series?: string;
}

// Options that only move the items; `style` is a description's.
const SPACING = /^(?:nosep|noitemsep|leftmargin|rightmargin|itemsep|topsep|parsep|partopsep|itemindent|labelsep|labelwidth|labelindent|listparindent|align|wide|style)$/;
const COUNTER = /\\(arabic|alph|Alph|roman|Roman)\s*(?:\*|\{\s*([A-Za-z]+?)(i{1,3}|iv)\s*\})/g;
const SHORT: Record<string, string> = { 1: 'arabic', a: 'alph', A: 'Alph', i: 'roman', I: 'Roman' };

// Options, one by one: the parts between commas outside braces.
export function parts(s: string): string[] {
  const out = [''];
  let depth = 0;
  for (const [piece] of s.matchAll(/\\[^]|[^]/g)) {
    if (piece === '{') depth++;
    else if (piece === '}') depth--;
    if (piece === ',' && depth === 0) out.push('');
    else out[out.length - 1] += piece;
  }
  return out;
}

// [(i)] as a label: each 1, a, A, i or I outside braces counts.
function shortLabel(s: string): string | null {
  let depth = 0;
  let counts = false;
  const label = s.replace(/\\[A-Za-z]+|\\[^]|[{}1aAiI]/g, (t) => {
    if (t === '{') depth++;
    else if (t === '}') depth--;
    if (depth || !(t in SHORT)) return t;
    counts = true;
    return `\\${SHORT[t]}*`;
  });
  return counts ? label : null;
}

// What a list's options say, and whether they say anything else (`other`),
// which the editor has no way to show.
function read(options: string, env: string): { format: ListFormat; other: boolean } {
  const format: ListFormat = {};
  let other = false;
  parts(options).forEach((part, i) => {
    const text = part.trim();
    if (!text) return;
    const [, key, given] = /^([A-Za-z]+\*?)\s*(?:=\s*([^]*))?$/.exec(text) ?? [];
    const value = given?.replace(/^\{((?:[^{}]|\{[^{}]*\})*)\}$/, '$1');
    if (key && SPACING.test(key)) return;
    if ((key === 'label' || key === 'label*') && value !== undefined) Object.assign(format, { label: value, after: key === 'label*' });
    else if (key === 'ref' && value !== undefined) format.ref = value;
    else if ((key === 'font' || key === 'format') && value !== undefined) format.font = value;
    else if (key === 'start' && /^\d+$/.test(value ?? '')) format.start = Number(value);
    else if (key === 'resume' || key === 'resume*') Object.assign(format, { resume: value ?? '', again: key === 'resume*' });
    else if (key === 'series' && value) format.series = value;
    else {
      const label = i === 0 && env === 'enumerate' && given === undefined ? shortLabel(text) : null;
      if (label) Object.assign(format, { label, short: true });
      else other = true;
    }
  });
  return { format, other };
}

export const listEnv = (style: List['style']): string => (style === 'bullet' ? 'itemize' : style === 'described' ? 'description' : 'enumerate');

// The list environments: LaTeX's own, and those the preamble makes of them
// with enumitem's \newlist{rqs}{enumerate}{1}.
const OWN = { itemize: 'bullet', enumerate: 'numbered', description: 'described' } as const;
export type ListEnvs = Map<string, List['style']>;
export function listEnvs(preamble: string): ListEnvs {
  const made = preamble.replace(/(?<!\\)%[^\n]*/g, '').matchAll(/\\newlist\s*\{\s*([A-Za-z]+)\s*\}\s*\{\s*(itemize|enumerate|description)\s*\}\s*\{/g);
  return new Map([...Object.entries(OWN), ...[...made].map((m) => [m[1], OWN[m[2] as keyof typeof OWN]] as const)]);
}

// Can the editor show a list with these options?
export const optionsFit = (options: string, env: string): boolean => !read(options, env).other;

// A list's own label format, and the options left when it takes another
// style: those that move its items.
export const ownLabel = (options: string | null): string | undefined => read(options ?? '', 'enumerate').format.label;
export const spacingOnly = (options: string | null): string | null =>
  parts(options ?? '')
    .map((p) => p.trim())
    .filter((p) => SPACING.test(/^\w*/.exec(p)![0]) && !p.startsWith('style'))
    .join(',') || null;

// What the preamble says about every list.
export interface ListDefaults {
  set: { envs: string[]; levels: number[]; format: ListFormat }[]; // \setlist, in order
  bare: boolean; // the enumerate package: a \ref to [(i)] shows "i"
}
export function listDefaults(preamble: string): ListDefaults {
  const text = preamble.replace(/(?<!\\)%[^\n]*/g, '');
  const set = [...text.matchAll(/\\setlist\*?\s*(?:\[([^\]]*)\])?\s*\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/g)].map((m) => {
    const which = (m[1] ?? '').split(',').map((w) => w.trim()).filter(Boolean);
    return { envs: which.filter((w) => !/^\d+$/.test(w)), levels: which.filter((w) => /^\d+$/.test(w)).map(Number), format: read(m[2], '').format };
  });
  return { set, bare: /\\usepackage\s*(?:\[[^\]]*\])?\s*\{(?:[^}]*,)?\s*enumerate\s*(?:,[^}]*)?\}/.test(text) };
}

const countAs = (kind: string, n: number) =>
  kind === 'arabic' ? String(n) : kind === 'roman' ? roman(n).toLowerCase() : kind === 'Roman' ? roman(n) : n < 1 || n > 26 ? String(n) : kind === 'alph' ? letter(n) : letter(n).toUpperCase();

// LaTeX's own four levels: the label, and what a \ref shows of it.
const USUAL = ['\\arabic*.', '(\\alph*)', '\\roman*.', '\\Alph*.'];

interface Open {
  label: string; // the outer item's, for label*
  ref: string;
  n: number;
}

export interface ItemShown {
  label: string | null; // LaTeX; null for the marker LaTeX gives by itself
  ref: string | null; // what a \ref to a \label in it shows; null: what it showed before
}

// Walks a document's lists in order, each item as LaTeX would count it.
export class ListCount {
  private last = new Map<string, { n: number; format: ListFormat }>(); // by level, and by series
  private open: Record<string, Open[]> = {}; // the numbered lists around, by environment
  private depth: Record<string, number> = {};
  private defaults: ListDefaults;
  private macros: Macros;

  constructor(defaults: ListDefaults, macros: Macros) {
    this.defaults = defaults;
    this.macros = macros;
  }

  // Enters a list; `item` is called for each item, then `end`.
  list(list: Pick<List, 'style' | 'options' | 'env'>): { item: (own: boolean) => ItemShown; end: () => void } {
    const kind = listEnv(list.style);
    const env = list.env ?? kind;
    const level = (this.depth[env] = (this.depth[env] ?? 0) + 1);
    const given = list.style === 'lettered' ? { label: '(\\alph*)' } : read(list.options ?? '', kind).format;
    const set = this.defaults.set.filter((d) => (!d.envs.length || d.envs.includes(env)) && (!d.levels.length || d.levels.includes(level)));
    const before = given.resume === undefined ? undefined : this.last.get(given.resume || `#${env}${level}`);
    const f: ListFormat = Object.assign({}, ...set.map((d) => d.format), given.again ? before?.format : undefined, given);
    const drawn = (label: string) => (f.font ? `${f.font}{${label}}` : label);
    if (kind !== 'enumerate')
      return {
        item: (own) => ({ label: own || kind === 'description' || f.label === undefined ? null : drawn(f.label), ref: null }),
        end: () => void this.depth[env]--,
      };
    const open = (this.open[env] ??= []);
    const outer = open[level - 2] as Open | undefined;
    const here: Open = { label: '', ref: '', n: f.start !== undefined ? f.start - 1 : (before?.n ?? 0) };
    open[level - 1] = here;
    const usual = USUAL[level - 1] ?? USUAL[3];
    const at = (template: string) => template.replace(COUNTER, (_, as: string, of?: string, at?: string) => `{${countAs(as, of ? (this.open[of === 'enum' ? 'enumerate' : of]?.[['i', 'ii', 'iii', 'iv'].indexOf(at!)]?.n ?? 0) : here.n)}}`);
    const own = f.label !== undefined || f.ref !== undefined;
    // A \ref in one level inside another: 2a, 2(a)i, 2(a)iA.
    const prefix = own ? '' : open.slice(0, level - 1).map((o, i) => (i === 1 ? `(${o.ref})` : o.ref)).join('');
    const asked = f.ref ?? (f.short && this.defaults.bare ? (f.label!.match(COUNTER) ?? []).join('') : f.label) ?? usual.replace(/[().]/g, '');
    return {
      item: (labelled) => {
        if (labelled) return { label: null, ref: null };
        here.n++;
        here.label = (f.after ? (outer?.label ?? '') : '') + at(f.label ?? usual);
        const ref = (f.after && f.ref === undefined ? (outer?.label ?? '') : '') + at(asked);
        here.ref = printedText(ref, this.macros) || String(here.n);
        return { label: f.label !== undefined || f.font !== undefined || f.start !== undefined || f.resume !== undefined ? drawn(here.label) : null, ref: prefix + here.ref };
      },
      end: () => {
        this.depth[env]--;
        open.length = level - 1;
        const done = { n: here.n, format: f };
        this.last.set(`#${env}${level}`, done);
        for (const name of [f.series, f.resume]) if (name) this.last.set(name, done);
      },
    };
  }
}
