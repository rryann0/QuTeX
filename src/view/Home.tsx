// The home screen (docs/SPEC.md, "Home screen"), from the approved mockup
// (screens/phase2/round-2/home.png, code in mockups/src/Home.tsx): what the
// window shows when no document is open, at start and after ⌘N.
//
// - New document: a tile per template in one row (Paper, arXiv, IEEE, APS,
//   Homework), showing the top of its first page as pdfLaTeX compiled it
//   (scripts/templates.ts). Picking one asks for a name and a place, then
//   opens the new document. IEEE's conference or journal layout and APS's
//   reprint or preprint are chosen in the Document panel; a tile stays one
//   click (his pick of 2026-12-08).
// - Open… (⌘O), for any .tex file, and Open from Git… (v0.5 step 6,
//   OpenFromGit.tsx) for a project on Overleaf, GitHub or another Git server.
// - Recent: the documents opened last, with their folder and when they were
//   edited, then the two samples, which are saved nowhere. Each row has a
//   menu (src/view/RecentMenu.tsx): right-click it, or click its ⋯ button.
//   A sample taken off with it comes back with Settings' "Show the samples".
// - No text on it can be selected (styles.css).

import { useEffect, useRef, useState } from 'react';
import { Ellipsis, FileText, FolderGit2, FolderOpen, Settings } from 'lucide-react';
import { GitCard } from './GitCard.tsx';
import { OpenFromGit } from './OpenFromGit.tsx';
import { gitScene, lookHomeCard } from '../looks/git.ts';
import type { RowAction, ShowMenu } from './RecentMenu.tsx';
import { openSettings } from '../settings.ts';
import type { RecentFile } from '../file/backend.ts';
import { fileName } from '../file/backend.ts';
import { editedLine } from '../file/status.ts';
import { pdfFromBytes } from './PdfView.tsx';
import paperPdf from '../assets/templates/paper.pdf?inline';
import homeworkPdf from '../assets/templates/homework.pdf?inline';
import arxivPdf from '../assets/templates/arxiv.pdf?inline';
import ieeePdf from '../assets/templates/ieee.pdf?inline';
import apsPdf from '../assets/templates/aps.pdf?inline';
import wordmark from '../../docs/brand/qutex-wordmark.svg?url';

export type TemplateKind = 'paper' | 'homework' | 'arxiv' | 'ieee' | 'aps';

// The page is drawn `width` wide and shifted so its text column fills the
// tile (the mockup's numbers, for a tile 340 wide; smaller tiles scale them).
type Crop = { width: number; left: number; top: number };

type Template = { kind: TemplateKind; name: string; about: string; pdf: string; crop: Crop };
const TEMPLATES: Template[] = [
  { kind: 'paper', name: 'Paper', about: 'Title, abstract and numbered sections', pdf: paperPdf, crop: { width: 578, left: -101, top: -105 } },
  {
    kind: 'homework',
    name: 'Homework',
    about: 'Course, your name and the date, then a heading per problem',
    pdf: homeworkPdf,
    crop: { width: 444, left: -34, top: -30 },
  },
  { kind: 'arxiv', name: 'arXiv', about: 'A preprint: one column, the affiliation under the author, links', pdf: arxivPdf, crop: { width: 444, left: -34, top: -30 } },
  { kind: 'ieee', name: 'IEEE', about: 'An IEEE conference paper: two columns, author block, keywords', pdf: ieeePdf, crop: { width: 459, left: -33, top: 8 } },
  { kind: 'aps', name: 'APS', about: 'Physical Review Letters in REVTeX: two columns, affiliation, email', pdf: apsPdf, crop: { width: 459, left: -33, top: 10 } },
];
const byKind = (k: TemplateKind) => TEMPLATES.find((t) => t.kind === k)!;

const SCALE = 174 / 340; // the tile's page against the mockup's 340 wide (his pick of one row, 2026-12-07)

const bytesOf = (dataUrl: string) => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));

// The first page of a template's PDF, drawn by pdf.js, sharp on Retina screens.
function TemplatePage({ pdf, crop: full, label }: { pdf: string; crop: Crop; label: string }) {
  const crop = { width: full.width * SCALE, left: full.left * SCALE, top: full.top * SCALE };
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
  }, [pdf, crop.width]);
  return <span className="tpl-canvas" style={{ left: crop.left, top: crop.top }} ref={box} title={label} aria-hidden />;
}

