// Round 1 of v0.3: what the looks share. The data is real and comes from
// scripts/looks/v0.3/round1/ (make_data.py ran Qiskit Aer, QuTiP and
// matplotlib; make_tex.ts ran BibTeX), fetched from the dev server.

import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { parseInline } from '../../latex/inline.ts';
import { PLACEMENTS } from '../../latex/circuit.ts';
import { mathHtml } from '../../editor/katex.ts';
import { pdfFromBytes } from '../../view/PdfView.tsx';

import { ROUND, V03 } from './flag.ts';

export { ROUND };

export interface RoundData {
  made_with: Record<string, string>;
  qasm: string;
  shots: number;
  seed: number;
  counts: Record<string, number>;
  probabilities: Record<string, number>;
  typed_state: { latex: string; bloch: number[] };
  from_circuit: { after: number; gate: string; qubit: number; bloch: number[]; length: number };
  steps: { after: number; gate: string; qubits: number[]; bloch: number[][] }[];
}
export interface BibEntry {
  key: string;
  number: number;
  printed: string; // as BibTeX's plain style prints it, LaTeX
}

let loaded: Promise<{ data: RoundData; bib: BibEntry[] }> | null = null;
const load = () =>
  (loaded ??= Promise.all([fetch(ROUND + 'data.json').then((r) => r.json()), fetch(ROUND + 'bib.json').then((r) => r.json())]).then(([data, bib]) => ({
    data: data as RoundData,
    bib: bib as BibEntry[],
  })));

export function useRound() {
  const [got, setGot] = useState<{ data: RoundData; bib: BibEntry[] } | null>(null);
  useEffect(() => {
    // Hooks run in the app's own views too (the circuit editor's Outcomes
    // column): without ?v03 nothing is fetched.
    if (!V03) return;
    let live = true;
    void load().then((r) => live && setGot(r));
    return () => {
      live = false;
    };
  }, []);
  return got;
}

const bytes = new Map<string, Promise<Uint8Array>>();
export const fileBytes = (name: string) => {
  let p = bytes.get(name);
  if (!p) bytes.set(name, (p = fetch(ROUND + name).then(async (r) => new Uint8Array(await r.arrayBuffer()))));
  return p;
};

// ---- Text -----------------------------------------------------------------------

// A caption or a paragraph's inline LaTeX, as the page shows it: math by
// KaTeX, \ref by the number LaTeX will print, \cite by its number or key.
export function InlineText({ latex, labels, cites }: { latex: string; labels: Map<string, string>; cites?: Map<string, number> }) {
  const nodes = parseInline(latex);
  if (!nodes) return <>{latex}</>;
  return (
    <>
      {nodes.map((n, i) => {
        let el: ReactNode;
        if (n.type === 'text') el = n.text;
        else if (n.type === 'math') el = <span className="m-static" dangerouslySetInnerHTML={{ __html: mathHtml(n.latex, false) ?? n.latex }} />;
        else {
          const num = n.command === 'cite' ? `[${cites?.get(n.key) ?? n.key}]` : (labels.get(n.key) ?? '??');
          el = <span className="ref" data-num={n.command === 'eqref' ? `(${num})` : num} />;
        }
        for (const m of n.marks) el = m === 'bold' ? <strong>{el}</strong> : <em>{el}</em>;
        return <Fragment key={i}>{el}</Fragment>;
      })}
    </>
  );
}

const SWAPS: [string, string][] = [
  ['{\\o}', 'ø'],
  ['\\&', '&'],
  ['---', '—'],
  ['--', '–'],
  ['``', '“'],
  ["''", '”'],
  ['\\ ', ' '],
  ['~', '\u00a0'],
];

