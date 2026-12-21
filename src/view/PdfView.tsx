// The PDF, drawn by pdf.js (decision of 2026-12-05), as in the approved
// mockups (mockups/src/Chrome.tsx, PdfPane): a header with the file's name,
// the page shown and the zoom, then the pages on a gray ground.
//
// Pages are drawn when they come near the visible part, so a long document
// doesn't draw every page at once. A new PDF (after a compile) replaces each
// page only once it is drawn, so the pane never flashes blank, and the
// scroll position stays where it was.
//
// Going to the text (v0.5 step 3): the pane says where it was clicked or
// pointed at, with the words around the spot, and draws the marks the
// document's window sends back (src/sync/marks.ts, src/view/useSync.ts).

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronDown, LocateFixed, Minus, Plus } from 'lucide-react';
import type { ShownPdf } from '../compile/compiler.ts';
import type { PaneSync, PdfMark, PdfSpot } from '../sync/marks.ts';
import { textAround } from '../sync/pdfText.ts';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type ReadPdf = (path: string) => Promise<Uint8Array>;

// A PDF from its bytes. pdf.js takes the bytes over, so each call needs its
// own copy. Letters are drawn from their outlines: each font pdf.js adds to
// the page makes WebKit restyle the whole window, a second or more in a long
// paper after every compile, while the person types.
export const pdfFromBytes = (data: Uint8Array) => pdfjs.getDocument({ data, disableFontFace: true });

// ---- Loading ----------------------------------------------------------------

// Documents by their serial. The two newest are kept (the one shown and the
// one about to replace it); older ones are let go. The document's window
// reads one too, for the text on a line (src/view/useSync.ts).
const loaded = new Map<number, Promise<PDFDocumentLoadingTask>>();

