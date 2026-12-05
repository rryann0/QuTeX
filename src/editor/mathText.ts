// Math as text: what the equation and inline math views do to LaTeX, kept
// apart from MathLive so it can be tested without a page.

// The rows of an equation are aligned (align, not equation) when its LaTeX
// has a & or a \\ outside braces and environments such as pmatrix.
export function needsAlign(latex: string): boolean {
  let depth = 0;
  for (let i = 0; i < latex.length; i++) {
    const c = latex[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (latex.startsWith('\\begin{', i)) depth++;
    else if (latex.startsWith('\\end{', i)) depth--;
    else if (c === '\\') {
      if (latex[i + 1] === '\\' && depth === 0) return true;
      i++;
    } else if (c === '&' && depth === 0) return true;
  }
  return false;
}

// MathLive braces every superscript and subscript (x^{n}); one letter or
// digit needs none, and a person wouldn't write them.
export const tidyLatex = (latex: string) => latex.replace(/([\^_])\{([A-Za-z0-9])\}/g, '$1$2');

// An align's rows in MathLive's aligned environment, and back.
export const wrapAlign = (latex: string) => `\\begin{aligned}${latex}\\end{aligned}`;
export function unwrapAlign(latex: string): string {
  const m = /^\s*\\begin\{aligned\}([\s\S]*)\\end\{aligned\}\s*$/.exec(latex);
  const inner = m ? m[1] : latex;
  // One row per line, as the app writes an align.
  return inner.replace(/\\\\\s*/g, '\\\\\n').trim();
}
