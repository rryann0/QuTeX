// The home screen (docs/SPEC.md, "Home screen"), from the approved mockup
// (screens/phase2/round-2/home.png, code in mockups/src/Home.tsx): what the
// window shows when no document is open, at start and after ⌘N.
//
// - New document: a tile per template, showing the top of its first page as
//   pdfLaTeX compiled it (scripts/templates.ts). Picking one asks for a name
//   and a place, then opens the new document.
// - Open… (⌘O), for any .tex file.
// - Recent: the documents opened last, with their folder and when they were
//   edited, then the two samples, which are saved nowhere.

import { useEffect, useRef } from 'react';
import { FileText, FolderOpen, Settings } from 'lucide-react';
import { openSettings } from '../settings.ts';
import type { RecentFile } from '../file/backend.ts';
import { fileName } from '../file/backend.ts';
import { editedLine } from '../file/status.ts';
import { pdfFromBytes } from './PdfView.tsx';
import paperPdf from '../assets/templates/paper.pdf?inline';
import homeworkPdf from '../assets/templates/homework.pdf?inline';
import wordmark from '../../docs/brand/qutex-wordmark.svg?url';

export type TemplateKind = 'paper' | 'homework';

// The page is drawn `width` wide and shifted so its text column fills the
// tile (the mockup's numbers).
type Crop = { width: number; left: number; top: number };

const TEMPLATES: { kind: TemplateKind; name: string; about: string; pdf: string; crop: Crop }[] = [
  { kind: 'paper', name: 'Paper', about: 'Title, abstract and numbered sections', pdf: paperPdf, crop: { width: 578, left: -101, top: -105 } },
  {
    kind: 'homework',
    name: 'Homework',
    about: 'Course, your name and the date, then a heading per problem',
    pdf: homeworkPdf,
    crop: { width: 444, left: -34, top: -30 },
  },
];

const bytesOf = (dataUrl: string) => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));

// The first page of a template's PDF, drawn by pdf.js, sharp on Retina screens.
function TemplatePage({ pdf, crop, label }: { pdf: string; crop: Crop; label: string }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let cancelled = false;
    const task = pdfFromBytes(bytesOf(pdf));
    void (async () => {
      try {
        const page = await (await task.promise).getPage(1);
        const scale = crop.width / page.getViewport({ scale: 1 }).width;
        const viewport = page.getViewport({ scale: scale * (window.devicePixelRatio || 1) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.style.width = `${crop.width}px`;
        canvas.className = 'pdf-page';
        await page.render({ canvas, viewport }).promise;
        if (cancelled || !box.current) return;
        canvas.dataset.rendered = 'yes';
        box.current.replaceChildren(canvas);
      } catch {
        // Left blank: the tile still works.
      }
    })();
    return () => {
      cancelled = true;
      void task.destroy();
    };
  }, [pdf, crop]);
  return <span className="tpl-canvas" style={{ left: crop.left, top: crop.top }} ref={box} title={label} aria-hidden />;
}

export const SAMPLES = ['grover-sample.tex', 'homework-sample.tex'];

export function Home(props: {
  recent: RecentFile[] | null; // null while it loads
  onTemplate: (kind: TemplateKind) => void;
  onOpen: () => void;
  onRecent: (path: string) => void;
  onSample: (name: string) => void;
}) {
  const now = new Date();
  return (
    <div className="app home">
      <header className="titlebar" data-tauri-drag-region>
        <div className="lights-space" data-tauri-drag-region />
        <img className="wordmark" src={wordmark} alt="QuTeX" data-tauri-drag-region />
        <div className="spacer" data-tauri-drag-region />
        <button type="button" tabIndex={0} className="icon-btn" aria-label="Settings" title="Settings (⌘,)" onClick={openSettings}>
          <Settings size={17} aria-hidden />
        </button>
      </header>
      <main className="home-main">
        <div className="home-col">
          <div className="home-row">
            <h1>New document</h1>
            <div className="spacer" />
            <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onOpen}>
              <FolderOpen size={15} aria-hidden /> Open…
              <kbd>⌘O</kbd>
            </button>
          </div>
          <div className="tpls">
            {TEMPLATES.map((t) => (
              <button key={t.kind} type="button" tabIndex={0} className="tpl" aria-label={`${t.name}: ${t.about}`} onClick={() => props.onTemplate(t.kind)}>
                <span className="tpl-page">
                  <TemplatePage pdf={t.pdf} crop={t.crop} label={`Top of the ${t.name} template’s first page, compiled by pdfLaTeX`} />
                </span>
                <span className="tpl-name">{t.name}</span>
                <span className="tpl-about">{t.about}</span>
              </button>
            ))}
          </div>
          <h2>Recent</h2>
          <ul className="recent">
            {(props.recent ?? []).map((r) => (
              <li key={r.path}>
                <button type="button" tabIndex={0} onClick={() => props.onRecent(r.path)} title={r.path}>
                  <FileText size={16} aria-hidden />
                  <span className="r-name">{fileName(r.path)}</span>
                  <span className="r-path">{r.folder}</span>
                  <span className="r-when">{editedLine(r.modified, now)}</span>
                </button>
              </li>
            ))}
            {SAMPLES.map((name) => (
              <li key={name}>
                <button type="button" tabIndex={0} onClick={() => props.onSample(name)}>
                  <FileText size={16} aria-hidden />
                  <span className="r-name">{name}</span>
                  <span className="tag">Sample</span>
                  <span className="r-path">Built into QuTeX, saved nowhere</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </main>
    </div>
  );
}
