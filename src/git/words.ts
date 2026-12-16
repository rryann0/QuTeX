// Git sync (v0.5 step 6): which words differ between two versions of a
// block changed on both sides, so each version can mark them. Words are
// split at spaces; inline math ($…$ or \(…\)) is one word.

export interface Word {
  text: string; // as compared
  from: number; // where it starts in the text it came from
  to: number;
}

// The words of a paragraph's LaTeX.
export function wordsOf(latex: string): Word[] {
  const out: Word[] = [];
  for (const m of latex.matchAll(/\$[^$]*\$|\\\(.*?\\\)|\S+/gs)) out.push({ text: m[0], from: m.index, to: m.index + m[0].length });
  return out;
}

// For each word of `a` and of `b`, whether it is kept in the other (the
// longest run in common, word by word).
export function sameWords(a: string[], b: string[]): { a: boolean[]; b: boolean[] } {
  const n = a.length;
  const m = b.length;
  const len: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const keptA = new Array<boolean>(n).fill(false);
  const keptB = new Array<boolean>(m).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      keptA[i++] = true;
      keptB[j++] = true;
    } else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  return { a: keptA, b: keptB };
}

// `latex` cut into runs of words kept or changed against `other`. `space`:
// whether a space comes before the run (the spaces between runs are left
// out of them, as what prints a run trims its ends).
export function runsAgainst(latex: string, other: string[]): { text: string; changed: boolean; space: boolean }[] {
  const words = wordsOf(latex);
  const kept = sameWords(
    words.map((w) => same(w.text)),
    other.map(same),
  ).a;
  const runs: { text: string; changed: boolean; space: boolean }[] = [];
  words.forEach((w, i) => {
    const changed = !kept[i];
    const last = runs[runs.length - 1];
    const gap = i === 0 ? '' : latex.slice(words[i - 1].to, w.from);
    if (last && last.changed === changed) last.text += gap + w.text;
    else runs.push({ text: w.text, changed, space: gap.length > 0 });
  });
  return runs;
}

// A word as compared: the editor keeps ’ where the LaTeX has ', and `` ''
// where it has “ ”.
export function same(word: string): string {
  return word.replace(/[\u2018\u2019]/g, "'").replace(/\u201c/g, '``').replace(/\u201d/g, "''");
}
