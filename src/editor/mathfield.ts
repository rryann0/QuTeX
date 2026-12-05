// MathLive's <math-field>, set up for the app: it draws with the KaTeX fonts
// already loaded (so it loads no fonts of its own), plays no sounds, and has
// no on-screen keyboard or menu.

import { MathfieldElement } from 'mathlive';
import { tidyLatex } from './mathText.ts';

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;
MathfieldElement.keypressSound = null;
MathfieldElement.plonkSound = null;

export function createMathField(latex: string, display: boolean): MathfieldElement {
  const mf = new MathfieldElement();
  mf.mathVirtualKeyboardPolicy = 'manual';
  mf.letterShapeStyle = 'tex';
  mf.defaultMode = 'math';
  mf.smartFence = false;
  mf.className = display ? 'mf mf-display' : 'mf mf-inline';
  mf.value = latex;
  return mf;
}

// Does MathLive take this LaTeX without errors (unknown commands and the
// like)? If not, the LaTeX is typed as text instead.
export function mathFieldTakes(mf: MathfieldElement): boolean {
  return mf.errors.length === 0;
}

// The field's LaTeX, written the way a person would: MathLive braces every
// superscript and subscript (x^{n}), and one letter or digit needs none.
export function fieldLatex(mf: MathfieldElement): string {
  return tidyLatex(mf.getValue('latex'));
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
      ready();
    } else if (++tries < 60) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}
