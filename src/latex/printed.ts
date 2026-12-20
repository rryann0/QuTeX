// LaTeX kept in a table's cell, as the PDF prints it, near enough to read
// (docs/SPEC.md, "Table"; his ask of 2026-12-09): text with its accents,
// quotes and dashes, type styles and sizes, spaces and struts, lines stacked
// by a one-column tabular, \shortstack or \makecell, \llap and \rlap,
// siunitx's numbers and units, the paper's own \newcommands, math (drawn by
// KaTeX where it is shown) and \ref and \cite (their numbers, from the
// editor). Anything else gives null, and the cell shows its LaTeX as code.

import { packageCommands, paired } from './mathCommands.ts';

export type Style = 'bold' | 'italic' | 'slanted' | 'upright' | 'medium' | 'tt' | 'sc' | 'sf' | 'rm' | 'underline' | 'sup' | 'sub';
export type Size = 'tiny' | 'scriptsize' | 'footnotesize' | 'small' | 'normalsize' | 'large' | 'Large' | 'LARGE' | 'huge' | 'Huge';

export type Printed =
  | string
  | { math: string }
  | { style: Style; children: Printed[] }
  | { size: Size; children: Printed[] }
  | { color: string; children: Printed[] }
  | { ref: string; key: string }
  | { lines: Printed[][]; align: 'l' | 'c' | 'r'; valign: 't' | 'c' | 'b' }
  | { lap: 'l' | 'r' | 'c'; children: Printed[] }
  | { phantom: Printed[] }
  | { space: string } // a CSS length
  | { rule: { width: string; height: string; raise: string } }
  | { br: true };

// A macro from the preamble: \newcommand{\name}[args][default]{body}.
export interface Macro {
  args: number;
  optional?: string; // the first argument's default, when it is optional
  body: string;
  // A command that reads its arguments its own way (mathCommands.ts): what it
  // stands for, or null to leave it as it is.
  run?: (read: Args) => string | null;
}
export type Macros = Map<string, Macro>;

// What a command finds after it, each taken off in turn.
export interface Args {
  star: () => boolean;
  opt: () => string | null;
  arg: () => string | null; // a brace group's inside, or one token
  braced: () => string | null; // a brace group's inside, if one is next
  delimited: () => [open: string, inside: string, close: string] | null; // (x), [x], {x} or |x|
}

// ---- The preamble's own macros ---------------------------------------------------

