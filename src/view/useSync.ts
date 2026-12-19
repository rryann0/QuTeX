// Going between the PDF and the text (docs/SPEC.md, "Going between the PDF
// and the text"; v0.5 step 3), for the document's window: a spot in the PDF
// becomes a block and the word clicked, and the block the cursor is in
// becomes a bar beside it on the PDF. It reads the SyncTeX record of the PDF
// shown and the layout of the text that PDF was made from (src/sync/), so a
// block edited since is still found by its id. The PDF pane beside the text
// gets what it returns; Page's PDF window gets the same through
// src/pdfLink.ts.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import type { ShownPdf } from '../compile/compiler.ts';
import { blockAtCursor, blockIds, blockLetters, findBlock, revealBlock, textBefore } from '../editor/sync.ts';
import { pdfLink } from '../pdfLink.ts';
import type { PdfAsk } from '../pdfLink.ts';
import { followSetting, onFollowChange, setFollowSetting } from '../settings.ts';
import { boxesOf, endBefore } from '../sync/boxes.ts';
import type { Placing } from '../sync/boxes.ts';
import { asOneFile, blockAtLine, keepFor, linesOf, listsIn } from '../sync/lines.ts';
import type { PaneSync, PdfMark, PdfSpot } from '../sync/marks.ts';
import { textIn } from '../sync/pdfText.ts';
import { gunzip, lineAt, readSynctex, tagOf } from '../sync/synctex.ts';
import type { PageRect, Synctex } from '../sync/synctex.ts';
import { loadPdf } from './PdfView.tsx';
import { headingKey, setPrinted } from '../editor/printed.ts';
import { restyledHeadings } from '../latex/headingStyle.ts';
import { definedBy, preambleIn, unpack } from '../latex/inputs.ts';
import { cutOut } from '../sync/cut.ts';
import type { ReadPdf } from './PdfView.tsx';

interface Loaded {
  pdf: ShownPdf;
  sync: Synctex;
  tag: number; // the build copy's, in the record
}

interface Place {
  rects: PageRect[];
  pdf: number;
  kind: string;
}

let serial = 0;

const within = (r: PageRect, spot: PdfSpot) => r.page === spot.page && spot.y >= r.y && spot.y <= r.y + r.h;

