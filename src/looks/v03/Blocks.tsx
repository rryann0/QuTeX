// Round 1 of v0.3: the new blocks on the page, drawn from the raw LaTeX the
// sample holds for them (flag.ts). Each takes the circuit block's shape: its
// picture, "Figure n:" and the caption under it, and in Page a toolbar on the
// selected block with a settings panel under it.
//
// Histogram: TeX's pgfplots drawing, compiled on its own as a circuit's
// picture is. Figure: the image in figures/, drawn by pdf.js. Bloch sphere:
// the PDF Qiskit drew. References: BibTeX's printed entries, or the file's own
// thebibliography.

import { useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { NodeViewWrapper, useEditorState } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import {
  ChevronDown,
  ClipboardPaste,
  Copy,
  FileDown,
  FileUp,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Replace,
  SlidersHorizontal,
  TriangleAlert,
} from 'lucide-react';
import { CircuitContext } from '../../editor/views/circuitContext.ts';
import { selectBlock } from '../../editor/views/blockView.ts';
import { numbersKey } from '../../editor/plugins.ts';
import { CodeBox } from '../../view/CodeBox.tsx';
import { V03, hasScene, lookKind } from './flag.ts';
import type { LookKind } from './flag.ts';
import { BibText, Field, InlineText, PdfPicture, Select, blochPicture, figureParts, placementWords, useFile, useRound } from './parts.tsx';
import type { RoundData } from './parts.tsx';
import { setLook, useLook } from './store.ts';
import { BlochState } from './Bloch.tsx';
import { cites, writtenNumbers } from './cites.ts';

const SCALE = 1.5; // CSS pixels per TeX point, as the circuit's picture
const LINEWIDTH = 360; // \linewidth of an 11pt article, in points

const labelsOf = (editor: Editor) => numbersKey.getState(editor.state)?.numbers.labels ?? new Map<string, string>();

// The circuit a histogram was run from, as the document has it now.
export function circuitQasm(editor: Editor, label: string): string | null {
  let qasm: string | null = null;
  editor.state.doc.forEach((n) => {
    if (n.type.name === 'circuit' && n.attrs.label === label) qasm = n.attrs.qasm as string;
  });
  return qasm;
}
export const sameCircuit = (a: string | null, b: string) => a !== null && a.trim() === b.trim();

function ToolButton({ icon, children, onClick, on, title }: { icon: ReactNode; children?: ReactNode; onClick?: () => void; on?: boolean; title?: string }) {
  return (
    <button type="button" tabIndex={0} className={on ? 'on' : undefined} title={title} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {icon} {children}
    </button>
  );
}
const SettingsButton = ({ open, onClick }: { open: boolean; onClick: () => void }) => (
  <button type="button" tabIndex={0} aria-expanded={open} title="Label, placement and more" onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
    <SlidersHorizontal size={14} aria-hidden /> Settings <ChevronDown size={13} aria-hidden />
  </button>
);

// ---- The block -------------------------------------------------------------------

export function LookBlock(props: ReactNodeViewProps) {
  const latex = props.node.attrs.latex as string;
  const kind = lookKind(latex)!;
  const current = props.decorations.some((d) => d.spec?.current);
  const ctx = useContext(CircuitContext);
  const tools = current && ctx?.layout === 'page';
  const select = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select, textarea, .look-settings, .look-entry-edit, .codebox')) return;
    e.preventDefault();
    selectBlock(props.editor.view, props.getPos());
  };
  const body: Record<LookKind, ReactNode> = {
    Histogram: <Histogram editor={props.editor} latex={latex} tools={tools} />,
    Figure: <ImageFigure editor={props.editor} latex={latex} tools={tools} />,
    'Bloch sphere': <BlochFigure editor={props.editor} latex={latex} tools={tools} />,
    References: <References latex={latex} tools={tools} current={current} />,
  };
  return (
    <NodeViewWrapper className="look-block" data-look-kind={kind} onMouseDown={select} contentEditable={false}>
      {body[kind]}
    </NodeViewWrapper>
  );
}