// The macros the preamble defines with \newcommand, \renewcommand,
// \providecommand, \def, \DeclareMathOperator, mathtools'
// \DeclarePairedDelimiter and siunitx's \DeclareSIUnit, after those of the
// packages it loads that the editor knows (mathCommands.ts).
export function macrosOf(preamble: string): Macros {
  const s = preamble.replace(/(^|[^\\])%.*$/gm, '$1');
  const out = packageCommands(s);
  const re = /\\(?:(?:(?:re)?new|provide)command\*?|DeclareRobustCommand\*?)\s*(?:\{\s*\\([A-Za-z]+)\s*\}|\\([A-Za-z]+))|\\def\s*\\([A-Za-z]+)((?:#\d)*)(?=\s*\{)|\\DeclareMathOperator(\*?)\s*\{\s*\\([A-Za-z]+)\s*\}|\\DeclarePairedDelimiter\s*\{?\s*\\([A-Za-z]+)\s*\}?|\\DeclareSIUnit\s*(?:\[[^\]]*\])?\s*\{?\s*\\([A-Za-z]+)\s*\}?/g;
  for (const m of s.matchAll(re)) {
    let i = m.index + m[0].length;
    const name = m[1] ?? m[2] ?? m[3] ?? m[6] ?? m[7] ?? m[8];
    let args = (m[4] ?? '').length / 2;
    let optional: string | undefined;
    if (m[1] || m[2]) {
      const n = /^\s*\[(\d)\]/.exec(s.slice(i));
      if (n) {
        args = Number(n[1]);
        i += n[0].length;
        const d = /^\s*\[/.exec(s.slice(i));
        if (d) {
          const close = bracketEnd(s, i + d[0].length - 1);
          if (close < 0) continue;
          optional = s.slice(i + d[0].length, close);
          i = close + 1;
        }
      }
    }
    const open = /^\s*\{/.exec(s.slice(i));
    if (!open) continue;
    const start = i + open[0].length - 1;
    const end = braceEnd(s, start);
    if (end < 0) continue;
    const body = s.slice(start + 1, end);
    if (m[7]) {
      const close = argAt(s, end + 1);
      if (close) out.set(name, paired(body, close.text));
      // A unit made of others stands for them; any other is one symbol.
    } else if (m[8]) out.set(name, { args: 0, body: /^(\\[A-Za-z]+\s*(\{[\d.]+\})?\s*)+$/.test(body) ? body : `\\unitsymbol{${body}}` });
    else out.set(name, m[6] ? { args: 0, body: `\\operatorname${m[5]}{${body}}` } : { args, optional, body });
  }
  return out;
}

// The brace that closes the one at `open`, or -1.
function braceEnd(s: string, open: number): number {
  let depth = 0;
  for (let j = open; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return j;
  }
  return -1;
}

// The ] that closes the [ at `open` (brackets in braces don't count), or -1.
function bracketEnd(s: string, open: number): number {
  let depth = 0;
  for (let j = open + 1; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === '{') depth++;
    else if (s[j] === '}') depth--;
    else if (s[j] === ']' && depth === 0) return j;
  }
  return -1;
}

// The `close` that ends the bracket at `open` (others of its kind inside it
// are counted, and what is in braces isn't looked at), or -1.
function closing(s: string, open: number, close: string): number {
  if (s[open] === '{') return braceEnd(s, open);
  let depth = 0;
  for (let j = open + 1; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === '{') {
      j = braceEnd(s, j);
      if (j < 0) return -1;
    } else if (s[j] === close && depth-- === 0) return j;
    else if (s[j] === s[open]) depth++;
  }
  return -1;
}

// An argument at `i` (after spaces): a brace group's inside, or one token.
function argAt(s: string, i: number): { text: string; next: number } | null {
  while (s[i] === ' ' || s[i] === '\n' || s[i] === '\t') i++;
  if (i >= s.length) return null;
  if (s[i] === '{') {
    const end = braceEnd(s, i);
    return end < 0 ? null : { text: s.slice(i + 1, end), next: end + 1 };
  }
  if (s[i] === '\\') {
    const m = /^\\(?:[A-Za-z]+|.)/.exec(s.slice(i));
    return m ? { text: m[0], next: i + m[0].length } : null;
  }
  if (s[i] === '}') return null;
  return { text: s[i], next: i + 1 };
}

// An optional argument at `i` (after spaces): its inside, or null.
function optAt(s: string, i: number): { text: string; next: number } | null {
  let j = i;
  while (s[j] === ' ') j++;
  if (s[j] !== '[') return null;
  const end = bracketEnd(s, j);
  return end < 0 ? null : { text: s.slice(j + 1, end), next: end + 1 };
}

// Two pieces side by side: \lvert and then j stay a command and a letter.
const beside = (a: string, b: string) => (/^[A-Za-z]/.test(b) && /(?<!\\)(?:\\\\)*\\[A-Za-z]+$/.test(a.slice(-60)) ? `${a} ${b}` : a + b);

// The text with the preamble's macros put in, or null when that runs away
// (a macro that calls itself).
export function expandMacros(src: string, macros: Macros): string | null {
  if (!macros.size) return src;
  let s = src;
  for (let round = 0; round < 40; round++) {
    let changed = false;
    let out = '';
    let i = 0;
    while (i < s.length) {
      const m = /\\([A-Za-z]+)|\\./y;
      m.lastIndex = i;
      const hit = s[i] === '\\' ? m.exec(s) : null;
      if (!hit) {
        out += s[i++];
        continue;
      }
      const def = hit[1] ? macros.get(hit[1]) : undefined;
      if (!def) {
        out += hit[0];
        i += hit[0].length;
        continue;
      }
      let j = i + hit[0].length;
      if (def.run) {
        const take = (a: { text: string; next: number } | null) => {
          if (a) j = a.next;
          return a && a.text;
        };
        const next = () => /^\s*/.exec(s.slice(j))![0].length + j;
        const stands = def.run({
          star: () => s[j] === '*' && !!++j,
          opt: () => take(optAt(s, j)),
          arg: () => take(argAt(s, j)),
          braced: () => (s[next()] === '{' ? take(argAt(s, j)) : null),
          delimited: () => {
            const at = next();
            const close = { '(': ')', '[': ']', '{': '}', '|': '|' }[s[at]];
            const end = close ? closing(s, at, close) : -1;
            if (end < 0) return null;
            j = end + 1;
            return [s[at], s.slice(at + 1, end), close!];
          },
        });
        out = beside(out, stands ?? hit[0]);
        if (stands === null) i += hit[0].length;
        else {
          if (/^[A-Za-z]/.test(s.slice(j, j + 1))) out = beside(out, 'x').slice(0, -1);
          i = j;
          changed = true;
        }
        continue;
      }
      const args: string[] = [];
      for (let k = 0; k < def.args; k++) {
        if (k === 0 && def.optional !== undefined) {
          const o = optAt(s, j);
          args.push(o ? o.text : def.optional);
          if (o) j = o.next;
          continue;
        }
        const a = argAt(s, j);
        if (!a) return null;
        args.push(a.text);
        j = a.next;
      }
      const body = def.body.split(/#(\d)/).reduce((a, part, k) => beside(a, k % 2 ? (args[Number(part) - 1] ?? '') : part), '');
      out = beside(out, body);
      // A macro named by letters eats the space after it, as TeX does.
      if (def.args === 0 && /^ +[A-Za-z]/.test(s.slice(j))) out += ' ';
      while (def.args === 0 && s[j] === ' ') j++;
      if (/^[A-Za-z]/.test(s.slice(j, j + 1))) out = beside(out, 'x').slice(0, -1);
      i = j;
      changed = true;
    }
    s = out;
    if (!changed) return s;
    if (s.length > 20000) return null;
  }
  return null;
}

// ---- Math, for KaTeX ---------------------------------------------------------------

// Math as KaTeX can draw it: the paper's commands put in, siunitx's numbers
// and units as plain math, and a few names KaTeX has under another name.
const ALIASES: Record<string, string> = { mathds: '\\mathbb', mathbbm: '\\mathbb', openone: '\\mathbb{1}', upmu: '\\text{µ}', ensuremath: ' ', xspace: ' ', textup: '\\text', textnormal: '\\text' };
const NEEDS_WORK = new RegExp(`\\\\(?:${Object.keys(ALIASES).join('|')}|SI|si|num|unit|qty|ang|SIrange|qtyrange|numrange)(?![A-Za-z])`);
export function mathSource(latex: string, macros: Macros): string {
  const src = expandMacros(latex, macros) ?? latex;
  if (!NEEDS_WORK.test(src)) return src;
  let out = '';
  for (let i = 0; i < src.length; ) {
    const m = src[i] === '\\' ? /^\\([A-Za-z]+|[^])/.exec(src.slice(i)) : null;
    if (!m) {
      out += src[i++];
      continue;
    }
    let next = i + m[0].length;
    const take = (a: { text: string; next: number } | null) => {
      if (a) next = a.next;
      return a?.text ?? null;
    };
    let si: Printed[] | null = null;
    try {
      si = siunitx(m[1], () => take(argAt(src, next)) ?? stop(), () => take(optAt(src, next)));
    } catch {
      next = i + m[0].length; // not one siunitx prints: as it stands
    }
    out += si ? `{${siMath(si)}}` : Object.hasOwn(ALIASES, m[1]) ? ALIASES[m[1]] : m[0];
    i = next;
  }
  return out;
}
const siMath = (list: Printed[]): string =>
  list
    .map((p) => {
      if (typeof p === 'string') return /^[\d.,+\-−±×() ]*$/.test(p) ? p.replace(/−/g, '-') : `\\text{${p.replace(/[%#&_$]/g, '\\$&')}}`;
      if ('math' in p) return p.math;
      if ('space' in p) return '\\,';
      if (!('children' in p)) return '';
      const inside = siMath(p.children);
      return 'style' in p && p.style === 'sup' ? `^{${inside}}` : 'style' in p && p.style === 'sub' ? `_{${inside}}` : inside;
    })
    .join('');

// ---- What prints ------------------------------------------------------------------

export const ACCENTS: Record<string, string> = { "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', '=': '̄', '.': '̇', u: '̆', v: '̌', H: '̋', c: '̧', k: '̨', r: '̊', d: '̣', b: '̱' };

export const WORDS: Record<string, string> = {
  AA: 'Å', aa: 'å', ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ',
  S: '§', P: '¶', dag: '†', ddag: '‡', copyright: '©', pounds: '£', euro: '€', texteuro: '€', textsterling: '£',
  textmu: 'µ', textdegree: '°', textcelsius: '℃', textpm: '±', texttimes: '×', textdiv: '÷', textminus: '−', textohm: 'Ω',
  textdagger: '†', textdaggerdbl: '‡', textbullet: '•', textperiodcentered: '·', textendash: '–', textemdash: '—',
  textellipsis: '…', ldots: '…', dots: '…', textbackslash: '\\', textasciitilde: '~', textasciicircum: '^',
  textunderscore: '_', textbar: '|', textless: '<', textgreater: '>', textregistered: '®', texttrademark: '™',
  textsection: '§', textparagraph: '¶', textquotedbl: '"', textquoteright: '’', textquoteleft: '‘',
  textquotedblleft: '“', textquotedblright: '”', textperthousand: '‰', checkmark: '✓', LaTeX: 'LaTeX', TeX: 'TeX', textonehalf: '½',
};

// Spaces, in em: \, \: \; \! and their names.
const SPACES: Record<string, number> = { ',': 1 / 6, ':': 2 / 9, ';': 5 / 18, '!': -1 / 6, thinspace: 1 / 6, negthinspace: -1 / 6, medspace: 2 / 9, thickspace: 5 / 18, enspace: 0.5, quad: 1, qquad: 2, enskip: 0.5 };

const STYLED: Record<string, Style> = {
  textbf: 'bold', textit: 'italic', emph: 'italic', textsl: 'slanted', textup: 'upright', textmd: 'medium', texttt: 'tt',
  textsc: 'sc', textsf: 'sf', textrm: 'rm', textnormal: 'rm', underline: 'underline', uline: 'underline', textsuperscript: 'sup', textsubscript: 'sub',
};
const DECLARED: Record<string, Style> = {
  bfseries: 'bold', bf: 'bold', itshape: 'italic', it: 'italic', em: 'italic', slshape: 'slanted', sl: 'slanted', upshape: 'upright',
  mdseries: 'medium', ttfamily: 'tt', tt: 'tt', scshape: 'sc', sc: 'sc', sffamily: 'sf', sf: 'sf', rmfamily: 'rm', rm: 'rm', normalfont: 'rm',
};
const SIZES = new Set<string>(['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge']);
const SILENT = new Set<string>(['relax', 'strut', 'null', 'noindent', 'centering', 'raggedright', 'raggedleft', 'protect', 'nobreak', 'xspace', 'unskip', 'ignorespaces', 'leavevmode', 'allowbreak', 'hfil', 'hfill', 'hss', 'selectfont', 'smallskip', 'medskip', 'bigskip', 'nolinebreak', 'mathstrut']);
const SILENT_ARG = new Set<string>(['vspace', 'vphantom', 'label', 'index', 'hypertarget', 'phantomsection']);
const REFS = /^(?:ref|eqref|cite|citep|citet|citealp|citealt|citenum|citetalias|citepalias|onlinecite)$/;
const COLORS: Record<string, string> = {
  red: '#ff0000', green: '#00ff00', blue: '#0000ff', cyan: '#00ffff', magenta: '#ff00ff', yellow: '#ffff00', black: '#000000', white: '#ffffff',
  gray: '#808080', darkgray: '#404040', lightgray: '#bfbfbf', brown: '#bf8040', lime: '#bfff00', olive: '#808000', orange: '#ff8000',
  pink: '#ffbfbf', purple: '#bf0040', teal: '#008080', violet: '#800080',
};
// pifont's \ding numbers that tables use for ticks and crosses.
const DINGS: Record<string, string> = { '51': '✓', '52': '✔', '55': '✗', '56': '✘', '108': '●', '72': '★' };

// A TeX length as CSS: pt, em, ex, mm, cm, in, bp, sp (or null).
function cssLength(t: string): string | null {
  const m = /^\s*(-?\d*\.?\d+)\s*(pt|em|ex|mm|cm|in|bp|pc|px)\s*$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]);
  // A TeX point is 1/72.27 in; CSS's pt is 1/72.
  return m[2] === 'pt' ? `${+(n * (72 / 72.27)).toFixed(3)}pt` : m[2] === 'bp' ? `${n}pt` : `${n}${m[2]}`;
}

class Stop extends Error {}
const stop = (): never => {
  throw new Stop();
};

// What the cell's LaTeX prints, or null.
export function printed(latex: string, macros: Macros = new Map()): Printed[] | null {
  const src = expandMacros(latex, macros);
  if (src === null) return null;
  try {
    return tidy(sequence(src.trim()));
  } catch (e) {
    if (e instanceof Stop) return null;
    throw e;
  }
}

// Joined text runs; a space at either end of a line dropped.
function tidy(list: Printed[]): Printed[] {
  const out: Printed[] = [];
  for (const p of list) {
    const last = out[out.length - 1];
    if (typeof p === 'string' && typeof last === 'string') out[out.length - 1] = last + p;
    else if (p !== '') out.push(p);
  }
  return out;
}

// A run of text-mode LaTeX: everything until its end.
function sequence(s: string): Printed[] {
  const out: Printed[] = [];
  let i = 0;
  const text = (t: string) => out.push(t);
  while (i < s.length) {
    const c = s[i];
    if (c === '{') {
      const end = braceEnd(s, i);
      if (end < 0) stop();
      out.push(...sequence(s.slice(i + 1, end)));
      i = end + 1;
    } else if (c === '}' || c === '%' || c === '&' || c === '#' || c === '^' || c === '_') stop();
    else if (c === '$') {
      if (s[i + 1] === '$') stop();
      const end = mathEnd(s, i + 1, '$');
      out.push({ math: s.slice(i + 1, end) });
      i = end + 1;
    } else if (/\s/.test(c)) {
      while (i < s.length && /\s/.test(s[i])) i++;
      text(' ');
    } else if (c === '~') {
      text(' ');
      i++;
    } else if (c === '`') {
      text(s[i + 1] === '`' ? '“' : '‘');
      i += s[i + 1] === '`' ? 2 : 1;
    } else if (c === "'") {
      text(s[i + 1] === "'" ? '”' : '’');
      i += s[i + 1] === "'" ? 2 : 1;
    } else if (c === '-') {
      const n = s.startsWith('---', i) ? 3 : s.startsWith('--', i) ? 2 : 1;
      text(n === 3 ? '—' : n === 2 ? '–' : '-');
      i += n;
    } else if (c === '\\') {
      const r = command(s, i);
      // A declaration (\bfseries, \small, \color{red}) styles the rest of
      // its group.
      if ('declare' in r) {
        const rest = sequence(s.slice(r.next));
        out.push(r.declare(rest));
        return out;
      }
      out.push(...r.out);
      i = r.next;
    } else {
      text(c);
      i++;
    }
  }
  return out;
}

// Where math started at `from` ends (its closing $ or \)).
function mathEnd(s: string, from: number, close: '$' | '\\)'): number {
  let depth = 0;
  for (let j = from; j < s.length; j++) {
    if (close === '\\)' && depth === 0 && s.startsWith('\\)', j)) return j;
    if (s[j] === '\\') j++;
    else if (s[j] === '{') depth++;
    else if (s[j] === '}') depth--;
    else if (close === '$' && s[j] === '$' && depth === 0) return j;
  }
  return stop();
}

type Done = { out: Printed[]; next: number } | { declare: (rest: Printed[]) => Printed; next: number };

// The command at `i` (a backslash), what it prints and where it ends.
function command(s: string, i: number): Done {
  const m = /^\\([A-Za-z]+\*?|.)/.exec(s.slice(i));
  // A lone backslash at the end: a control space whose space was trimmed.
  if (!m) return i === s.length - 1 ? { out: [' '], next: i + 1 } : stop();
  let name = m[1];
  let next = i + m[0].length;
  const star = name.endsWith('*') && name.length > 1;
  if (star) name = name.slice(0, -1);
  const letters = /^[A-Za-z]/.test(name);
  // A command named by letters eats the spaces after it.
  if (letters) while (s[next] === ' ' || s[next] === '\n' || s[next] === '\t') next++;
  const arg = () => {
    const a = argAt(s, next);
    if (!a) stop();
    next = a!.next;
    return a!.text;
  };
  const opt = () => {
    const o = optAt(s, next);
    if (o) next = o.next;
    return o?.text ?? null;
  };
  const done = (...out: Printed[]): Done => ({ out, next });

  if (!letters) {
    if ('&%$#_{}'.includes(name)) return done(name);
    if (name in SPACES) return done({ space: `${+SPACES[name].toFixed(4)}em` });
    if (name === ' ') return done(' ');
    if (name === '/' || name === '-' || name === '@') return done();
    if (name === '(') {
      const end = mathEnd(s, next, '\\)');
      return { out: [{ math: s.slice(next, end) }], next: end + 2 };
    }
    if (name === '\\') {
      opt();
      return done({ br: true });
    }
    if (name in ACCENTS) return done(accented(name, arg()));
    return stop();
  }
  if (name in ACCENTS && 'uvHckrdb'.includes(name)) return done(accented(name, arg()));
  if (name in WORDS) return done(WORDS[name]);
  if (name in SPACES) return done({ space: `${+SPACES[name].toFixed(4)}em` });
  if (name in STYLED) return done({ style: STYLED[name], children: sequence(arg()) });
  if (name in DECLARED) return { declare: (rest) => ({ style: DECLARED[name], children: rest }), next };
  if (SIZES.has(name)) return { declare: (rest) => ({ size: name as Size, children: rest }), next };
  if (SILENT.has(name)) return done();
  if (SILENT_ARG.has(name)) {
    arg();
    return done();
  }
  if (name === 'newline' || name === 'linebreak') {
    opt();
    return done({ br: true });
  }
  if (name === 'mbox' || name === 'hbox' || name === 'text' || name === 'textnormal') return done(...sequence(arg()));
  if (name === 'makebox') {
    opt();
    opt();
    return done(...sequence(arg()));
  }
  if (name === 'parbox') {
    opt();
    opt();
    opt();
    arg();
    return done(...sequence(arg()));
  }
  if (name === 'raisebox') {
    arg();
    opt();
    opt();
    return done(...sequence(arg()));
  }
  if (name === 'ensuremath') return done({ math: arg() });
  if (name === 'phantom' || name === 'hphantom') return done({ phantom: sequence(arg()) });
  if (name === 'llap' || name === 'rlap' || name === 'clap') return done({ lap: name[0] as 'l' | 'r' | 'c', children: sequence(arg()) });
  if (name === 'hspace') {
    const len = cssLength(arg());
    return len ? done({ space: len }) : stop();
  }
  if (name === 'rule') {
    const raise = opt();
    const width = cssLength(arg());
    const height = cssLength(arg());
    const lift = raise === null ? '0' : cssLength(raise);
    return width && height && lift ? done({ rule: { width, height, raise: lift } }) : stop();
  }
  if (name === 'textcolor') {
    if (opt() !== null) stop();
    const color = COLORS[arg().trim()];
    return color ? done({ color, children: sequence(arg()) }) : stop();
  }
  if (name === 'color') {
    if (opt() !== null) stop();
    const color = COLORS[arg().trim()];
    return color ? { declare: (rest) => ({ color, children: rest }), next } : stop();
  }
  if (name === 'url' || name === 'path') return done({ style: 'tt', children: [arg()] });
  if (name === 'href') {
    arg();
    return done(...sequence(arg()));
  }
  if (name === 'footnotemark') {
    const n = opt();
    return n === null ? stop() : done({ style: 'sup', children: [n] });
  }
  if (name === 'texorpdfstring') {
    const shown = sequence(arg());
    arg();
    return done(...shown);
  }
  if (name === 'tnote') return done({ style: 'sup', children: sequence(arg()) });
  if (name === 'ding') {
    const d = DINGS[arg().trim()];
    return d ? done(d) : stop();
  }
  if (REFS.test(name)) {
    if (opt() !== null && name.startsWith('cite')) opt();
    return done({ ref: name, key: arg().trim() });
  }
  if (name === 'shortstack') {
    const pos = opt() ?? 'c';
    return done({ lines: lines(arg()), align: hAlign(pos), valign: 'b' });
  }
  if (name === 'makecell') {
    const pos = opt() ?? 'c';
    return done({ lines: lines(arg()), align: hAlign(pos), valign: /t/.test(pos) ? 't' : /b/.test(pos) ? 'b' : 'c' });
  }
  if (name === 'begin') {
    const env = arg();
    return environment(s, next, env);
  }
  const si = siunitx(name, arg, opt);
  if (si) return done(...si);
  return stop();
}

const hAlign = (pos: string): 'l' | 'c' | 'r' => (/l/.test(pos) ? 'l' : /r/.test(pos) ? 'r' : 'c');

export function accented(accent: string, base: string): string {
  // An accent over a dotless i or j is the letter accented: \'\i is í.
  const letter = base === '\\i' ? 'i' : base === '\\j' ? 'j' : base.trim();
  if ([...letter].length !== 1) stop();
  return (letter + ACCENTS[accent]).normalize('NFC');
}

// What a piece of LaTeX prints as plain characters ('' when nothing, or when
// it can't be worked out), math as its LaTeX.
export function printedText(latex: string, macros?: Macros): string {
  const flat = (list: Printed[]): string =>
    list.map((p) => (typeof p === 'string' ? p : 'math' in p ? p.math : 'lines' in p ? p.lines.map(flat).join(' ') : 'children' in p ? flat(p.children) : 'space' in p || 'br' in p ? ' ' : '')).join('');
  return flat(printed(latex, macros) ?? []);
}

// Lines split at \\ outside braces, each printed.
function lines(s: string): Printed[][] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let j = 0; j < s.length; j++) {
    if (s[j] === '{') depth++;
    else if (s[j] === '}') depth--;
    else if (s[j] === '\\' && s[j + 1] === '\\' && depth === 0) {
      parts.push(s.slice(start, j));
      j += 2;
      const o = optAt(s, j);
      if (o) j = o.next;
      if (s[j] === '*') j++;
      start = j;
      j--;
    } else if (s[j] === '\\') j++;
  }
  parts.push(s.slice(start));
  return parts.map((p) => tidy(sequence(p.trim())));
}

