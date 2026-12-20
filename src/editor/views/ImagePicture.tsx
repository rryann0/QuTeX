// An image figure's picture (docs/SPEC.md, "Figure"): the file it names,
// read through the window (src/file/images.ts), drawn at its width: a PDF by
// pdf.js, a PNG or JPG as an image. With no width in the file it is drawn at
// its own size, as pdfLaTeX sets it (a PNG's or JPG's resolution, 72 dpi when
// the file gives none), and never wider than the text.

import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { pdfFromBytes } from '../../view/PdfView.tsx';
import { MISSING } from '../../file/images.ts';
import { CircuitContext } from './circuitContext.ts';
import { SCALE } from './TexPicture.tsx';

type Kind = 'pdf' | 'png' | 'jpg';
type Loaded = { kind: Kind; bytes: Uint8Array } | { error: string };

export function sniff(b: Uint8Array): Kind | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  const head = new TextDecoder('latin1').decode(b.subarray(0, 1024));
  return head.includes('%PDF-') ? 'pdf' : null;
}

// A PNG's or JPG's resolution in dots per inch, as pdfTeX reads it: a PNG's
// pHYs chunk in pixels per metre, a JPG's JFIF density; 72 when there's none.
export function dpi(b: Uint8Array, kind: Kind): number {
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  if (kind === 'png') {
    for (let i = 8; i + 12 <= b.length;) {
      const length = u32(i);
      const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (type === 'pHYs' && b[i + 16] === 1) return Math.round(u32(i + 8) * 0.0254) || 72;
      if (type === 'IDAT' || type === 'IEND') break;
      i += 12 + length;
    }
  } else if (kind === 'jpg') {
    // APP0 "JFIF\0": then the version (2 bytes), the units, the density.
    if (b[2] === 0xff && b[3] === 0xe0 && String.fromCharCode(...b.subarray(6, 10)) === 'JFIF') {
      const units = b[13];
      const x = (b[14] << 8) | b[15];
      if (units === 1 && x) return x;
      if (units === 2 && x) return x * 2.54;
    }
  }
  return 72;
}

// The shape each image had when last drawn, so a figure drawn again keeps its
// place and the text under it doesn't jump.
const ratios = new Map<string, number>();

const MISSING_WORDS = (path: string, saved: boolean) => (saved ? `${path} isn’t there. Use Replace… to pick it again.` : 'Save the document to show its images.');

// `folder`: the \subfile chapter's it is in, looked in first (files.ts).
// `again`: grows when the file has just been written anew (a Bloch sphere
// drawn again), so it is read again.
export function ImagePicture({ path, folder = '', width, scale = 1, again = 0 }: { path: string; folder?: string; width: number | null; scale?: number; again?: number }) {
  const ctx = useContext(CircuitContext)!;
  const [loaded, setLoaded] = useState<{ path: string; got: Loaded } | null>(null);
  const [natural, setNatural] = useState<number | null>(null); // its own width in points, with no width given
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const read = ctx.images.read;
  const seen = ctx.images.seen;

  // Read again when the window comes forward: the file may have been
  // exported again under the same name.
  useEffect(() => {
    let live = true;
    const there = folder ? read(folder + path).catch(() => read(path)) : read(path);
    there.then(
      (bytes) => {
        if (!live) return;
        const kind = sniff(bytes);
        setLoaded((was) => {
          if (was && was.path === path && 'bytes' in was.got && same(was.got.bytes, bytes)) return was;
          return { path, got: kind ? { kind, bytes } : { error: 'This file isn’t a PDF, PNG or JPG inside, whatever its name says.' } };
        });
      },
      (e) => live && setLoaded({ path, got: { error: String(e) === MISSING || String(e).includes(MISSING) ? MISSING : String(e) } }),
    );
    return () => {
      live = false;
    };
  }, [read, path, folder, seen, again]);

  const got = loaded?.path === path ? loaded.got : null;
  const bytes = got && 'bytes' in got ? got.bytes : null;
  const kind = got && 'kind' in got ? got.kind : null;

  // A PNG or JPG: an image from the bytes. Its address is let go a while
  // after it is replaced, never at once: React's development run takes a
  // view down and up again, keeping the address.
  const url = useMemo(
    () => (bytes && kind !== 'pdf' ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: kind === 'png' ? 'image/png' : 'image/jpeg' })) : null),
    [bytes, kind],
  );
  useEffect(() => () => void (url && setTimeout(() => URL.revokeObjectURL(url), 60_000)), [url]);

  // A PDF: its first page by pdf.js, as \includegraphics takes it.
  useEffect(() => {
    if (!bytes || kind !== 'pdf') return;
    let cancelled = false;
    const task = pdfFromBytes(bytes.slice());
    const el = canvas.current;
    if (el) el.dataset.rendered = 'pending';
    void (async () => {
      const doc = await task.promise;
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      ratios.set(path, base.width / base.height);
      setNatural(base.width);
      // Drawn sharp at the text's full width; narrower widths scale it down.
      const across = Math.max(box.current?.clientWidth ?? 0, 700);
      const viewport = page.getViewport({ scale: (across * (window.devicePixelRatio || 1)) / base.width });
      const off = document.createElement('canvas');
      off.width = Math.round(viewport.width);
      off.height = Math.round(viewport.height);
      await page.render({ canvas: off, viewport }).promise;
      const c = canvas.current;
      if (cancelled || !c) return;
      c.width = off.width;
      c.height = off.height;
      c.getContext('2d')!.drawImage(off, 0, 0);
      c.dataset.rendered = 'yes';
    })().catch(() => {});
    return () => {
      cancelled = true;
      void task.promise.then(
        () => task.destroy(),
        () => {},
      );
    };
  }, [bytes, kind, path]);

  const error = got && 'error' in got ? got.error : null;
  if (error)
    return (
      <div className="fig-picture-in" data-state={error === MISSING ? 'missing' : 'failed'} ref={box}>
        <div className="fig-note warn">{error === MISSING ? MISSING_WORDS(path, ctx.images.saved) : `Couldn’t show ${path}: ${error}`}</div>
      </div>
    );
  const ratio = ratios.get(path);
  const shown = width === null ? (natural === null ? undefined : `${natural * SCALE * scale}px`) : `${Math.min(width, 1) * 100}%`;
  const style: React.CSSProperties = { width: shown, ...(ratio && { aspectRatio: String(ratio) }) };
  const label = `${path}, the figure’s image`;
  return (
    <div className="fig-picture-in image" data-state={got ? 'drawn' : 'loading'} ref={box}>
      {kind === 'pdf' && <canvas ref={canvas} role="img" aria-label={label} style={style} />}
      {kind !== 'pdf' && url && (
        <img
          src={url}
          alt={label}
          style={style}
          data-rendered="pending"
          onLoad={(e) => {
            const img = e.currentTarget;
            ratios.set(path, img.naturalWidth / img.naturalHeight);
            setNatural((img.naturalWidth * 72) / dpi(bytes!, kind!));
            img.dataset.rendered = 'yes';
          }}
        />
      )}
      {!got && (ratio ? <div className="fig-image-space" style={style} /> : <div className="fig-note">Loading the image…</div>)}
    </div>
  );
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