export function useSync(opts: {
  editor: Editor | null;
  pdf: ShownPdf | null;
  read: (pdf: string) => Promise<Uint8Array>; // the SyncTeX record of a PDF
  readPdf: ReadPdf;
  mainPreamble?: string; // for a chapter opened by itself: its main file's
  note: (text: string) => void;
  focusWindow: () => void; // a pick from Page's PDF window brings the document's window forward
}): PaneSync {
  const { editor, pdf, read, readPdf, mainPreamble, note, focusWindow } = opts;
  const [mark, setMark] = useState<PdfMark | null>(null);
  const [hover, setHover] = useState<PdfMark | null>(null);
  // Follow cursor, kept for every document (his pick of 2026-12-09); no bar
  // until the setting is read.
  const [follow, setFollowShown] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void followSetting().then((on) => live && setFollowShown(on));
    const stop = onFollowChange(setFollowShown);
    return () => {
      live = false;
      stop();
    };
  }, []);
  const setFollow = useCallback((on: boolean) => {
    setFollowShown(on);
    void setFollowSetting(on).catch(() => {});
  }, []);
  const pdfNow = useRef(pdf);
  useLayoutEffect(() => {
    pdfNow.current = pdf;
  }, [pdf]);

  // The record of each PDF, read once (the two newest kept).
  const records = useRef(new Map<number, Promise<Loaded | null>>());
  const load = useCallback(
    (p: ShownPdf | null): Promise<Loaded | null> => {
      if (!p?.source || !p.layout) return Promise.resolve(null);
      let got = records.current.get(p.serial);
      if (!got) {
        const source = p.source;
        got = read(p.path)
          .then(gunzip)
          .then((text) => {
            const sync = readSynctex(text);
            const tag = tagOf(sync, source);
            if (tag === null) return null;
            const raw: { id: string; latex: string }[] = [];
            if (p.doc instanceof PMNode) p.doc.descendants((n) => void (n.type.name === 'raw' && raw.push({ id: n.attrs.id, latex: n.attrs.latex })));
            return { pdf: p, sync: asOneFile(sync, tag, source, p.layout!, listsIn(raw, p.layout!)), tag };
          })
          .catch(() => null);
        records.current.set(p.serial, got);
        for (const old of [...records.current.keys()].sort((a, b) => b - a).slice(2)) records.current.delete(old);
      }
      return got;
    },
    [read],
  );
  // Read as soon as there is a PDF, so the first click goes at once.
  useEffect(() => void load(pdf), [load, pdf]);

  const kindOf = useCallback((id: string) => (editor ? (findBlock(editor.state.doc, id)?.node.type.name ?? 'paragraph') : 'paragraph'), [editor]);

  // What src/sync/boxes.ts needs: the blocks as they are now, and the text
  // on a line of the PDF, which pdf.js reads (only for a line that may be a
  // paragraph's last).
  const placing = useCallback(
    (got: Loaded): Placing => ({
      sync: got.sync,
      tag: got.tag,
      layout: got.pdf.layout!,
      block: (id) => {
        const found = editor ? findBlock(editor.state.doc, id) : null;
        return found ? { text: found.node.isTextblock, letters: blockLetters(found.node, found.pos) } : null;
      },
      textIn: (r) =>
        loadPdf(got.pdf, readPdf)
          .then((d) => d.getPage(r.page))
          .then((page) => textIn(page, r))
          .catch(() => ''),
    }),
    [editor, readPdf],
  );

  // Raw LaTeX, and headings the document restyles, shown as printed: each
  // one's piece of a new PDF, keyed by the block as it was compiled, so a
  // block changed since shows its text (src/editor/printed.ts).
  useEffect(() => {
    if (!editor || !pdf?.layout || !(pdf.doc instanceof PMNode)) return;
    const { layout, doc: compiled } = pdf;
    const { main, files } = unpack(pdf.text ?? '');
    const restyled = restyledHeadings(definedBy({ within: mainPreamble, files }, preambleIn(main)) ?? '');
    const keys = new Map<string, string>();
    for (const { id } of [...layout.blocks, ...(layout.inner ?? [])]) {
      const node = findBlock(compiled, id)?.node;
      if (node?.type.name === 'raw') keys.set(id, String(node.attrs.latex));
      else if (node?.type.name === 'heading' && restyled.has(node.attrs.level)) keys.set(id, headingKey(node));
    }
    let live = true;
    void (async () => {
      const got = await load(pdf);
      if (!got || !live) return;
      const p = placing(got);
      const rects = new Map<string, PageRect[]>();
      for (const id of keys.keys()) rects.set(id, await boxesOf(p, id));
      const file = await loadPdf(pdf, readPdf);
      if (!live) return;
      const parts = await cutOut(file, rects, got.sync, got.tag);
      if (live) setPrinted(editor, new Map([...keys].map(([id, key]) => [id, { key, parts: parts.get(id) ?? [] }])));
    })().catch(() => {});
    return () => {
      live = false;
    };
  }, [editor, pdf, load, placing, readPdf, mainPreamble]);

  // Where block `id` is in the PDF. A block put in since the PDF was made
  // isn't in it: the block before it that is stands in.
  const placeOf = useCallback(
    async (id: string): Promise<Place | null> => {
      const got = await load(pdfNow.current);
      if (!got || !editor) return null;
      const layout = got.pdf.layout!;
      const ids = blockIds(editor.state.doc);
      let i = ids.indexOf(id);
      let shown = id;
      while (!linesOf(layout, shown) && i > 0) shown = ids[--i];
      if (!linesOf(layout, shown)) return null;
      const rects = await boxesOf(placing(got), shown);
      return rects.length ? { rects, pdf: got.pdf.serial, kind: kindOf(id) } : null;
    },
    [editor, load, placing, kindOf],
  );

  // The block at a spot of the PDF, and where in it (0 to 1) the spot's
  // line is, from which of its boxes holds it; `first` when the record gave
  // the block's first line. A paragraph's last line, set alone before a
  // display, is the paragraph's (src/sync/boxes.ts).
  const blockAt = useCallback(
    async (spot: PdfSpot): Promise<{ id: string; near?: number; first: boolean; place: Place } | null> => {
      const got = await load(pdfNow.current);
      if (!got) return null;
      const layout = got.pdf.layout!;
      const at = lineAt(got.sync, spot.page, spot.x, spot.y, keepFor(layout, got.tag));
      let id = at ? blockAtLine(layout, at.line) : null;
      if (!id) return null;
      const p = placing(got);
      let first = at!.line === linesOf(layout, id)!.from;
      if (first) {
        const end = await endBefore(p, id);
        if (end && within(end.rect, spot)) {
          id = end.id;
          first = false;
        }
      }
      const rects = await boxesOf(p, id);
      const i = rects.findIndex((r) => within(r, spot));
      return { id, near: i >= 0 ? (i + 0.5) / rects.length : undefined, first, place: { rects, pdf: got.pdf.serial, kind: kindOf(id) } };
    },
    [load, placing, kindOf],
  );

  // The block a spot of the PDF goes to: the one found, or the text block
  // before it when the spot is that block's last words (a paragraph's last
  // words before a displayed equation come back as the equation's;
  // src/editor/sync.ts, textBefore).
  const reached = useCallback(
    async (spot: PdfSpot): Promise<{ id: string; near?: number; place: Place | null } | null> => {
      const got = await blockAt(spot);
      if (!got || !editor) return null;
      const before = got.first && spot.after ? textBefore(editor.state.doc, got.id, spot.after) : null;
      return before ? { id: before, near: 1, place: await placeOf(before) } : got;
    },
    [editor, blockAt, placeOf],
  );

  const pick = useCallback(
    async (spot: PdfSpot) => {
      if (!editor) return;
      const got = await reached(spot);
      if (got && !revealBlock(editor.view, got.id, { before: spot.before, after: spot.after, near: got.near })) note('That part of the PDF is no longer in the document');
    },
    [editor, reached, note],
  );

  const pointed = useRef<string | null>(null);
  const point = useCallback(
    async (spot: PdfSpot | null) => {
      if (!spot) {
        pointed.current = null;
        setHover(null);
        return;
      }
      const got = await reached(spot);
      const id = got?.id ?? null;
      if (id === pointed.current) return;
      pointed.current = id;
      const place = got?.place;
      setHover(place ? { serial: ++serial, pdf: place.pdf, rects: place.rects, kind: place.kind, scroll: false } : null);
    },
    [reached],
  );

  // The bar follows the block the cursor is in, and the PDF scrolls to it
  // when it isn't in view; again when a new PDF comes.
  const followed = useRef<{ id: string | null; pdf: number | null }>({ id: null, pdf: null });
  useEffect(() => {
    if (!editor) return;
    if (!follow) {
      followed.current = { id: null, pdf: null };
      return;
    }
    const update = () => {
      const id = blockAtCursor(editor.state);
      const now = pdfNow.current?.serial ?? null;
      if (id === followed.current.id && now === followed.current.pdf) return;
      followed.current = { id, pdf: now };
      if (!id) return;
      void placeOf(id).then((place) => {
        if (followed.current.id !== id) return;
        setMark(place ? { serial: ++serial, pdf: place.pdf, rects: place.rects, kind: place.kind, scroll: true } : null);
      });
    };
    update();
    editor.on('selectionUpdate', update);
    editor.on('update', update);
    return () => {
      editor.off('selectionUpdate', update);
      editor.off('update', update);
    };
  }, [editor, follow, placeOf, pdf?.serial]);

  // Page's PDF window: what it draws, sent whenever it changes and when it
  // opens (so it opens at the cursor's block). The bar only while following.
  const shown = follow ? mark : null;
  const state = useMemo(() => ({ mark: shown, hover, follow: follow === true }), [shown, hover, follow]);
  const stateNow = useRef(state);
  const handlers = useRef({ pick, point, setFollow });
  useLayoutEffect(() => {
    stateNow.current = state;
    handlers.current = { pick, point, setFollow };
  }, [state, pick, point, setFollow]);
  useEffect(() => pdfLink.sendSync(state), [state]);
  useEffect(() => {
    const stopAsk = pdfLink.onAsk((ask: PdfAsk) => {
      const h = handlers.current;
      if (ask.type === 'pick') {
        focusWindow();
        void h.pick(ask.spot);
      } else if (ask.type === 'point') void h.point(ask.spot);
      else h.setFollow(ask.on);
    });
    const stopReady = pdfLink.onReady(() => pdfLink.sendSync(stateNow.current));
    return () => {
      stopAsk();
      stopReady();
    };
  }, [focusWindow]);

  return useMemo<PaneSync>(() => ({ ...state, pick: (s) => void pick(s), point: (s) => void point(s), setFollow }), [state, pick, point, setFollow]);
}