// \begin{tabular}[pos]{one column}…\end{tabular}: lines stacked.
function environment(s: string, next: number, env: string): Done {
  if (env === 'minipage') {
    // A paragraph of its own as wide as its cell, as Pandoc writes a header's.
    let at = next;
    for (let o = optAt(s, at); o; o = optAt(s, at)) at = o.next;
    const width = argAt(s, at);
    const end = s.indexOf('\\end{minipage}', at);
    if (!width || !/^\\(?:linewidth|hsize)$/.test(width.text) || end < 0) return stop();
    const body = s.slice(width.next, end);
    if (/\\\\|\\begin|\n\s*\n/.test(body)) return stop();
    return { out: sequence(body.trim()), next: end + '\\end{minipage}'.length };
  }
  if (env !== 'tabular') return stop();
  const pos = optAt(s, next);
  if (pos) next = pos.next;
  const spec = argAt(s, next);
  if (!spec) return stop();
  next = spec!.next;
  const cols = spec!.text.replace(/@\{[^{}]*\}|\|/g, '').replace(/\s/g, '');
  if (!/^[lcr]$/.test(cols)) stop();
  const end = s.indexOf('\\end{tabular}', next);
  if (end < 0 || s.slice(next, end).includes('\\begin{tabular}')) stop();
  const body = s.slice(next, end).replace(/\\\\\s*$/, '');
  if (/(^|[^\\])&|\\hline|\\cline/.test(body)) stop();
  return { out: [{ lines: lines(body), align: cols as 'l' | 'c' | 'r', valign: pos?.text.includes('t') ? 't' : pos?.text.includes('b') ? 'b' : 'c' }], next: end + '\\end{tabular}'.length };
}

