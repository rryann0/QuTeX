import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const docs = new Map<string, Promise<pdfjs.PDFDocumentProxy>>();
function load(url: string) {
  let d = docs.get(url);
  if (!d) {
    d = pdfjs.getDocument({ url }).promise;
    docs.set(url, d);
  }
  return d;
}

export function usePageCount(url: string) {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    load(url).then((d) => setN(d.numPages));
  }, [url]);
  return n;
}

// Draws one page of a PDF at a given CSS width, sharp on Retina screens.
export function PdfPage({ url, page = 1, width, label }: { url: string; page?: number; width: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [height, setHeight] = useState<number>(width * 1.294);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const doc = await load(url);
      const p = await doc.getPage(page);
      const base = p.getViewport({ scale: 1 });
      const cssScale = width / base.width;
      const dpr = window.devicePixelRatio || 1;
      const viewport = p.getViewport({ scale: cssScale * dpr });
      const canvas = ref.current;
      if (!canvas || cancelled) return;
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      setHeight(base.height * cssScale);
      await p.render({ canvas, viewport }).promise;
      if (!cancelled) canvas.dataset.rendered = 'yes';
    })();
    return () => {
      cancelled = true;
    };
  }, [url, page, width]);
  return <canvas ref={ref} role="img" aria-label={label} className="pdf-page" style={{ width, height }} />;
}
