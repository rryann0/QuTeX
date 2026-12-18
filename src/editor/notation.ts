// The notation helpers (docs/SPEC.md, "Notation helpers"): what typing
// |psi>, <psi| and <a|b> turns into, in text and in math, and the |ψ⟩ menu's
// common states and gates. Kept apart from the editor and MathLive so it can
// be tested without a page.

// Greek letter names that LaTeX has as commands. A name typed in a ket
// becomes the letter: |psi> is \ket{\psi}.
const GREEK = new Set([
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'vartheta',
  'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi', 'varpi', 'rho', 'varrho', 'sigma', 'varsigma',
  'tau', 'upsilon', 'phi', 'varphi', 'chi', 'psi', 'omega',
  'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega',
]);

// What may stand between | and >: a short name such as psi, 0, 01, +, Phi+,
// psi_1 or \phi'. Text allows no spaces, so a | and a > far apart in a
// sentence don't turn into a ket; MathLive writes a space after a command.
const TEXT_NAME = /^[A-Za-z0-9+\-_^',\\{}]{1,24}$/;
const MATH_NAME = /^[A-Za-z0-9+\-_^',\\{} ]{1,40}$/;

function balanced(s: string): boolean {
  let depth = 0;
  for (const c of s) {
    if (c === '{') depth++;
    else if (c === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

// The LaTeX inside a ket for a typed name, or null when it isn't one. Greek
// letter names become the letter, and a + or - after a letter is raised, as
// the Bell states are written: Phi+ is \Phi^+.
export function nameLatex(name: string, inMath = false): string | null {
  const n = inMath ? name.trim() : name;
  if (!(inMath ? MATH_NAME : TEXT_NAME).test(n) || !balanced(n) || n.endsWith('\\')) return null;
  return n.replace(/\\?[A-Za-z]+/g, (w) => (w[0] !== '\\' && GREEK.has(w) ? `\\${w}` : w)).replace(/([A-Za-z}])([+-])$/, '$1^$2');
}

// The argument of a \bra{…} that ends `s`, with where the \bra starts, or
// null when `s` doesn't end with one.
function braAtEnd(s: string): { start: number; arg: string } | null {
  if (!s.endsWith('}')) return null;
  let depth = 0;
  for (let i = s.length - 1; i >= 0; i--) {
    if (s[i] === '}') depth++;
    else if (s[i] === '{' && --depth === 0) {
      const start = i - '\\bra'.length;
      return s.startsWith('\\bra', start) && !/[A-Za-z]/.test(s[start - 1] ?? '') ? { start, arg: s.slice(i + 1, -1) } : null;
    }
  }
  return null;
}

// ---- Typing in text -----------------------------------------------------------

// What a character typed in text turns into: `before` is the text before the
// cursor in its paragraph (an inline node such as math counts as one U+FFFC),
// `ch` the character typed. `start` is where in `before` the text it replaces
// begins; the typed character goes too.
export function typedInText(before: string, ch: string): { start: number; latex: string } | null {
  if (ch === '>') {
    const m = /(?:^|[^|])\|([^|<>\s]{1,24})$/.exec(before);
    const inner = m ? nameLatex(m[1]) : null;
    return inner === null ? null : { start: before.length - m![1].length - 1, latex: `\\ket{${inner}}` };
  }
  if (ch === '|') {
    const m = /<([^|<>\s]{1,24})$/.exec(before);
    const inner = m ? nameLatex(m[1]) : null;
    return inner === null ? null : { start: before.length - m![1].length - 1, latex: `\\bra{${inner}}` };
  }
  return null;
}

// <a|b> typed in text: <a| has already become \bra{a}, so a > typed after
// it and a name makes the two one \braket{a|b}. `math`: the inline math
// before the name; `name`: the text between it and the cursor.
export function braketInText(math: string, name: string): string | null {
  const bra = braAtEnd(math);
  const right = nameLatex(name);
  return bra && bra.start === 0 && right !== null ? `\\braket{${bra.arg}|${right}}` : null;
}

// ---- Typing in math (MathLive) ------------------------------------------------

// What a character typed in MathLive turns into: `before` is the field's
// LaTeX up to the caret, ending with the character typed. `suffix` is the end
// of `before` that is replaced.
export function typedInMath(before: string, ch: string): { suffix: string; latex: string } | null {
  if (ch === '>') {
    // MathLive writes a typed > as > (or \gt), and its shortcuts turn |-> into
    // \mapsto and -> into \to as they are typed: |-> and |Phi-> arrive as
    // \mapsto and |Phi\to.
    if (before.endsWith('\\mapsto')) return { suffix: '\\mapsto', latex: '\\ket{-}' };
    const end = before.endsWith('\\gt') ? 3 : before.endsWith('>') ? 1 : before.endsWith('\\to') ? 3 : 0;
    if (!end) return null;
    const minus = before.endsWith('\\to') ? '-' : '';
    const body = before.slice(0, -end);
    // <a|b>: the bra typed first (it is \bra{a} by now), then a name.
    const at = body.lastIndexOf('\\bra{');
    const close = at < 0 ? -1 : findClose(body, at + '\\bra'.length);
    const right = close < 0 ? null : nameLatex(body.slice(close + 1) + minus, true);
    if (right !== null) return { suffix: before.slice(at), latex: `\\braket{${body.slice(at + '\\bra{'.length, close).trim()}|${right}}` };
    const m = /(?:^|[^\\|])\|([^|]{0,40})$/.exec(body);
    const inner = m ? nameLatex(m[1] + minus, true) : null;
    return inner === null ? null : { suffix: before.slice(body.length - m![1].length - 1), latex: `\\ket{${inner}}` };
  }
  if (ch === '|') {
    const m = /(?:^|[^\\])(<|\\lt\s?)([^<|]{1,40})\|$/.exec(before);
    const inner = m ? nameLatex(m[2], true) : null;
    return inner === null ? null : { suffix: before.slice(before.length - m![2].length - m![1].length - 1), latex: `\\bra{${inner}}` };
  }
  return null;
}

// The index of the } closing the { at `open`, or -1.
function findClose(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return i;
    else if (s[i] === '\\') i++;
  }
  return -1;
}

// ---- Typing in a field of LaTeX (a theorem's note) ----------------------------

// The same in a field that holds LaTeX: `before` ends with the character
// typed, `after` is what follows it. |psi> becomes $\ket{\psi}$, or
// \ket{\psi} between dollars.
export function typedInLatex(before: string, after: string): { value: string; caret: number } | null {
  const ch = before.slice(-1);
  if (ch !== '>' && ch !== '|') return null;
  const head = before.slice(0, -1);
  let made: string | null = null;
  if ((head.match(/(?<!\\)\$/g)?.length ?? 0) % 2) {
    const hit = typedInMath(before, ch);
    if (hit) made = before.slice(0, before.length - hit.suffix.length) + hit.latex;
  } else {
    const hit = typedInText(head, ch);
    const bra = ch === '>' ? /\$([^$]*)\$([^$\s]+)$/.exec(head) : null;
    const braket = bra && braketInText(bra[1], bra[2]);
    if (hit) made = `${head.slice(0, hit.start)}$${hit.latex}$`;
    else if (braket) made = `${head.slice(0, bra.index)}$${braket}$`;
  }
  return made === null ? null : { value: made + after, caret: made.length };
}

// A field's text after a key, its kets written so; the caret goes after them.
export function withKets(input: HTMLInputElement, was: string): string {
  const at = input.selectionStart ?? input.value.length;
  const got = input.value.length === was.length + 1 ? typedInLatex(input.value.slice(0, at), input.value.slice(at)) : null;
  if (!got) return input.value;
  // Set here too, so React finds the field as it wants it and leaves the caret.
  input.value = got.value;
  input.setSelectionRange(got.caret, got.caret);
  return got.value;
}

// ---- The empty ket the menu puts in MathLive ----------------------------------

// MathLive keeps a \ket's LaTeX as it was read and drops what is typed inside
// it, so a ket in MathLive is one unit (mathfield.ts), and the menu's Ket and
// Bra put in what MathLive draws them as, which can be typed into. The
// field's LaTeX turns these back into \ket and \bra, the name as typed in a
// ket: \mathinner{|psi\rangle} is \ket{\psi}.
export const KET_SLOT = '\\mathinner{|{#?}\\rangle}';
export const BRA_SLOT = '\\mathinner{\\langle{#?}|}';

export function tidyKets(latex: string): string {
  let out = '';
  let i = 0;
  while (i < latex.length) {
    const at = latex.indexOf('\\mathinner{', i);
    if (at < 0) break;
    const close = findClose(latex, at + '\\mathinner'.length);
    if (close < 0) break;
    const body = latex.slice(at + '\\mathinner{'.length, close);
    let made: string | null = null;
    if (body.startsWith('|') && body.endsWith('\\rangle')) made = `\\ket{${slotName(body.slice(1, -'\\rangle'.length))}}`;
    else if (body.startsWith('\\langle') && body.endsWith('|')) made = `\\bra{${slotName(body.slice('\\langle'.length, -1))}}`;
    out += latex.slice(i, at) + (made ?? latex.slice(at, close + 1));
    i = close + 1;
  }
  return out + latex.slice(i);
}

function slotName(typed: string): string {
  const t = typed.replace(/\\placeholder(\[[^\]]*\])?\{\}/g, '').trim();
  const unbraced = /^\{([^{}]*)\}$/.exec(t)?.[1] ?? t;
  return nameLatex(unbraced, true) ?? unbraced;
}

// ---- The |ψ⟩ menu's states and gates ------------------------------------------

export interface MenuItem {
  id: string;
  label: string; // for a screen reader and the tooltip
  shown: string; // the LaTeX drawn on the menu's button
  definition: string; // what it puts in by default
  alone: string; // with Settings' "Put in the symbol alone"
  typed?: string; // what to type for the symbol alone
}

const half = (a: string, sign: '+' | '-', b: string) => `\\frac{1}{\\sqrt{2}}(\\ket{${a}} ${sign} \\ket{${b}})`;
const matrix = (rows: string[][]) => `\\begin{pmatrix} ${rows.map((r) => r.join(' & ')).join(' \\\\ ')} \\end{pmatrix}`;

function state(id: string, label: string, name: string, typed: string, written: string): MenuItem {
  return { id, label, shown: `\\ket{${name}}`, definition: `\\ket{${name}} = ${written}`, alone: `\\ket{${name}}`, typed };
}

function gate(id: string, label: string, name: string, m: string): MenuItem {
  return { id, label, shown: name, definition: `${name} = ${m}`, alone: m };
}

export const STATES: MenuItem[] = [
  state('0', 'Ket 0', '0', '|0>', matrix([['1'], ['0']])),
  state('1', 'Ket 1', '1', '|1>', matrix([['0'], ['1']])),
  state('plus', 'Plus state', '+', '|+>', half('0', '+', '1')),
  state('minus', 'Minus state', '-', '|->', half('0', '-', '1')),
  state('phi-plus', 'Bell state Phi plus', '\\Phi^+', '|Phi+>', half('00', '+', '11')),
  state('phi-minus', 'Bell state Phi minus', '\\Phi^-', '|Phi->', half('00', '-', '11')),
  state('psi-plus', 'Bell state Psi plus', '\\Psi^+', '|Psi+>', half('01', '+', '10')),
  state('psi-minus', 'Bell state Psi minus', '\\Psi^-', '|Psi->', half('01', '-', '10')),
];

export const GATES: MenuItem[] = [
  gate('h', 'Hadamard gate', 'H', `\\frac{1}{\\sqrt{2}}${matrix([['1', '1'], ['1', '-1']])}`),
  gate('x', 'Pauli X gate', 'X', matrix([['0', '1'], ['1', '0']])),
  gate('y', 'Pauli Y gate', 'Y', matrix([['0', '-i'], ['i', '0']])),
  gate('z', 'Pauli Z gate', 'Z', matrix([['1', '0'], ['0', '-1']])),
  gate('cnot', 'CNOT gate', '\\mathrm{CNOT}', matrix([['1', '0', '0', '0'], ['0', '1', '0', '0'], ['0', '0', '0', '1'], ['0', '0', '1', '0']])),
];

// What picking an item puts in, by Settings' "Put in the symbol alone".
export const itemLatex = (item: MenuItem, alone: boolean) => (alone ? item.alone : item.definition);

// Math left with nothing in it is removed when it closes: empty, or only the
// menu's empty ket or bra, untouched.
export const isEmptyMath = (latex: string) => /^\s*(\\(ket|bra)\{\s*\})?\s*$/.test(latex);