// ---- siunitx ---------------------------------------------------------------------

const PREFIXES: Record<string, string> = {
  yocto: 'y', zepto: 'z', atto: 'a', femto: 'f', pico: 'p', nano: 'n', micro: 'µ', milli: 'm', centi: 'c', deci: 'd', deca: 'da', deka: 'da',
  hecto: 'h', kilo: 'k', mega: 'M', giga: 'G', tera: 'T', peta: 'P', exa: 'E', zetta: 'Z', yotta: 'Y', kibi: 'Ki', mebi: 'Mi', gibi: 'Gi', tebi: 'Ti',
};
const UNITS: Record<string, string> = {
  ampere: 'A', candela: 'cd', kelvin: 'K', kilogram: 'kg', gram: 'g', metre: 'm', meter: 'm', mole: 'mol', second: 's', becquerel: 'Bq',
  degreeCelsius: '°C', celsius: '°C', coulomb: 'C', farad: 'F', gray: 'Gy', hertz: 'Hz', henry: 'H', joule: 'J', katal: 'kat', lumen: 'lm',
  lux: 'lx', newton: 'N', ohm: 'Ω', pascal: 'Pa', radian: 'rad', siemens: 'S', sievert: 'Sv', steradian: 'sr', tesla: 'T', volt: 'V',
  watt: 'W', weber: 'Wb', astronomicalunit: 'au', bel: 'B', decibel: 'dB', dalton: 'Da', day: 'd', electronvolt: 'eV', hectare: 'ha',
  hour: 'h', litre: 'L', liter: 'L', minute: 'min', neper: 'Np', tonne: 't', arcminute: '′', arcsecond: '″', degree: '°', percent: '%',
  angstrom: 'Å', bar: 'bar', barn: 'b', byte: 'B', bit: 'bit', atomicmassunit: 'u', mmHg: 'mmHg', knot: 'kn', gauss: 'G', parsec: 'pc', lightyear: 'ly',
};
// siunitx's short names (\GHz, \ns), all it defines (v3, TeX Live 2026): each
// prints as its own name, with µ for u, L for l and Ω for ohm (checked in a PDF).
const SHORT = new Set(
  ('A pA nA uA mA kA Hz mHz kHz MHz GHz THz mol fmol pmol nmol umol mmol kmol V pV nV uV mV kV hl l ml ul hL L mL uL fg pg ng ug mg g kg ' +
    'W nW uW mW kW MW GW J uJ mJ kJ eV meV keV MeV GeV TeV kWh m pm nm um mm cm dm km K dB F fF pF nF uF mF H fH pH nH uH mH C nC uC mC ' +
    'T uT mT N mN kN MN Pa kPa MPa GPa mohm kohm Mohm s as fs ps ns us ms').split(' '),
);
// Units printed straight after the number, with no space (siunitx's own rule).
const CLOSE = new Set(['°', '′', '″']);

