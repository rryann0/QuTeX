// What cleveref's \cref and \Cref and hyperref's \autoref print: the name of
// what a label marks with its number ("fig. 2", "Equations (1) to (3)",
// "Section 4"). Checked against pdfLaTeX's PDFs on 2026-12-18
// (tests/crossref.test.ts has their text).
//
// shortcut: as TeX Live 2026 prints them. QuTeX's own TeX (2022) names two
// cases otherwise: an appendix ("appendix A", here "section A") and a kind
// that shares another's counter ("lemma 2", here "theorem 2"). Pass the TeX
// in when someone needs its names.

import { macrosOf } from './printed.ts';
import type { Macros } from './printed.ts';

// What a label marks: its number, and the counter that gave it (section,
// subsection, appendix, equation, figure, table, or a theorem's).
export interface Marked {
  n: string;
  counter: string;
}

export interface RefNames {
  capitalise: boolean;
  abbreviate: boolean;
  // \crefname and \Crefname, by counter: one, several.
  lower: Map<string, [string, string]>;
  upper: Map<string, [string, string]>;
  macros: Macros; // \<counter>autorefname
  revtex: boolean;
}

export function refNames(preamble: string, revtex: boolean): RefNames {
  const text = preamble.replace(/(?<!\\)%[^\n]*/g, '');
  const options = /\\usepackage\s*\[([^\]]*)\]\s*\{cleveref\}/.exec(text)?.[1] ?? '';
  const named = (command: string) =>
    new Map([...text.matchAll(new RegExp(`\\\\${command}\\s*\\{(\\w+)\\}\\s*\\{([^{}]*)\\}\\s*\\{([^{}]*)\\}`, 'g'))].map((m) => [m[1], [m[2], m[3]] as [string, string]]));
  return { capitalise: /capitali[sz]e/.test(options), abbreviate: !/noabbrev/.test(options), lower: named('crefname'), upper: named('Crefname'), macros: macrosOf(text), revtex };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const SECTIONS = /^((sub)*section|appendix)$/;
const plural = (s: string) => (/[^aeiou]y$/.test(s) ? `${s.slice(0, -1)}ies` : `${s}s`);

function crefName(counter: string, many: boolean, upper: boolean, names: RefNames, title: (counter: string) => string): string {
  const kind = SECTIONS.test(counter) && !names.lower.has(counter) && !names.upper.has(counter) ? 'section' : counter;
  const at = many ? 1 : 0;
  const own = names.lower.get(kind);
  if (upper) {
    const set = names.upper.get(kind) ?? (own && [capital(own[0]), capital(own[1])]);
    if (set) return set[at];
  } else if (own) return own[at];
  const short = !upper && names.abbreviate ? { equation: ['eq.', 'eqs.'], figure: ['fig.', 'figs.'] }[kind] : undefined;
  const word = short?.[at] ?? (many ? plural(title(kind)) : title(kind));
  return upper || names.capitalise ? capital(word) : word;
}

// The number after `n` in the same run: "(3)" after "(2)", "2.4" after "2.3".
const follows = (a: string, b: string) => {
  const [, pa, na] = /^(.*?)(\d+)$/.exec(a) ?? [];
  const [, pb, nb] = /^(.*?)(\d+)$/.exec(b) ?? [];
  return na !== undefined && pa === pb && Number(nb) === Number(na) + 1;
};

// `at` gives what a label marks, `order` where it comes in the document, and
// `title` a theorem counter's name ("claim").
export function crossText(command: 'cref' | 'Cref' | 'autoref', key: string, at: (label: string) => Marked | undefined, order: (label: string) => number, names: RefNames, title: (counter: string) => string): string {
  if (command === 'autoref') {
    const m = at(key.trim());
    if (!m) return '??';
    const own = names.macros.get(`${m.counter}autorefname`)?.body;
    const usual: Record<string, string> = { equation: 'Equation', figure: 'Figure', table: 'Table', theorem: 'Theorem', appendix: names.revtex ? 'section' : 'Appendix' };
    const name = own ?? usual[m.counter] ?? (SECTIONS.test(m.counter) ? (names.revtex ? 'section' : m.counter) : '');
    return name ? `${name}\u00a0${m.n}` : m.n;
  }
  const groups = new Map<string, { n: string; order: number }[]>();
  for (const label of key.split(',').map((k) => k.trim()).filter(Boolean)) {
    const m = at(label);
    const kind = m ? (SECTIONS.test(m.counter) ? 'section' : m.counter) : '??';
    groups.set(kind, [...(groups.get(kind) ?? []), { n: m?.n ?? '??', order: order(label) }]);
  }
  const parts = [...groups].map(([kind, items], g) => {
    if (kind === '??') return '??';
    const shown = (n: string) => (kind === 'equation' ? `(${n})` : n);
    const ns = items.sort((a, b) => a.order - b.order).map((i) => i.n);
    const runs: string[] = [];
    for (let i = 0; i < ns.length; ) {
      let j = i;
      while (j + 1 < ns.length && follows(ns[j], ns[j + 1])) j++;
      if (j - i >= 2) runs.push(`${shown(ns[i])} to\u00a0${shown(ns[j])}`);
      else for (let k = i; k <= j; k++) runs.push(shown(ns[k]));
      i = j + 1;
    }
    const list = runs.length > 1 ? `${runs.slice(0, -1).join(', ')} and\u00a0${runs[runs.length - 1]}` : runs[0];
    return `${crefName(kind, ns.length > 1, command === 'Cref' && g === 0, names, title)}\u00a0${list}`;
  });
  return parts.length > 2 ? `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}` : parts.join(' and ');
}
