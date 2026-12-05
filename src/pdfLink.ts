// Page's PDF window gets its PDF from the main window (docs/SPEC.md, "The
// main window": the PDF opens in its own window, which can go on another
// screen). The main window sends what the PDF window shows whenever it
// changes, and again when the PDF window says it has opened. In the app this
// goes through Tauri's events; in a plain browser (the checks in scripts/),
// between two tabs.

import { isTauri } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import type { ShownPdf } from './compile/compiler.ts';
import type { NoteState } from './view/PdfNote.tsx';

export interface PdfShown {
  name: string; // the .tex file's name
  pdf: ShownPdf | null;
  note: NoteState; // what to say while there is no PDF
}

export interface PdfLink {
  send(shown: PdfShown): void; // main window
  onReady(f: () => void): () => void; // main window: the PDF window opened
  onShown(f: (shown: PdfShown) => void): () => void; // PDF window
  ready(): void; // PDF window
}

const SHOWN = 'pdf-shown';
const READY = 'pdf-window-ready';

function tauriLink(): PdfLink {
  const off = (p: Promise<() => void>) => () => void p.then((stop) => stop());
  return {
    send: (shown) => void emitTo('pdf', SHOWN, shown).catch(() => {}),
    onReady: (f) => off(listen(READY, () => f())),
    onShown: (f) => off(listen<PdfShown>(SHOWN, (e) => f(e.payload))),
    ready: () => void emitTo('main', READY).catch(() => {}),
  };
}

function tabLink(): PdfLink {
  const channel = new BroadcastChannel('qutex-pdf');
  const on = (type: string, f: (data: unknown) => void) => {
    const handler = (e: MessageEvent) => e.data?.type === type && f(e.data.value);
    channel.addEventListener('message', handler);
    return () => channel.removeEventListener('message', handler);
  };
  return {
    send: (shown) => channel.postMessage({ type: SHOWN, value: shown }),
    onReady: (f) => on(READY, () => f()),
    onShown: (f) => on(SHOWN, (v) => f(v as PdfShown)),
    ready: () => channel.postMessage({ type: READY }),
  };
}

export const pdfLink: PdfLink = isTauri() ? tauriLink() : tabLink();