const sup = (n: string): Printed => ({ style: 'sup', children: [n.replace(/^-/, '−')] });

// A unit list (\micro\second, \metre\per\second\squared, kW.cm^{-2}), upright.
function units(u: string): Printed[] {
  const out: Printed[] = [];
  let i = 0;
  let prefix = '';
  let nextPower: string | null = null;
  let per = false;
  const put = (...symbol: Printed[]) => {
    if (out.length && !CLOSE.has(String(symbol[0]))) out.push({ space: '0.1667em' });
    out.push(...(prefix ? [prefix] : []), ...symbol);
    const p = per ? `-${nextPower ?? '1'}` : nextPower;
    if (p) out.push(sup(p));
    prefix = '';
    nextPower = null;
    per = false;
  };
  const power = (p: string) => {
    const last = out[out.length - 1];
    if (last === undefined) stop();
    if (typeof last === 'object' && 'style' in last && last.style === 'sup') out[out.length - 1] = sup(String(Number((last.children[0] as string).replace('−', '-')) * Number(p)));
    else out.push(sup(p));
  };
  while (i < u.length) {
    const c = u[i];
    if (c === '\\') {
      const m = /^\\([A-Za-z]+)/.exec(u.slice(i));
      if (!m) stop();
      const name = m![1];
      i += m![0].length;
      const arg = () => {
        const a = argAt(u, i);
        if (!a) stop();
        i = a!.next;
        return a!.text.trim();
      };
      if (name in PREFIXES) prefix += PREFIXES[name];
      else if (name in UNITS) put(UNITS[name]);
      else if (SHORT.has(name)) put(name.replace(/^([hmu]?)l$/, '$1L').replace(/^u/, 'µ').replace('ohm', 'Ω'));
      else if (name === 'per') per = true;
      else if (name === 'square') nextPower = '2';
      else if (name === 'cubic') nextPower = '3';
      else if (name === 'raiseto') nextPower = arg();
      else if (name === 'squared') power('2');
      else if (name === 'cubed') power('3');
      else if (name === 'tothe') power(arg());
      else if (name === 'micro' || name === 'mu') prefix += 'µ';
      else if (name === 'unitsymbol') put(...sequence(arg())); // the paper's own (macrosOf)
      else stop();
    } else if (c === '.' || c === '~' || c === ' ') {
      i++;
      if (out.length && c !== ' ') out.push({ space: '0.1667em' });
      else if (c === ' ' && out.length && typeof out[out.length - 1] === 'string') out.push(' ');
    } else if (c === '^' || c === '_') {
      i++;
      const a = argAt(u, i);
      if (!a) stop();
      i = a!.next;
      out.push(c === '^' ? sup(a!.text.trim()) : { style: 'sub', children: [a!.text.trim()] });
    } else if (/[A-Za-z0-9/()%°Ω-]/.test(c)) {
      out.push(c);
      i++;
    } else if (c === '{' || c === '}') i++;
    else stop();
  }
  return out.length ? [{ style: 'upright', children: tidy(out) }] : [];
}

