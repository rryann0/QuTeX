// MathLive's <math-field>, set up for the app: it draws with the KaTeX fonts
// already loaded (so it loads no fonts of its own), plays no sounds, and has
// no on-screen keyboard or menu. Kets and bras are one unit each, and typing
// |psi> or <psi| makes one (docs/SPEC.md, "Notation helpers").

import { MathfieldElement } from 'mathlive';
import { tidyLatex } from './mathText.ts';
import { tidyKets, typedInMath } from './notation.ts';

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;
MathfieldElement.keypressSound = null;
MathfieldElement.plonkSound = null;

// MathLive draws braket's commands by expanding them, lets the caret into
// the drawing and keeps the LaTeX as it was read, so what is typed inside a
// ket is shown but lost. Here each is one unit, like a letter: the arrow keys
// step over it and ⌫ deletes it. Its name is changed by typing it again, or
// in the equation's LaTeX.
const WHOLE_KETS = Object.fromEntries(
  (
    [
      ['ket', '\\mathinner{|{#1}\\rangle}'],
      ['bra', '\\mathinner{\\langle{#1}|}'],
      ['braket', '\\mathinner{\\langle{#1}\\rangle}'],
      ['Ket', '\\left|#1\\right\\rangle'],
      ['Bra', '\\left\\langle #1\\right|'],
      ['Braket', '\\left\\langle{#1}\\right\\rangle'],
    ] as const
  ).map(([name, def]) => [name, { def, args: 1, captureSelection: true, expand: false }]),
);

export function createMathField(latex: string, display: boolean): MathfieldElement {
  const mf = new MathfieldElement();
  mf.mathVirtualKeyboardPolicy = 'manual';
  mf.letterShapeStyle = 'tex';
  mf.defaultMode = 'math';
  mf.smartFence = false;
  mf.className = display ? 'mf mf-display' : 'mf mf-inline';
  mf.value = latex;
  firstLatex.set(mf, latex);
  return mf;
}

// The LaTeX a field was made with, read again once its macros are set.
const firstLatex = new WeakMap<MathfieldElement, string>();

// Does MathLive take this LaTeX without errors (unknown commands and the
// like)? If not, the LaTeX is typed as text instead.
export function mathFieldTakes(mf: MathfieldElement): boolean {
  return mf.errors.length === 0;
}

// The field's LaTeX, written the way a person would: MathLive braces every
// superscript and subscript (x^{n}), and one letter or digit needs none. A
// ket or bra put in from the |ψ⟩ menu is written as \ket or \bra.
export function fieldLatex(mf: MathfieldElement): string {
  return tidyKets(tidyLatex(mf.getValue('latex')));
}

// After MathLive's input event: a > typed after |psi makes \ket{\psi}, a |
// after <psi makes \bra{\psi}, and a > after \bra{a}b makes \braket{a|b}
// (notation.ts). Only a typed character counts (MathLive puts it in the
// event's data), so ⌘Z gives back what was typed and leaves it so.
export function typeNotation(mf: MathfieldElement, e: Event): void {
  // A > that finishes one of MathLive's shortcuts (|-> is \mapsto, -> is
  // \to) comes with no character, only "insertText" (WebKit drops the
  // event's inputType, and MathLive puts it in data instead).
  const data = (e as InputEvent).data;
  const arrow = (data === 'insertText' || data === '\\mapsto' || data === '\\to') && /\\(mapsto|to)$/.test(mf.getValue(0, mf.position, 'latex'));
  const ch = data === '|' || data === '>' ? data : arrow ? '>' : null;
  if (!ch) return;
  const pos = mf.position;
  const hit = typedInMath(mf.getValue(0, pos, 'latex'), ch);
  if (!hit) return;
  // The atoms before the caret written as that LaTeX: the widest run, so a
  // bra (several atoms in MathLive) goes whole.
  let k = 0;
  for (let i = 1; i <= pos; i++) {
    if (mf.getValue(pos - i, pos, 'latex') === hit.suffix) k = i;
    else if (k) break;
  }
  if (!k) return;
  mf.selection = { ranges: [[pos - k, pos]] };
  mf.insert(hit.latex, { insertionMode: 'replaceSelection', selectionMode: 'after', format: 'latex' });
}

// The caret at the start of the math. An align is one array in the field:
// typed before it, a character would leave the align, so its first cell.
export function toMathStart(mf: MathfieldElement): void {
  mf.position = 0;
  if (mf.getValue('latex').startsWith('\\begin{')) mf.executeCommand('moveToNextChar');
}

// Puts LaTeX in at the caret, as the |ψ⟩ menu does. `slot`: an empty ket
// or bra with the caret in it.
export function insertInField(mf: MathfieldElement, latex: string, slot = false): void {
  mf.insert(latex, { insertionMode: 'replaceSelection', selectionMode: slot ? 'placeholder' : 'after', format: 'latex' });
}

// Runs `ready` once the field is on the page: MathLive sets the field up when
// it is put on the page, and some of it (the menu) can't be changed before. A
// block's view is put on the page a moment after it is made. Returns a
// function that cancels it.
export function whenMounted(mf: MathfieldElement, ready: () => void): () => void {
  let frame = 0;
  let tries = 0;
  const step = () => {
    if (mf.isConnected) {
      mf.menuItems = [];
      // Like the menu, macros can only be set once the field is on the page;
      // the LaTeX is read again so its kets are whole.
      mf.macros = { ...mf.macros, ...WHOLE_KETS };
      mf.value = firstLatex.get(mf) ?? mf.value;
      ready();
    } else if (++tries < 60) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}
