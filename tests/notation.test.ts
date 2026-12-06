// The notation helpers' rules (src/editor/notation.ts): what typing |psi>,
// <psi| and <a|b> turns into in text and in math, the empty ket the |ψ⟩ menu
// puts in MathLive, and the menu's states and gates.

import { describe, expect, it } from 'vitest';
import { GATES, STATES, braketInText, itemLatex, nameLatex, tidyKets, typedInMath, typedInText } from '../src/editor/notation.ts';
import { mathHtml } from '../src/editor/katex.ts';

describe('a name typed in a ket', () => {
  it.each([
    ['psi', '\\psi'],
    ['0', '0'],
    ['01', '01'],
    ['+', '+'],
    ['-', '-'],
    ['Phi+', '\\Phi^+'],
    ['Psi-', '\\Psi^-'],
    ['psi_1', '\\psi_1'],
    ['phi\'', "\\phi'"],
    ['up', 'up'],
    ['beta', '\\beta'],
    ['theta', '\\theta'],
    ['Alpha', 'Alpha'], // LaTeX has no \Alpha
    ['psia', 'psia'], // a longer word is not a letter's name
    ['\\psi', '\\psi'],
    ['x_{12}', 'x_{12}'],
  ])('%s is %s', (name, latex) => expect(nameLatex(name)).toBe(latex));

  it.each(['', 'a b', 'x}', '{x', '%', 'a&b', 'a$b', 'x\\', 'abcdefghijklmnopqrstuvwxyz'])('%j is not a name', (name) =>
    expect(nameLatex(name)).toBeNull(),
  );

  it('takes the space MathLive writes after a command, in math only', () => {
    expect(nameLatex('\\psi a', true)).toBe('\\psi a');
    expect(nameLatex('\\psi a')).toBeNull();
  });
});

describe('typing in text', () => {
  it('turns |psi> into a ket as the > is typed', () => {
    expect(typedInText('the state |psi', '>')).toEqual({ start: 10, latex: '\\ket{\\psi}' });
    expect(typedInText('|0', '>')).toEqual({ start: 0, latex: '\\ket{0}' });
    expect(typedInText('so |Phi+', '>')).toEqual({ start: 3, latex: '\\ket{\\Phi^+}' });
  });

  it('turns <psi| into a bra as the | is typed', () => {
    expect(typedInText('take <psi', '|')).toEqual({ start: 5, latex: '\\bra{\\psi}' });
  });

  it('leaves a | and a > far apart, or anything else, as typed', () => {
    expect(typedInText('a |b and c', '>')).toBeNull();
    expect(typedInText('x || y', '>')).toBeNull();
    expect(typedInText('a', '>')).toBeNull();
    expect(typedInText('|', '>')).toBeNull();
    expect(typedInText('<', '|')).toBeNull();
    expect(typedInText('a < b', '|')).toBeNull();
    expect(typedInText('|psi', 'x')).toBeNull();
    // An inline node (math) between the | and the cursor.
    expect(typedInText('|a￼b', '>')).toBeNull();
  });

  it('makes <a|b> one braket once the > is typed', () => {
    expect(braketInText('\\bra{a}', 'b')).toBe('\\braket{a|b}');
    expect(braketInText('\\bra{\\phi}', 'psi')).toBe('\\braket{\\phi|\\psi}');
    expect(braketInText('x\\bra{a}', 'b')).toBeNull();
    expect(braketInText('\\ket{a}', 'b')).toBeNull();
    expect(braketInText('\\bra{a}', 'b c')).toBeNull();
  });
});