// A number as siunitx prints it: digits in threes when there are five or
// more, a minus sign, × 10 to the exponent, an uncertainty.
function siNumber(n: string): Printed[] {
  const s = n.replace(/\s+/g, '').replace(/\\pm/g, '+-');
  const m = /^(<|>|<=|>=|\\approx|\\sim)?([+-])?(\d*)(?:[.,](\d*))?(\(\d+\))?(?:\+-(\d*(?:[.,]\d+)?))?(?:[eEdD]([+-]?\d+))?$/.exec(s);
  if (!m || (!m[3] && !m[4] && !m[7])) return stop();
  const out: Printed[] = [];
  const group = (digits: string, fromLeft: boolean): Printed[] => {
    if (digits.length < 5) return [digits];
    const parts: string[] = [];
    if (fromLeft) for (let k = 0; k < digits.length; k += 3) parts.push(digits.slice(k, k + 3));
    else for (let k = digits.length; k > 0; k -= 3) parts.unshift(digits.slice(Math.max(0, k - 3), k));
    return parts.flatMap((p, k) => (k ? [{ space: '0.1667em' }, p] : [p]));
  };
  if (m[1]) out.push({ '<': '<', '>': '>', '<=': '≤', '>=': '≥', '\\approx': '≈', '\\sim': '∼' }[m[1]]!, { space: '0.2222em' });
  if (m[2]) out.push(m[2] === '-' ? '−' : '+');
  const mantissa = m[3] || m[4] !== undefined;
  if (mantissa) {
    out.push(...group(m[3] || '0', false));
    if (m[4]) out.push('.', ...group(m[4], true));
    if (m[5]) out.push(m[5]);
    // An uncertainty after ± is printed in brackets, in units of the
    // value's last digit, as siunitx does: 1.2+-0.3 is 1.2(3).
    if (m[6]) {
      const places = (m[4] ?? '').length;
      const [whole, frac = ''] = m[6].replace(',', '.').split('.');
      const digits = frac.length <= places ? String(Number(whole + frac.padEnd(places, '0'))) : null;
      out.push(...(digits === null ? [{ space: '0.2222em' }, '±', { space: '0.2222em' }, m[6].replace(',', '.')] : [`(${digits})`]));
    }
  }
  if (m[7]) {
    if (mantissa) out.push({ space: '0.2222em' }, '×', { space: '0.2222em' });
    out.push('10', sup(m[7].replace(/^\+/, '')));
  }
  return tidy(out);
}

