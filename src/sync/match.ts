// Finding a spot of the PDF in a block's text (v0.5 step 3). SyncTeX says
// which lines of the file a point came from, never which word, so the cursor
// goes to the word by matching the letters around the point, as the PDF
// prints them, against the block's own letters. Only letters and digits are
// compared, folded to lower case without accents, so spaces, punctuation,
// a word hyphenated at a line's end and the PDF's ligatures (ﬁ) don't
// matter; inline math matches as far as its letters do.

// A text's letters, each with where it came from (a position in the
// editor's document).
export interface Letters {
  text: string;
  at: number[];
}

const WORD = /[\p{L}\p{N}]/u;

// One character folded: "É" gives "e", "ﬁ" gives "fi"; '' for anything else.
export function fold(c: string): string {
  if (!WORD.test(c)) return '';
  return c
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

export const foldText = (text: string) => [...text].map(fold).join('');

// Adds `text`'s letters to `into`, each from `at(i)` for its index in text.
export function addLetters(into: Letters, text: string, at: (i: number) => number) {
  let i = 0;
  for (const c of text) {
    for (const f of fold(c)) {
      into.text += f;
      into.at.push(at(i));
    }
    i += c.length;
  }
}

// The letters of an inline formula's LaTeX that its print shows: commands
// (\frac, \sqrt, \alpha) left out, as the PDF prints them as symbols.
export const mathLetters = (latex: string) => latex.replace(/\\[a-zA-Z]+/g, ' ');

// Where the spot between `before` and `after` (the PDF's text either side
// of it) is in `hay`: an index into hay.text, or null when no piece of it is
// there. Long pieces are tried first, then shorter ones; among several
// places, the one nearest `near` (0 at the start of hay, 1 at its end).
export function findSpot(hay: Letters, before: string, after: string, near = 0.5): number | null {
  const b = foldText(before);
  const a = foldText(after);
  const want = near * hay.text.length;
  const nearest = (needle: string, offset: number): number | null => {
    if (!needle) return null;
    let best: number | null = null;
    for (let i = hay.text.indexOf(needle); i !== -1; i = hay.text.indexOf(needle, i + 1)) {
      const spot = i + offset;
      if (best === null || Math.abs(spot - want) < Math.abs(best - want)) best = spot;
    }
    return best;
  };
  for (const n of [24, 16, 12, 8, 6, 4]) {
    const left = b.slice(-n);
    const right = a.slice(0, n);
    if (left.length + right.length < 4) continue;
    const both = nearest(left + right, left.length);
    if (both !== null) return both;
  }
  // One side alone: what follows the spot, then what comes before it.
  for (const n of [12, 8, 5, 3]) {
    const right = a.length >= n ? nearest(a.slice(0, n), 0) : null;
    if (right !== null) return right;
    const left = b.length >= n ? nearest(b.slice(-n), n) : null;
    if (left !== null) return left;
  }
  return null;
}

// Whether a spot SyncTeX put at the start of a block that isn't a line of
// text (a displayed equation, a list) is the end of the block before
// (`prev`): TeX finishes a paragraph's last line once it reads what comes
// next, so the record gives a paragraph's last words alone on a line the
// next block's first line. It is, when the text from the spot on (`after`,
// three letters or more of it, or all of it when `prev` runs on before it:
// "it." alone after a line break) runs to the end of `prev` and the block
// given doesn't start with it. The index in prev.text of the spot, or null.
export function endOfBefore(prev: Letters, block: Letters, after: string): number | null {
  const a = foldText(after);
  if (a && a.length < 3 && prev.text.length > a.length && prev.text.endsWith(a)) return block.text.startsWith(a) ? null : prev.text.length - a.length;
  for (let k = Math.min(a.length, prev.text.length); k >= 3; k--) {
    const piece = a.slice(0, k);
    if (prev.text.endsWith(piece)) return block.text.startsWith(piece) ? null : prev.text.length - k;
  }
  return null;
}
