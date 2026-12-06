// A circuit block (docs/SPEC.md, "Circuit"; the approved mockups,
// mockups/src/Blocks.tsx): the circuit's picture, compiled by TeX on its own,
// then "Figure n:" and the caption, typed here like a paragraph. Selected in
// Page, it has a toolbar: Edit circuit, Copy as quantikz, Save as .tex
// figure, and Settings, which opens Label, Placement and Full width under it
// (decision of 2026-12-05). In Three panes those are in the right pane. A
// double click on the picture also opens the circuit editor.

import { useContext, useEffect, useRef, useState } from 'react';
import { NodeViewContent, NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { standaloneTex } from '../../latex/circuit.ts';
import type { Picture } from '../../circuit/picture.ts';
import { pdfFromBytes } from '../../view/PdfView.tsx';
import { CopySave, EditCircuitButton, FigureFields } from '../../view/CircuitFields.tsx';
import type { CircuitAttrs } from '../../view/CircuitFields.tsx';
import { CircuitContext } from './circuitContext.ts';
import { selectBlock } from './blockView.ts';
import { RunButton, V03 } from '../../looks/v03/index.tsx';

const REDRAW_AFTER_MS = 350; // once a changed circuit has been still this long

// About the size the circuit has on the page next to its 17 px text (11 pt in
// the PDF), as in the approved mockups; narrower when the column is.
const SCALE = 1.5;

// The size each picture was drawn at, by its TeX: a figure drawn again (a
// deleted one brought back by undo, a document opened again) keeps its place
// on the page while it is redrawn, so the text under it doesn't jump.
const sizes = new Map<string, { w: number; h: number }>();
const SIZES_KEPT = 200;
function keepSize(tex: string, size: { w: number; h: number }) {
  sizes.delete(tex);
  sizes.set(tex, size);
  if (sizes.size > SIZES_KEPT) sizes.delete(sizes.keys().next().value!);
}

function useTex(qasm: string): { tex: string } | { error: string } {
  try {
    return { tex: standaloneTex(qasm) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

// The picture of the circuit: TeX's PDF, drawn by pdf.js. The last picture
// stays while a changed circuit is compiled.
function CircuitPicture({ qasm }: { qasm: string }) {
  const ctx = useContext(CircuitContext)!;
  const made = useTex(qasm);
  const tex = 'tex' in made ? made.tex : null;
  const [shown, setShown] = useState<{ tex: string; picture: Picture } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(() => (tex === null ? null : (sizes.get(tex) ?? null)));
  const hasPicture = shown !== null && 'pdf' in shown.picture;

  useEffect(() => {
    if (tex === null) return;
    let live = true;
    const t = setTimeout(
      () => void ctx.pictures.get(tex).then((picture) => live && setShown({ tex, picture })),
      hasPicture ? REDRAW_AFTER_MS : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
    // A picture shown only decides how soon the next is asked for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tex, ctx.pictures]);

  const pdf = shown && 'pdf' in shown.picture ? shown.picture.pdf : null;
  const drawnTex = shown?.tex ?? null;
  useEffect(() => {
    if (!pdf || drawnTex === null) return;
    let cancelled = false;
    const task = pdfFromBytes(pdf.slice());
    const el = canvas.current;
    if (el) el.dataset.rendered = 'pending';
    void (async () => {
      const doc = await task.promise;
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const w = base.width * SCALE;
      const h = base.height * SCALE;
      const viewport = page.getViewport({ scale: SCALE * (window.devicePixelRatio || 1) });
      const off = document.createElement('canvas');
      off.width = Math.round(viewport.width);
      off.height = Math.round(viewport.height);
      await page.render({ canvas: off, viewport }).promise;
      const c = canvas.current;
      if (cancelled || !c) return;
      c.width = off.width;
      c.height = off.height;
      c.getContext('2d')!.drawImage(off, 0, 0);
      keepSize(drawnTex, { w, h });
      setSize({ w, h });
      c.dataset.rendered = 'yes';
    })().catch(() => {});
    return () => {
      cancelled = true;
      // Destroyed once loaded: stopped while pdf.js still starts its worker,
      // WebKit reports the worker's load as failed.
      void task.promise.then(
        () => task.destroy(),
        () => {},
      );
    };
  }, [pdf, drawnTex]);

  const busy = tex !== null && shown?.tex !== tex;
  const error = 'error' in made ? made.error : shown && 'error' in shown.picture && !busy ? shown.picture.error : null;
  return (
    <div className="fig-picture-in" data-state={error ? 'failed' : busy ? 'drawing' : 'drawn'}>
      {(pdf || size) && (
        <canvas
          ref={canvas}
          role="img"
          aria-label="Circuit, compiled by TeX from its quantikz"
          style={size ? { width: size.w, aspectRatio: `${size.w} / ${size.h}` } : { width: 0, height: 0 }}
        />
      )}
      {!pdf && !size && !error && <div className="fig-note">Drawing the circuit…</div>}
      {error && <div className="fig-note warn">TeX couldn’t draw this circuit: {error}</div>}
    </div>
  );
}

export function CircuitView({ node, editor, getPos, decorations }: ReactNodeViewProps) {
  const ctx = useContext(CircuitContext);
  const a = node.attrs as CircuitAttrs & { marker: string };
  const figure = (decorations.find((d) => d.spec?.figure !== undefined)?.spec.figure ?? '') as string;
  const current = decorations.some((d) => d.spec?.current);
  const [settings, setSettings] = useState(false);
  const tools = current && ctx?.layout === 'page';
  // A click on the picture selects the whole figure; the caption takes the cursor.
  const pressed = useRef(-Infinity);
  const select = (e: React.MouseEvent) => {
    e.preventDefault();
    pressed.current = e.timeStamp;
    selectBlock(editor.view, getPos());
  };
  // A double click on the picture opens the circuit editor. The first click
  // selects the figure, and the toolbar it shows pushes the picture down, so
  // the second can land above it: a double click counts if it began on the
  // picture, wherever it ends but on a button, a field or the caption.
  const doubleClick = (e: React.MouseEvent) => {
    const on = e.target as HTMLElement;
    if (e.timeStamp - pressed.current > 1000 || on.closest('button, input, select, textarea, .circuit-settings, .fig-caption')) return;
    ctx?.edit(a.id);
  };
  return (
    <NodeViewWrapper className="b-circuit-view" onDoubleClick={doubleClick}>
      {tools && (
        <div className="circuit-tools" contentEditable={false}>
          <div className="block-toolbar" role="toolbar" aria-label="Circuit block">
            <EditCircuitButton id={a.id} className={ctx?.editing === a.id ? 'on' : undefined} />
            {/* Round 1 of v0.3 (src/looks/v03/). */}
            <RunButton onRun={() => V03 === 'b' && ctx?.edit(a.id)} />
            <CopySave editor={editor} id={a.id} />
            <span className="sep" />
            <button
              type="button"
              tabIndex={0}
              aria-expanded={settings}
              title="Label, placement and width"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSettings(!settings)}
            >
              <SlidersHorizontal size={14} aria-hidden /> Settings <ChevronDown size={13} aria-hidden />
            </button>
          </div>
          {settings && (
            <div className="circuit-settings" role="group" aria-label="Figure settings">
              <FigureFields editor={editor} attrs={a} />
            </div>
          )}
        </div>
      )}
      <div className="fig-picture" contentEditable={false} onMouseDown={select}>
        {ctx && <CircuitPicture qasm={a.qasm} />}
      </div>
      <div className={node.content.size === 0 ? 'fig-caption empty' : 'fig-caption'}>
        <span className="fl" contentEditable={false}>
          Figure {figure}:
        </span>
        <NodeViewContent<'span'> as="span" className="caption-text" />
        {node.content.size === 0 && (
          <span className="caption-hint" contentEditable={false}>
            Type a caption
          </span>
        )}
      </div>
    </NodeViewWrapper>
  );
}