// siunitx's commands, or null for another command.
function siunitx(name: string, arg: () => string, opt: () => string | null): Printed[] | null {
  const between = (unit: Printed[]): Printed[] => {
    const first = unit[0];
    const close = first && typeof first === 'object' && 'children' in first && typeof first.children[0] === 'string' && CLOSE.has(first.children[0][0]);
    return unit.length ? [...(close ? [] : [{ space: '0.1667em' } as Printed]), ...unit] : [];
  };
  if (name === 'num') {
    opt();
    return siNumber(arg());
  }
  if (name === 'si' || name === 'unit') {
    opt();
    return units(arg());
  }
  if (name === 'SI' || name === 'qty') {
    opt();
    const n = siNumber(arg());
    const pre = name === 'SI' ? opt() : null;
    const u = units(arg());
    return [...(pre ? [...units(pre), { space: '0.1667em' } as Printed] : []), ...n, ...between(u)];
  }
  if (name === 'SIrange' || name === 'qtyrange' || name === 'numrange') {
    opt();
    const a = siNumber(arg());
    const b = siNumber(arg());
    const u = name === 'numrange' ? [] : units(arg());
    return [...a, ...between(u), ' to ', ...b, ...between(u)];
  }
  if (name === 'ang') {
    opt();
    const parts = arg().split(';');
    if (parts.length > 3) stop();
    return parts.flatMap((p, k) => (p.trim() ? [...siNumber(p), ['°', '′', '″'][k]] : []));
  }
  return null;
}