export function loadPdf(pdf: ShownPdf, read: ReadPdf): Promise<PDFDocumentProxy> {
  let task = loaded.get(pdf.serial);
  if (!task) {
    task = read(pdf.path).then(pdfFromBytes);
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
    loadPdf(pdf, read).then(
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
// it is done. The marks on it are drawn over the drawing.
function Page({ doc, index, size, scale, near, marks }: { doc: PDFDocumentProxy; index: number; size: Size; scale: number; near: boolean; marks: ReactNode }) {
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
  return (
    <div className="pdf-sheet" data-page={index + 1} style={{ width: size.w * scale, height: size.h * scale }}>
      <div className="pdf-drawing" ref={box} />
      {marks}
    </div>
  );
}

// A mark's boxes on one page: the cursor's block as a bar in the margin
// beside them, the block under the pointer as a light tint over them.
function Marks({ mark, page, scale, className }: { mark: PdfMark | null; page: number; scale: number; className: 'sync-bar' | 'sync-hover' }) {
  if (!mark) return null;
  const rects = mark.rects.filter((r) => r.page === page);
  if (!rects.length) return null;
  if (className === 'sync-bar') {
    // One bar for each run of boxes with no gap between them taller than a line.
    const runs: { top: number; bottom: number; left: number }[] = [];
    for (const r of [...rects].sort((a, b) => a.y - b.y)) {
      const last = runs[runs.length - 1];
      if (last && r.y <= last.bottom + 14) {
        last.bottom = Math.max(last.bottom, r.y + r.h);
        last.left = Math.min(last.left, r.x);
      } else runs.push({ top: r.y, bottom: r.y + r.h, left: r.x });
    }
    return runs.map((run, i) => (
      <div key={`${mark.serial}-${i}`} className="sync-mark sync-bar" data-kind={mark.kind} style={{ left: (run.left - 9) * scale, top: (run.top - 1) * scale, height: (run.bottom - run.top + 2) * scale }} aria-hidden />
    ));
  }
  return rects.map((r, i) => (
    <div
      key={`${mark.serial}-${i}`}
      className={`sync-mark ${className}`}
      data-kind={mark.kind}
      style={{ left: (r.x - 2) * scale, top: (r.y - 1) * scale, width: (r.w + 4) * scale, height: (r.h + 2) * scale }}
      aria-hidden
    />
  ));
}

// The pane: header and pages. `empty` is shown in place of pages when there
// is no PDF yet. `sync`, when given, makes the PDF a way to the text.
export function PdfPane({ name, doc, empty, sync }: { name: string; doc: PDFDocumentProxy | null; empty: ReactNode; sync?: PaneSync }) {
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

  // The spot across that line (below) stays there when the zoom changes; a
  // PDF at its top stays at the top.
  const spot = useRef<{ page: number; down: number; across: number } | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    const s = spot.current;
    const sheet = s && el?.querySelectorAll<HTMLElement>('.pdf-sheet')[s.page];
    if (!el || !sheet) return;
    el.scrollTop = sheet.offsetTop + s.down * sheet.offsetHeight - el.clientHeight / 3;
    el.scrollLeft = s.across * el.scrollWidth - el.clientWidth / 2;
  }, [scale]);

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
      const sheet = el.querySelectorAll<HTMLElement>('.pdf-sheet')[shown - 1];
      if (sheet) spot.current = top > 0 ? { page: shown - 1, down: (line - sheet.offsetTop) / sheet.offsetHeight, across: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth } : null;
    };
    look();
    el.addEventListener('scroll', look, { passive: true });
    return () => el.removeEventListener('scroll', look);
  }, [sizes, scale]);

  // ---- Going between the PDF and the text (v0.5 step 3) ----

  const ready = !!doc && sizes.length === doc.numPages;
  const mark = sync?.mark ?? null;
  // A mark asked to be brought into view: scrolled to a third of the way
  // down, unless it is whole in view already.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !ready || !mark?.scroll || !mark.rects.length) return;
    const first = mark.rects[0];
    const sheet = el.querySelector<HTMLElement>(`.pdf-sheet[data-page="${first.page}"]`);
    if (!sheet) return;
    const same = mark.rects.filter((r) => r.page === first.page);
    const top = sheet.offsetTop + Math.min(...same.map((r) => r.y)) * scale;
    const bottom = sheet.offsetTop + Math.max(...same.map((r) => r.y + r.h)) * scale;
    if (top >= el.scrollTop && bottom <= el.scrollTop + el.clientHeight) return;
    el.scrollTop = Math.max(0, top - el.clientHeight / 3);
    // Only the mark's serial says to scroll again; a new scale or page size doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mark?.serial, ready]);

  // The spot under a mouse event, in PDF points on its page, with the words
  // around it once pdf.js has read the page's text (kept for each page).
  const spotOf = async (e: { clientX: number; clientY: number; target: EventTarget | null }): Promise<PdfSpot | null> => {
    const sheet = (e.target as Element | null)?.closest?.('.pdf-sheet') as HTMLElement | null;
    if (!sheet || !doc) return null;
    const page = Number(sheet.dataset.page);
    const box = sheet.getBoundingClientRect();
    const x = (e.clientX - box.left - sheet.clientLeft) / scale;
    const y = (e.clientY - box.top - sheet.clientTop) / scale;
    const around = await doc
      .getPage(page)
      .then((p) => textAround(p, x, y))
      .catch(() => ({ before: '', after: '' }));
    return { page, x, y, ...around };
  };
  // The spot a third of the way down the pages in view, in the middle of
  // the page: what ↩ on the pages goes to.
  const spotInView = async (): Promise<PdfSpot | null> => {
    const el = scroller.current;
    if (!el || !doc) return null;
    const line = el.scrollTop + el.clientHeight / 3;
    let sheet: HTMLElement | null = null;
    el.querySelectorAll<HTMLElement>('.pdf-sheet').forEach((s) => {
      if (s.offsetTop <= line) sheet = s;
    });
    if (!sheet) return null;
    const s: HTMLElement = sheet;
    const box = s.getBoundingClientRect();
    const view = el.getBoundingClientRect();
    return spotOf({ clientX: box.left + box.width / 2, clientY: view.top + el.clientHeight / 3, target: s });
  };
  const go = (spot: Promise<PdfSpot | null>) => void spot.then((s) => s && sync?.pick(s));
  const pointing = useRef(0);

  const pdfName = name.replace(/\.tex$/, '') + '.pdf';
  return (
    <section className="pdfpane" aria-label="PDF" data-sync={sync ? '' : undefined}>
      <div className="pane-h">
        <span className="pane-title">{pdfName}</span>
        {doc && sizes.length > 0 && (
          <span className="muted">
            Page {Math.min(current, sizes.length)} of {sizes.length}
          </span>
        )}
        <div className="spacer" />
        {doc && sync && (
          <button
            type="button"
            tabIndex={0}
            className="text-btn sync-btn sync-follow"
            aria-pressed={sync.follow}
            title={sync.follow ? 'The PDF follows the cursor. Click a spot in the PDF to go to it in the text.' : 'Follow the cursor in the PDF'}
            onClick={() => sync.setFollow(!sync.follow)}
          >
            <LocateFixed size={15} aria-hidden />
            <span className="sync-label">Follow cursor</span>
          </button>
        )}
        {doc && <ZoomControls zoom={zoom} scale={scale} onZoom={setZoom} />}
      </div>
      <div
        className="pdf-scroll"
        ref={scroller}
        tabIndex={0}
        aria-label="Pages of the PDF"
        onClick={sync ? (e) => go(spotOf(e)) : undefined}
        onMouseMove={
          sync
            ? (e) => {
                const at = { clientX: e.clientX, clientY: e.clientY, target: e.target };
                cancelAnimationFrame(pointing.current);
                pointing.current = requestAnimationFrame(() => void spotOf(at).then((s) => sync?.point(s)));
              }
            : undefined
        }
        onMouseLeave={
          sync
            ? () => {
                cancelAnimationFrame(pointing.current);
                sync?.point(null);
              }
            : undefined
        }
        onKeyDown={
          sync
            ? (e) => {
                if (e.key === 'Enter' && e.target === e.currentTarget) {
                  e.preventDefault();
                  go(spotInView());
                }
              }
            : undefined
        }
      >
        {ready
          ? sizes.map((size, i) => (
              <Page
                key={i}
                doc={doc}
                index={i}
                size={size}
                scale={scale}
                near={near.has(i)}
                marks={
                  sync && (
                    <>
                      <Marks mark={sync.hover} page={i + 1} scale={scale} className="sync-hover" />
                      <Marks mark={mark} page={i + 1} scale={scale} className="sync-bar" />
                    </>
                  )
                }
              />
            ))
          : !doc && <div className="pdf-empty">{empty}</div>}
      </div>
    </section>
  );
}