// A bibliography entry's LaTeX as it prints: BibTeX's \newblock, {\em …},
// \emph{…}, ~, -- and quotes, {\o}, and braces kept to stop case changes.
export function BibText({ latex }: { latex: string }) {
  const out: ReactNode[] = [];
  let i = 0;
  let text = '';
  const flush = () => {
    if (text) out.push(text);
    text = '';
  };
  const group = (from: number): number => {
    let depth = 0;
    for (let j = from; j < latex.length; j++) {
      if (latex[j] === '{') depth++;
      else if (latex[j] === '}' && --depth === 0) return j;
    }
    return latex.length - 1;
  };
  while (i < latex.length) {
    const rest = latex.slice(i);
    let m: RegExpExecArray | null;
    if ((m = /^\{\\em\s+/.exec(rest)) || (m = /^\\emph\{/.exec(rest))) {
      const open = m[0].startsWith('{') ? i : i + m[0].length - 1;
      const close = group(open);
      flush();
      out.push(
        <em key={i}>
          <BibText latex={latex.slice(i + m[0].length, close)} />
        </em>,
      );
      i = close + 1;
    } else if ((m = /^\\newblock\s*/.exec(rest))) i += m[0].length;
    else {
      const swap = SWAPS.find(([from]) => rest.startsWith(from));
      if (swap) {
        text += swap[1];
        i += swap[0].length;
      } else {
        if (latex[i] !== '{' && latex[i] !== '}') text += latex[i];
        i++;
      }
    }
  }
  flush();
  return <>{out}</>;
}

// ---- Pictures ---------------------------------------------------------------------

// Page 1 of a PDF drawn by pdf.js, `width` CSS pixels wide (or at `scale`
// pixels per point). The same drawing the circuit block does.
export function PdfPicture({ pdf, width, scale, label }: { pdf: Uint8Array | null; width?: number; scale?: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    const task = pdfFromBytes(pdf.slice());
    void (async () => {
      const doc = await task.promise;
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const s = width ? width / base.width : (scale ?? 1.5);
      const viewport = page.getViewport({ scale: s * (window.devicePixelRatio || 1) });
      const off = document.createElement('canvas');
      off.width = Math.round(viewport.width);
      off.height = Math.round(viewport.height);
      await page.render({ canvas: off, viewport }).promise;
      const c = canvas.current;
      if (cancelled || !c) return;
      c.width = off.width;
      c.height = off.height;
      c.getContext('2d')!.drawImage(off, 0, 0);
      setSize({ w: base.width * s, h: base.height * s });
      c.dataset.rendered = 'yes';
    })().catch(() => {});
    return () => {
      cancelled = true;
      void task.promise.then(
        () => task.destroy(),
        () => {},
      );
    };
  }, [pdf, width, scale]);
  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={label}
      className="look-canvas"
      style={size ? { width: size.w, aspectRatio: `${size.w} / ${size.h}` } : { width: 0, height: 0 }}
    />
  );
}

export function useFile(name: string | null): Uint8Array | null {
  const [got, setGot] = useState<{ name: string; pdf: Uint8Array } | null>(null);
  useEffect(() => {
    if (!name) return;
    let live = true;
    void fileBytes(name).then((pdf) => live && setGot({ name, pdf }));
    return () => {
      live = false;
    };
  }, [name]);
  return got && got.name === name ? got.pdf : null;
}

// ---- Fields as the circuit's settings draw them (CircuitFields.tsx) -----------------

export function Field({ label, value, mono, wide }: { label: string; value: string; mono?: boolean; wide?: boolean }) {
  return (
    <label className="field" style={wide ? { flex: 2 } : undefined}>
      <span>{label}</span>
      <input type="text" tabIndex={0} readOnly value={value} className={mono ? 'mono' : undefined} spellCheck={false} />
    </label>
  );
}

export function Select({ label, value }: { label: string; value: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select tabIndex={0} value={value} onChange={() => {}}>
        <option>{value}</option>
      </select>
    </label>
  );
}

// The parts of a figure's LaTeX the looks read.
export function figureParts(latex: string) {
  const arg = (name: string) => {
    const at = latex.indexOf(`\\${name}{`);
    if (at < 0) return '';
    let depth = 0;
    for (let j = at + name.length + 1; j < latex.length; j++) {
      if (latex[j] === '{') depth++;
      else if (latex[j] === '}' && --depth === 0) return latex.slice(at + name.length + 2, j);
    }
    return '';
  };
  const graphics = /\\includegraphics(?:\[width=([\d.]+)\\linewidth\])?\{([^}]*)\}/.exec(latex);
  return {
    caption: arg('caption'),
    label: arg('label'),
    placement: /\\begin\{figure\}\[([^\]]*)\]/.exec(latex)?.[1] ?? null,
    width: graphics?.[1] ? Number(graphics[1]) : 1,
    file: graphics?.[2] ?? '',
    tikz: /\\begin\{tikzpicture\}[\s\S]*\\end\{tikzpicture\}/.exec(latex)?.[0] ?? '',
  };
}

// The placement as the circuit's Placement menu names it.
export const placementWords = (p: string | null): string => PLACEMENTS.find((o) => o.value === (p ?? 'ht'))?.label ?? p ?? '';

// A small number field in a toolbar or a row.
export function NumberBox({ label, value, width = 52 }: { label: string; value: string; width?: number }) {
  return (
    <label className="look-num">
      <span>{label}</span>
      <input type="text" tabIndex={0} readOnly value={value} style={{ width }} onMouseDown={(e) => e.stopPropagation()} />
    </label>
  );
}

// The Bloch sphere's picture: the typed state's, or q0's from the circuit when
// the state comes from there.
export const blochPicture = (fromCircuit: boolean) => (fromCircuit ? 'figures/bloch-circuit-qiskit.pdf' : 'figures/bloch.pdf');