function Caption({ editor, latex, label }: { editor: Editor; latex: string; label: string }) {
  const labels = labelsOf(editor);
  return (
    <div className="fig-caption">
      <span className="fl">Figure {labels.get(label) ?? ''}:</span>
      <span className="caption-text">
        <InlineText latex={latex} labels={labels} cites={writtenNumbers(editor.state.doc) ?? cites} />
      </span>
    </div>
  );
}

// ---- Histogram ----------------------------------------------------------------------

// pgfplots on a page of its own, at the width it has in the paper.
const standalone = (tikz: string) =>
  `\\documentclass[border=2pt]{standalone}\n\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.18}\n\\begin{document}\n\\setlength{\\linewidth}{${LINEWIDTH}pt}%\n${tikz}\n\\end{document}\n`;

export function useTexPicture(text: string | null): Uint8Array | null {
  const ctx = useContext(CircuitContext);
  const [got, setGot] = useState<{ text: string; pdf: Uint8Array } | null>(null);
  useEffect(() => {
    if (!ctx || !text) return;
    let live = true;
    void ctx.pictures.get(text).then((p) => live && 'pdf' in p && setGot({ text, pdf: p.pdf }));
    return () => {
      live = false;
    };
  }, [ctx, text]);
  return got && got.text === text ? got.pdf : null;
}

export function countsOf(latex: string): [string, number][] {
  const m = /\\addplot coordinates \{([^}]*)\}/.exec(latex);
  return m ? [...m[1].matchAll(/\(([^,()]+),(\d+)\)/g)].map((c) => [c[1], Number(c[2])]) : [];
}

function Histogram({ editor, latex, tools }: { editor: Editor; latex: string; tools: boolean }) {
  const round = useRound();
  const parts = figureParts(latex);
  const pdf = useTexPicture(parts.tikz ? standalone(parts.tikz) : null);
  const [settings, setSettings] = useState(hasScene('settings'));
  const from = 'fig:grover-3q';
  // A node view draws again only when its own node changes: read the
  // circuit's QASM through the editor so a change there shows here.
  const qasm = useEditorState({ editor, selector: ({ editor: e }) => circuitQasm(e, from) });
  const stale = round && !sameCircuit(qasm, round.data.qasm);
  const labels = labelsOf(editor);
  const ctx = useContext(CircuitContext);
  return (
    <>
      {tools && (
        <div className="circuit-tools" contentEditable={false}>
          <div className="block-toolbar" role="toolbar" aria-label="Histogram block">
            {V03 === 'a' ? (
              <>
                <ToolButton icon={<Play size={14} aria-hidden />} title={`${round?.data.shots ?? 1000} shots, seed ${round?.data.seed ?? 1}`}>
                  Run again
                </ToolButton>
              </>
            ) : (
              <ToolButton icon={<Pencil size={14} aria-hidden />} onClick={() => ctx?.edit(circuitId(editor, from) ?? '')}>
                Open Figure {labels.get(from)} in the circuit editor
              </ToolButton>
            )}
            <span className="sep" />
            <ToolButton icon={<Copy size={14} aria-hidden />}>Copy as pgfplots</ToolButton>
            <ToolButton icon={<FileDown size={14} aria-hidden />}>Save as .tex figure</ToolButton>
            <span className="sep" />
            <SettingsButton open={settings} onClick={() => setSettings(!settings)} />
          </div>
          {settings && (
            <div className="circuit-settings look-settings" role="group" aria-label="Figure settings">
              <div className="field-row">
                <Field label="Label" value={parts.label} />
                <Select label="Placement" value={placementWords(parts.placement)} />
              </div>
              <div className="field-row">
                <Field label="Shots" value={String(round?.data.shots ?? 1000)} />
                <Field label="Seed" value={String(round?.data.seed ?? 1)} />
              </div>
              <div className="field-row">
                <Select label="Bars show" value="Counts" />
                <Select label="Outcomes written" value="q₂q₁q₀, as Qiskit prints them" />
              </div>
            </div>
          )}
        </div>
      )}
      {stale && (
        <div className="look-stale" contentEditable={false} role="status">
          <TriangleAlert size={15} aria-hidden />
          <span>
            Figure {labels.get(from)} changed after this run, so these counts are out of date.
          </span>
          <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(e) => e.preventDefault()}>
            <RefreshCw size={13} aria-hidden /> Run again
          </button>
        </div>
      )}
      <div className={stale ? 'fig-picture look-picture faded' : 'fig-picture look-picture'}>
        {pdf ? <PdfPicture pdf={pdf} scale={SCALE} label="Histogram of the simulated counts, drawn by TeX with pgfplots" /> : <div className="fig-note">Drawing the histogram…</div>}
      </div>
      <Caption editor={editor} latex={parts.caption} label={parts.label} />
    </>
  );
}