export const SAMPLES = ['grover-sample.tex', 'homework-sample.tex'];

// What a Recent row's menu does (App.tsx).
export interface RowFileActions {
  newWindow: (path: string) => void;
  reveal: (path: string) => void;
  rename: (path: string, name: string) => Promise<boolean>; // false: refused, once the person has read why
  duplicate: (path: string) => void;
  forget: (path: string) => void;
  trash: (path: string) => void;
  sampleNewWindow: (name: string) => void;
  hideSample: (name: string) => void;
}

type Row = { path: string; name: string } | { sample: string; name: string };

export function Home(props: {
  recent: RecentFile[] | null; // null while it loads
  hiddenSamples: string[]; // taken off with Remove from Recent
  onTemplate: (kind: TemplateKind) => void;
  onOpen: () => void;
  onRecent: (path: string) => void;
  onSample: (name: string) => void;
  files: RowFileActions;
  showMenu: ShowMenu;
  gitAsk?: number; // File > Open from Git…, counted: opens its card
}) {
  const now = new Date();
  // The row being renamed, and the name typed before a refusal, to fix.
  const [renaming, setRenaming] = useState<{ path: string; draft?: string } | null>(null);
  const f = props.files;
  // For a file: Open, Open in New Window; Show in Finder, Rename…,
  // Duplicate; Remove from Recent, Move to Trash…. A sample has no file to
  // show, rename or move (his picks of 2026-12-08, and his ask that a sample
  // can be removed too).
  const actions = (row: Row): RowAction[] => {
    if ('sample' in row) {
      const n = row.sample;
      return [
        { label: 'Open', pick: () => props.onSample(n) },
        { label: 'Open in New Window', pick: () => f.sampleNewWindow(n) },
        { label: 'Remove from Recent', pick: () => f.hideSample(n), group: true },
      ];
    }
    const p = row.path;
    return [
      { label: 'Open', pick: () => props.onRecent(p) },
      { label: 'Open in New Window', pick: () => f.newWindow(p) },
      { label: 'Show in Finder', pick: () => f.reveal(p), group: true },
      { label: 'Rename…', pick: () => setRenaming({ path: p }) },
      { label: 'Duplicate', pick: () => f.duplicate(p) },
      { label: 'Remove from Recent', pick: () => f.forget(p), group: true },
      { label: 'Move to Trash…', pick: () => f.trash(p) },
    ];
  };
  const rowProps = (row: Row) => ({
    onContextMenu: (e: React.MouseEvent<HTMLLIElement>) => {
      e.preventDefault();
      props.showMenu(actions(row), e.clientX, e.clientY);
    },
  });
  // ⋯: the menu under the button, its left edge at the button's.
  const more = (row: Row) => (
    <button
      type="button"
      tabIndex={0}
      className="icon-btn r-more"
      aria-label={`More for ${row.name}`}
      aria-haspopup="menu"
      title="More"
      onClick={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        props.showMenu(actions(row), b.left, b.bottom + 4);
      }}
    >
      <Ellipsis size={16} aria-hidden />
    </button>
  );
  const samples = SAMPLES.filter((name) => !props.hiddenSamples.includes(name));
  const empty = props.recent !== null && props.recent.length === 0 && samples.length === 0;
  const tile = (t: Template) => (
    <button key={t.kind} type="button" tabIndex={0} className="tpl" aria-label={`${t.name}: ${t.about}`} onClick={() => props.onTemplate(t.kind)}>
      <span className="tpl-page">
        <TemplatePage pdf={t.pdf} crop={t.crop} label={`Top of the ${t.name} template’s first page, compiled by pdfLaTeX`} />
      </span>
      <span className="tpl-name">{t.name}</span>
      <span className="tpl-about">{t.about}</span>
    </button>
  );
  return (
    <div className="app home">
      <header className="titlebar" data-tauri-drag-region>
        <div className="lights-space" data-tauri-drag-region />
        <img className="wordmark" src={wordmark} alt="QuTeX" data-tauri-drag-region />
        <div className="spacer" data-tauri-drag-region />
        <button type="button" tabIndex={0} className="icon-btn" aria-label="Settings" title="Settings (⌘,)" onClick={() => openSettings()}>
          <Settings size={17} aria-hidden />
        </button>
      </header>
      <main className="home-main">
        <div className="home-col">
          <div className="home-row">
            <h1>New document</h1>
            <div className="spacer" />
            {/* Open from Git… (v0.5 step 6); round 1's sample states with ?git= (src/looks/git.ts). */}
            {gitScene ? (
              <span className="home-git">
                <button type="button" tabIndex={0} className="text-btn bordered">
                  <FolderGit2 size={15} aria-hidden /> Open from Git…
                </button>
                {lookHomeCard() && <GitCard card={lookHomeCard()!} className="home-git-card" />}
              </span>
            ) : (
              <OpenFromGit onOpenPath={props.onRecent} asked={props.gitAsk} />
            )}
            <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.onOpen}>
              <FolderOpen size={15} aria-hidden /> Open…
              <kbd>⌘O</kbd>
            </button>
          </div>
          <div className="tpls">{(['paper', 'arxiv', 'ieee', 'aps', 'homework'] as const).map((k) => tile(byKind(k)))}</div>
          <h2>Recent</h2>
          <ul className="recent">
            {(props.recent ?? []).map((r) => {
              const row = { path: r.path, name: fileName(r.path) };
              if (renaming?.path === r.path)
                return (
                  <li key={r.path} className="renaming">
                    <div className="r-row">
                      <FileText size={16} aria-hidden />
                      <Rename
                        name={row.name}
                        draft={renaming.draft}
                        onDone={(name) => {
                          setRenaming(null);
                          // Refused (a name in use, say): the field again,
                          // with what was typed, as Finder does.
                          if (name !== null && name !== row.name)
                            void f.rename(r.path, name).then((done) => {
                              if (!done) setRenaming({ path: r.path, draft: name });
                            });
                        }}
                      />
                      <span className="r-path">{r.folder}</span>
                      <span className="r-when">{editedLine(r.modified, now)}</span>
                    </div>
                  </li>
                );
              return (
                <li key={r.path} {...rowProps(row)}>
                  <button type="button" tabIndex={0} className="r-row" onClick={() => props.onRecent(r.path)} title={r.path}>
                    <FileText size={16} aria-hidden />
                    <span className="r-name">{row.name}</span>
                    <span className="r-path">{r.folder}</span>
                    <span className="r-when">{editedLine(r.modified, now)}</span>
                  </button>
                  {more(row)}
                </li>
              );
            })}
            {samples.map((name) => {
              const row = { sample: name, name };
              return (
                <li key={name} {...rowProps(row)}>
                  <button type="button" tabIndex={0} className="r-row" onClick={() => props.onSample(name)}>
                    <FileText size={16} aria-hidden />
                    <span className="r-name">{name}</span>
                    <span className="tag">Sample</span>
                    <span className="r-path">Built into QuTeX, saved nowhere</span>
                  </button>
                  {more(row)}
                </li>
              );
            })}
          </ul>
          {empty && <p className="r-empty">The documents you open show here.</p>}
        </div>
      </main>
    </div>
  );
}

// Rename… in a row's menu: the name becomes a field with the part before
// .tex selected, as in Finder. Return renames, Esc or a click elsewhere
// keeps the old name. After a refusal it comes back with `draft`, the name
// typed, to fix.
function Rename({ name, draft, onDone }: { name: string; draft?: string; onDone: (name: string | null) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const shown = draft ?? name;
  useEffect(() => {
    const f = field.current!;
    f.focus();
    f.setSelectionRange(0, shown.toLowerCase().endsWith('.tex') ? shown.length - 4 : shown.length);
  }, [shown]);
  return (
    <input
      ref={field}
      className="r-rename"
      defaultValue={shown}
      aria-label={`New name for ${name}`}
      spellCheck={false}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onDone(e.currentTarget.value.trim() || null);
        if (e.key === 'Escape') onDone(null);
      }}
      onBlur={() => onDone(null)}
    />
  );
}
