// Reading \title{}, \author{} and \date{} from the preamble, for the title
// block. The Document panel (v0.1, step 5) edits them; here they are only read.

import { findToken, matchBrace } from './scan.ts';

// The argument of the first \name{...} in the preamble, or null when absent.
export function preambleArgument(preamble: string, name: string): string | null {
  let from = 0;
  for (;;) {
    const at = findToken(preamble, `\\${name}`, from);
    if (at === null) return null;
    let open = at + name.length + 1;
    while (preamble[open] === ' ' || preamble[open] === '\t') open++;
    if (/[A-Za-z]/.test(preamble[at + name.length + 1] ?? '') || preamble[open] !== '{') {
      from = at + 1; // a longer command, such as \titleformat
      continue;
    }
    const close = matchBrace(preamble, open);
    return close === null ? null : preamble.slice(open + 1, close);
  }
}

// What \today prints in LaTeX's default English: "December 5, 2026".
export function todayAsLatex(now = new Date()): string {
  return now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}
