// Page's PDF window gets its PDF from its document's window (docs/SPEC.md,
// "The main window": the PDF opens in its own window, which can go on
// another screen). The document's window sends what the PDF window shows
// whenever it changes, and again when the PDF window says it has opened. In
// the app this goes through Tauri's events, from `doc-<n>` to `pdf-<n>` and
// back (a window for each document, v0.4 step 4); in a plain browser (the
// checks in scripts/), between two tabs.

import { isTauri } from '@tauri-apps/api/core';
import { emitTo } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { listenHere } from './file/windows.ts';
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

// This window's partner: `pdf-<n>` for `doc-<n>`, and back.
function partner(): string | null {
  try {
    const label = getCurrentWebviewWindow().label;
    if (label.startsWith('doc-')) return `pdf-${label.slice(4)}`;
    if (label.startsWith('pdf-')) return `doc-${label.slice(4)}`;
  } catch {
    // no window to name (the security-policy check)
  }
  return null;
}

function tauriLink(): PdfLink {
  const off = (p: Promise<() => void>) => () => void p.then((stop) => stop());
  const to = (event: string, payload?: unknown) => {
    const label = partner();
    if (label) void emitTo(label, event, payload).catch(() => {});
  };
  return {
    send: (shown) => to(SHOWN, shown),
    onReady: (f) => off(listenHere(READY, () => f())),
    onShown: (f) => off(listenHere<PdfShown>(SHOWN, (e) => f(e.payload))),
    ready: () => to(READY),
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