describe('typing in math', () => {
  it('turns |psi> into a ket', () => {
    expect(typedInMath('x=|psi>', '>')).toEqual({ suffix: '|psi>', latex: '\\ket{\\psi}' });
    expect(typedInMath('|\\Phi+>', '>')).toEqual({ suffix: '|\\Phi+>', latex: '\\ket{\\Phi^+}' });
    expect(typedInMath('H|0\\gt', '>')).toEqual({ suffix: '|0\\gt', latex: '\\ket{0}' });
  });

  it('reads the arrow MathLive makes of -> as the minus it was', () => {
    expect(typedInMath('|\\to', '>')).toEqual({ suffix: '|\\to', latex: '\\ket{-}' });
    expect(typedInMath('|Phi\\to', '>')).toEqual({ suffix: '|Phi\\to', latex: '\\ket{\\Phi^-}' });
    expect(typedInMath('x\\to', '>')).toBeNull();
    expect(typedInMath('H\\mapsto', '>')).toEqual({ suffix: '\\mapsto', latex: '\\ket{-}' });
  });

  it('turns <psi| into a bra, and \\bra{a} followed by b> into a braket', () => {
    expect(typedInMath('x+<a|', '|')).toEqual({ suffix: '<a|', latex: '\\bra{a}' });
    expect(typedInMath('x+\\bra{a}b>', '>')).toEqual({ suffix: '\\bra{a}b>', latex: '\\braket{a|b}' });
    expect(typedInMath('\\bra{\\phi}psi>', '>')).toEqual({ suffix: '\\bra{\\phi}psi>', latex: '\\braket{\\phi|\\psi}' });
  });

  it('leaves absolute values, norms and comparisons alone', () => {
    expect(typedInMath('|x|>', '>')).toBeNull();
    expect(typedInMath('\\|x>', '>')).toBeNull();
    expect(typedInMath('a>', '>')).toBeNull();
    expect(typedInMath('|x|', '|')).toBeNull();
    expect(typedInMath('\\ket{\\psi}+<', '<')).toBeNull();
  });
});

describe('the empty ket from the menu', () => {
  it('is written as \\ket and \\bra once typed in', () => {
    expect(tidyKets('x=\\mathinner{|psi\\rangle}+1')).toBe('x=\\ket{\\psi}+1');
    expect(tidyKets('\\mathinner{|\\Phi+\\rangle}')).toBe('\\ket{\\Phi^+}');
    expect(tidyKets('\\mathinner{\\langle a|}\\mathinner{|{b}\\rangle}')).toBe('\\bra{a}\\ket{b}');
    expect(tidyKets('\\mathinner{|\\placeholder{}\\rangle}')).toBe('\\ket{}');
    expect(tidyKets('\\mathinner{|\\frac{1}{2}\\rangle}')).toBe('\\ket{\\frac{1}{2}}');
  });

  it('leaves other LaTeX as it is', () => {
    expect(tidyKets('\\mathinner{x}+\\ket{\\psi}')).toBe('\\mathinner{x}+\\ket{\\psi}');
    expect(tidyKets('a+b')).toBe('a+b');
  });
});

describe('the menu', () => {
  it('has the four basis states, the four Bell states and five gates', () => {
    expect(STATES.map((s) => s.shown)).toEqual(['\\ket{0}', '\\ket{1}', '\\ket{+}', '\\ket{-}', '\\ket{\\Phi^+}', '\\ket{\\Phi^-}', '\\ket{\\Psi^+}', '\\ket{\\Psi^-}']);
    expect(GATES.map((g) => g.shown)).toEqual(['H', 'X', 'Y', 'Z', '\\mathrm{CNOT}']);
  });

  it('puts in the definition, or the symbol alone', () => {
    const plus = STATES.find((s) => s.id === 'plus')!;
    expect(itemLatex(plus, false)).toBe('\\ket{+} = \\frac{1}{\\sqrt{2}}(\\ket{0} + \\ket{1})');
    expect(itemLatex(plus, true)).toBe('\\ket{+}');
    const h = GATES.find((g) => g.id === 'h')!;
    expect(itemLatex(h, false)).toBe('H = \\frac{1}{\\sqrt{2}}\\begin{pmatrix} 1 & 1 \\\\ 1 & -1 \\end{pmatrix}');
    expect(itemLatex(h, true)).toBe('\\frac{1}{\\sqrt{2}}\\begin{pmatrix} 1 & 1 \\\\ 1 & -1 \\end{pmatrix}');
  });

  it("each state's typed form gives its symbol", () => {
    for (const s of STATES) {
      const typed = s.typed!;
      expect(typedInText(typed.slice(0, -1), '>')?.latex, typed).toBe(s.alone);
    }
  });

  it('draws every item in KaTeX, as the menu and the page show it', () => {
    for (const item of [...STATES, ...GATES])
      for (const latex of [item.shown, item.definition, item.alone]) expect(mathHtml(latex, true), latex).not.toBeNull();
  });
});
