// A reference's LaTeX as the PDF prints it, near enough to read, as
// src/latex/bibtext.ts reads it: italics, bold and links drawn as such
// (docs/SPEC.md, "Citations").

import type { ReactNode } from 'react';
import { bibPieces } from '../latex/bibtext.ts';
import type { BibPiece } from '../latex/bibtext.ts';

function nodes(pieces: BibPiece[]): ReactNode[] {
  return pieces.map((p, i) => {
    if (typeof p === 'string') return p;
    if (p.style === 'italic') return <em key={i}>{nodes(p.children)}</em>;
    if (p.style === 'bold') return <strong key={i}>{nodes(p.children)}</strong>;
    return (
      <span key={i} className="bib-url">
        {nodes(p.children)}
      </span>
    );
  });
}

export function BibText({ latex }: { latex: string }) {
  return <>{nodes(bibPieces(latex))}</>;
}
