// A figure's picture in the document (a circuit's, a histogram's): its
// LaTeX compiled by TeX on its own as a standalone file, drawn by pdf.js
// (docs/SPEC.md, "Circuit", "Histogram").

import { useContext, useEffect, useRef, useState } from 'react';
import type { Picture } from '../../circuit/picture.ts';
import { pdfFromBytes } from '../../view/PdfView.tsx';
import { CircuitContext } from './circuitContext.ts';

const REDRAW_AFTER_MS = 350; // once a changed figure has been still this long

// About the size a figure has on the page next to its 17 px text (11 pt in
// the PDF), as in the approved mockups; narrower when the column is.
export const SCALE = 1.5;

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

// What to draw: a standalone TeX file, or why there is none.
export type Made = { tex: string } | { error: string };

// A figure's picture: TeX's PDF of `made`, drawn by pdf.js. The last picture
// stays while a changed figure is compiled. `what`: its name for VoiceOver,
// and its words while drawing and when TeX can't draw it.
export function TexPicture({ made, what }: { made: Made; what: { label: string; drawing: string; failed: string } }) {
  const ctx = useContext(CircuitContext)!;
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
          aria-label={what.label}
          style={size ? { width: size.w, aspectRatio: `${size.w} / ${size.h}` } : { width: 0, height: 0 }}
        />
      )}
      {!pdf && !size && !error && <div className="fig-note">{what.drawing}</div>}
      {error && (
        <div className="fig-note warn">
          {what.failed} {error}
        </div>
      )}
    </div>
  );
}