export function circuitId(editor: Editor, label: string): string | null {
  let id: string | null = null;
  editor.state.doc.forEach((n) => {
    if (n.type.name === 'circuit' && n.attrs.label === label) id = n.attrs.id as string;
  });
  return id;
}

// ---- Image figure ---------------------------------------------------------------------

const WIDTHS = [
  { value: 0.5, label: 'Half' },
  { value: 0.8, label: '80%' },
  { value: 1, label: 'Full' },
];

function ImageFigure({ editor, latex, tools }: { editor: Editor; latex: string; tools: boolean }) {
  const parts = figureParts(latex);
  const pdf = useFile(parts.file);
  const [settings, setSettings] = useState(hasScene('settings'));
  // Look B's drag, held part way for the picture: the width it would have.
  const dragging = V03 === 'b' && hasScene('drag');
  const width = dragging ? 0.65 : parts.width;
  return (
    <>
      {tools && (
        <div className="circuit-tools" contentEditable={false}>
          <div className="block-toolbar" role="toolbar" aria-label="Figure block">
            <ToolButton icon={<Replace size={14} aria-hidden />} title="Pick another image; it is copied into figures/">
              Replace…
            </ToolButton>
            {V03 === 'a' && (
              <>
                <span className="sep" />
                <span className="look-tb-label">Width</span>
                <div className="look-seg" role="radiogroup" aria-label="Width">
                  {WIDTHS.map((w) => (
                    <button key={w.label} type="button" tabIndex={0} role="radio" aria-checked={w.value === parts.width} onMouseDown={(e) => e.preventDefault()}>
                      {w.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            <span className="sep" />
            <SettingsButton open={settings} onClick={() => setSettings(!settings)} />
          </div>
          {settings && (
            <div className="circuit-settings look-settings" role="group" aria-label="Figure settings">
              <div className="field-row">
                <Field label="Label" value={parts.label} />
                <Select label="Placement" value={placementWords(parts.placement)} />
              </div>
              {V03 === 'a' && (
                <label className="field">
                  <span>Width: {Math.round(parts.width * 100)}% of the text width</span>
                  <input type="range" tabIndex={0} min={10} max={100} step={5} value={parts.width * 100} readOnly className="look-range" />
                </label>
              )}
              <div className="look-file">
                <span className="muted">File</span> <code>{parts.file}</code> <span className="muted">in the document’s folder</span>
              </div>
            </div>
          )}
        </div>
      )}
      <div className="fig-picture look-picture">
        <div className={tools && V03 === 'b' ? 'look-resize on' : 'look-resize'} style={{ width: width * LINEWIDTH * SCALE }}>
          {pdf ? <PdfPicture pdf={pdf} width={width * LINEWIDTH * SCALE} label="The image in figures/, drawn by pdf.js" /> : <div className="fig-note">Loading the image…</div>}
          {tools && V03 === 'b' && (
            <>
              {['nw', 'ne', 'sw', 'se', 'w', 'e'].map((h) => (
                <span key={h} className={`look-handle ${h}`} aria-hidden />
              ))}
              {dragging && (
                <span className="look-readout">
                  <b>{Math.round(width * 100)}%</b>
                  <br />
                  of the text width
                </span>
              )}
            </>
          )}
        </div>
      </div>
      <Caption editor={editor} latex={parts.caption} label={parts.label} />
    </>
  );
}

// ---- Bloch sphere -----------------------------------------------------------------------

function BlochFigure({ editor, latex, tools }: { editor: Editor; latex: string; tools: boolean }) {
  const parts = figureParts(latex);
  const look = useLook();
  const fromCircuit = hasScene('fromcircuit');
  const pdf = useFile(blochPicture(fromCircuit));
  const round = useRound();
  const [panel, setPanel] = useState<'state' | 'settings' | null>(hasScene('state') ? 'state' : hasScene('settings') ? 'settings' : null);
  const noPython = hasScene('nopython');
  return (
    <>
      {tools && (
        <div className="circuit-tools" contentEditable={false}>
          <div className="block-toolbar" role="toolbar" aria-label="Bloch sphere block">
            {V03 === 'a' ? (
              <ToolButton icon={<Pencil size={14} aria-hidden />} on={panel === 'state'} onClick={() => setPanel(panel === 'state' ? null : 'state')}>
                State
              </ToolButton>
            ) : (
              <ToolButton icon={<Pencil size={14} aria-hidden />} on={look.blochDock} onClick={() => setLook({ blochDock: !look.blochDock })}>
                Edit state
              </ToolButton>
            )}
            <span className="sep" />
            <SettingsButton open={panel === 'settings'} onClick={() => setPanel(panel === 'settings' ? null : 'settings')} />
          </div>
          {panel === 'state' && round && (
            <div className="circuit-settings look-settings wide" role="group" aria-label="The state">
              <BlochState data={round.data} fromCircuit={fromCircuit} />
            </div>
          )}
          {panel === 'settings' && (
            <div className="circuit-settings look-settings" role="group" aria-label="Figure settings">
              <div className="field-row">
                <Field label="Label" value={parts.label} />
                <Select label="Placement" value={placementWords(parts.placement)} />
              </div>
              <div className="field-row">
                <Select label="Drawn by" value="Qiskit 2.2.1" />
                <Select label="Size" value="45% of the text width" />
              </div>
            </div>
          )}
        </div>
      )}
      <div className="fig-picture look-picture">
        {noPython ? (
          <div className="look-nopython" role="note">
            <p className="look-np-h">Bloch spheres are drawn by Python, with Qiskit or QuTiP.</p>
            <p>QuTeX looked for a Python with either one and found none. Install one of them, then pick the Python here or in Settings.</p>
            <div className="insp-actions">
              <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(e) => e.preventDefault()}>
                Choose Python…
              </button>
              <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(e) => e.preventDefault()}>
                How to install Qiskit
              </button>
            </div>
            <p className="muted">The state is kept in the file, so the sphere is drawn once Python is found.</p>
          </div>
        ) : pdf ? (
          <PdfPicture pdf={pdf} width={parts.width * LINEWIDTH * SCALE} label="Bloch sphere drawn by Qiskit’s plot_bloch_vector" />
        ) : (
          <div className="fig-note">Drawing the sphere…</div>
        )}
      </div>
      <Caption editor={editor} latex={fromCircuit ? 'Qubit $q_0$ of Figure~\\ref{fig:grover-3q} before the measurements: entangled, so inside the sphere.' : parts.caption} label={parts.label} />
    </>
  );
}

// ---- References ----------------------------------------------------------------------------

export interface Entry {
  key: string;
  number: number;
  printed: string;
}

// The entries a References block shows: BibTeX's (from the .bib), or the
// file's own thebibliography.
export function entriesOf(latex: string, bib: { key: string; number: number; printed: string }[]): { source: 'bib' | 'thebibliography'; entries: Entry[] } {
  if (/\\bibliography\{/.test(latex)) return { source: 'bib', entries: bib };
  const items = [...latex.matchAll(/\\bibitem\{([^}]*)\}\s*([\s\S]*?)(?=\n\s*\n|\\end\{thebibliography\})/g)];
  return { source: 'thebibliography', entries: items.map((m, i) => ({ key: m[1], number: i + 1, printed: m[2].replace(/\s*\n\s*/g, ' ').trim() })) };
}

export function useBibSource(): Map<string, string> {
  const [got, setGot] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    if (!V03) return;
    void fetch('/scripts/looks/v0.3/round1/round1.bib')
      .then((r) => r.text())
      .then((t) => {
        const m = new Map<string, string>();
        for (const e of t.split(/\n(?=@)/)) {
          const key = /^@\w+\{([^,]+),/.exec(e.trim())?.[1];
          if (key) m.set(key, e.trim());
        }
        setGot(m);
      });
  }, []);
  return got ?? new Map();
}

function References({ latex, tools, current }: { latex: string; tools: boolean; current: boolean }) {
  const round = useRound();
  const look = useLook();
  const bibSource = useBibSource();
  if (!round) return null;
  const { source, entries } = entriesOf(latex, round.bib);
  const open = V03 === 'b' && current ? look.entry : null;
  return (
    <>
      {tools && (
        <div className="circuit-tools" contentEditable={false}>
          <div className="block-toolbar" role="toolbar" aria-label="References block">
            {V03 === 'a' ? (
              <ToolButton icon={<Pencil size={14} aria-hidden />} on={look.refs} onClick={() => setLook({ refs: !look.refs })}>
                Edit references
              </ToolButton>
            ) : (
              <>
                {source === 'bib' ? (
                  <>
                    <ToolButton icon={<ClipboardPaste size={14} aria-hidden />}>Paste BibTeX</ToolButton>
                    <ToolButton icon={<FileUp size={14} aria-hidden />}>Import .bib…</ToolButton>
                  </>
                ) : (
                  <ToolButton icon={<Plus size={14} aria-hidden />}>Add a reference</ToolButton>
                )}
              </>
            )}
            <span className="sep" />
            <span className="look-tb-note">{source === 'bib' ? `round1.bib, ${entries.length} references, BibTeX’s plain style` : `${entries.length} references written in this file`}</span>
          </div>
        </div>
      )}
      <div className="look-refs">
        <div className="look-refs-h">References</div>
        <ol>
          {entries.map((e) => (
            <li key={e.key} className={open === e.key ? 'open' : undefined}>
              <span className="look-refs-n">[{e.number}]</span>
              <div className="look-refs-body">
                <div
                  className="look-refs-text"
                  onMouseDown={(ev) => {
                    if (V03 !== 'b' || !current) return;
                    ev.preventDefault();
                    ev.stopPropagation();
                    setLook({ entry: look.entry === e.key ? null : e.key });
                  }}
                >
                  <BibText latex={e.printed} />
                </div>
                {open === e.key && (
                  <div className="look-entry-edit" contentEditable={false}>
                    {source === 'bib' ? (
                      <>
                        <div className="look-entry-h">
                          <span className="muted">In round1.bib as</span> <code>{e.key}</code>
                          <div className="spacer" />
                          <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(ev) => ev.preventDefault()}>
                            Remove
                          </button>
                        </div>
                        <CodeBox source={bibSource.get(e.key) ?? ''} label={`BibTeX for ${e.key}`} />
                      </>
                    ) : (
                      <>
                        <Field label="Key" value={e.key} mono />
                        <label className="field">
                          <span>Text, as LaTeX</span>
                          <textarea tabIndex={0} readOnly value={e.printed} rows={3} className="mono" />
                        </label>
                      </>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

export type { RoundData };
