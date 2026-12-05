// The PDF, drawn by pdf.js (decision of 2026-12-05), as in the approved
// mockups (mockups/src/Chrome.tsx, PdfPane): a header with the file's name,
// the page shown and the zoom, then the pages on a gray ground.
//
// Pages are drawn when they come near the visible part, so a long document
// doesn't draw every page at once. A new PDF (after a compile) replaces each
// page only once it is drawn, so the pane never flashes blank, and the
// scroll position stays where it was.

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import type { ShownPdf } from '../compile/compiler.ts';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type ReadPdf = (path: string) => Promise<Uint8Array>;

// A PDF from its bytes, for the home screen's template tiles. pdf.js takes
// the bytes over, so each call needs its own copy.
export const pdfFromBytes = (data: Uint8Array) => pdfjs.getDocument({ data });

// ---- Loading ----------------------------------------------------------------

// Documents by their serial. The two newest are kept (the one shown and the
// one about to replace it); older ones are let go.
const loaded = new Map<number, Promise<PDFDocumentLoadingTask>>();

function load(pdf: ShownPdf, read: ReadPdf): Promise<PDFDocumentProxy> {
  let task = loaded.get(pdf.serial);
  if (!task) {
    task = read(pdf.path).then((data) => pdfjs.getDocument({ data }));
    loaded.set(pdf.serial, task);
    const old = [...loaded.keys()].sort((a, b) => b - a).slice(2);
    for (const k of old) {
      void loaded.get(k)!.then((t) => t.destroy()).catch(() => {});
      loaded.delete(k);
    }
  }
  return task.then((t) => t.promise);
}

// The document for `pdf`, once loaded; the one before stays until then.
export function usePdf(pdf: ShownPdf | null, read: ReadPdf): PDFDocumentProxy | null {
  const [doc, setDoc] = useState<{ serial: number; doc: PDFDocumentProxy } | null>(null);
  useEffect(() => {
    if (!pdf) return;
    let stale = false;
    load(pdf, read).then(
      (d) => !stale && setDoc({ serial: pdf.serial, doc: d }),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [pdf, read]);
  return pdf ? (doc?.doc ?? null) : null;
}

// ---- Zoom -------------------------------------------------------------------

export type Zoom = 'fit' | number; // 'fit': the page's width fills the pane; 1: 100%
const STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const SIDE = 28; // the gray on each side of a page (.pdf-scroll's padding)

function ZoomControls({ zoom, scale, onZoom }: { zoom: Zoom; scale: number; onZoom: (z: Zoom) => void }) {
  const smaller = [...STEPS].reverse().find((s) => s < scale - 0.01);
  const larger = STEPS.find((s) => s > scale + 0.01);
  return (
    <>
      <button type="button" tabIndex={0} className="icon-btn" aria-label="Zoom out" title="Zoom out" disabled={smaller === undefined} onClick={() => smaller && onZoom(smaller)}>
        <Minus size={15} aria-hidden />
      </button>
      <label className="style-menu zoom-menu">
        <select aria-label="Zoom" value={String(zoom)} onChange={(e) => onZoom(e.target.value === 'fit' ? 'fit' : Number(e.target.value))}>
          <option value="fit">Fit width</option>
          {STEPS.map((s) => (
            <option key={s} value={String(s)}>
              {Math.round(s * 100)}%
            </option>
          ))}
        </select>
        <ChevronDown size={14} aria-hidden />
      </label>
      <button type="button" tabIndex={0} className="icon-btn" aria-label="Zoom in" title="Zoom in" disabled={larger === undefined} onClick={() => larger && onZoom(larger)}>
        <Plus size={15} aria-hidden />
      </button>
    </>
  );
}

// ---- Pages ------------------------------------------------------------------

type Size = { w: number; h: number }; // in PDF points, at 100%

// One page: a box of the page's size, with the page drawn into it once it
// comes near the visible part. A new drawing replaces the old one only when
// it is done.
function Page({ doc, index, size, scale, near }: { doc: PDFDocumentProxy; index: number; size: Size; scale: number; near: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const drawn = useRef<{ doc: PDFDocumentProxy; scale: number } | null>(null);
  useEffect(() => {
    const d = drawn.current;
    if (!near || (d && d.doc === doc && d.scale === scale)) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const page = await doc.getPage(index + 1);
        if (cancelled) return;
        const ratio = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: scale * ratio });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.className = 'pdf-page';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `Page ${index + 1}`);
        task = page.render({ canvas, viewport });
        await task.promise;
        if (cancelled || !box.current) return;
        box.current.replaceChildren(canvas);
        canvas.dataset.rendered = 'yes';
        drawn.current = { doc, scale };
      } catch {
        // Cancelled, or the document was let go: the next drawing replaces it.
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, index, scale, near]);
  return <div className="pdf-sheet" data-page={index + 1} ref={box} style={{ width: size.w * scale, height: size.h * scale }} />;
}

// The pane: header and pages. `empty` is shown in place of pages when there
// is no PDF yet.
export function PdfPane({ name, doc, empty }: { name: string; doc: PDFDocumentProxy | null; empty: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<Size[]>([]);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [near, setNear] = useState<Set<number>>(new Set());
  const [current, setCurrent] = useState(1);

  // Page sizes, read from a new document before its pages are drawn.
  useEffect(() => {
    if (!doc) return;
    let stale = false;
    void Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)))
      .then((pages) => pages.map((p) => p.getViewport({ scale: 1 })))
      .then((vs) => !stale && setSizes(vs.map((v) => ({ w: v.width, h: v.height }))))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [doc]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const widest = Math.max(1, ...sizes.map((s) => s.w));
  const fit = width > 0 ? Math.max(0.2, (width - 2 * SIDE) / widest) : 1;
  const scale = zoom === 'fit' ? fit : zoom;

  // Which pages are near the visible part, and which page is shown: the one
  // across a line a third of the way down.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !sizes.length) return;
    const look = () => {
      const top = el.scrollTop;
      const bottom = top + el.clientHeight;
      const line = top + el.clientHeight / 3;
      const next = new Set<number>();
      let shown = 1;
      el.querySelectorAll<HTMLElement>('.pdf-sheet').forEach((sheet, i) => {
        const a = sheet.offsetTop;
        const b = a + sheet.offsetHeight;
        if (b > top - el.clientHeight && a < bottom + el.clientHeight) next.add(i);
        if (a <= line) shown = i + 1;
      });
      setNear((was) => (was.size === next.size && [...next].every((i) => was.has(i)) ? was : next));
      setCurrent(shown);
    };
    look();
    el.addEventListener('scroll', look, { passive: true });
    return () => el.removeEventListener('scroll', look);
  }, [sizes, scale]);

  const pdfName = name.replace(/\.tex$/, '') + '.pdf';
  return (
    <section className="pdfpane" aria-label="PDF">
      <div className="pane-h">
        <span className="pane-title">{pdfName}</span>
        {doc && sizes.length > 0 && (
          <span className="muted">
            Page {Math.min(current, sizes.length)} of {sizes.length}
          </span>
        )}
        <div className="spacer" />
        {doc && <ZoomControls zoom={zoom} scale={scale} onZoom={setZoom} />}
      </div>
      <div className="pdf-scroll" ref={scroller} tabIndex={0} aria-label="Pages of the PDF">
        {doc && sizes.length === doc.numPages
          ? sizes.map((size, i) => <Page key={i} doc={doc} index={i} size={size} scale={scale} near={near.has(i)} />)
          : !doc && <div className="pdf-empty">{empty}</div>}
      </div>
    </section>
  );
}
