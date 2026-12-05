// Page's PDF window (docs/SPEC.md, "The main window"): the PDF pane alone,
// filling a window of its own, fed by the main window (src/pdfLink.ts).

import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { devBuilder, tauriBuilder } from './compile/backend.ts';
import type { Builder } from './compile/backend.ts';
import { pdfLink } from './pdfLink.ts';
import type { PdfShown } from './pdfLink.ts';
import { PdfPane, usePdf } from './view/PdfView.tsx';
import { PdfNote } from './view/PdfNote.tsx';

const tauri = isTauri();
const builder: Builder = tauri ? tauriBuilder : devBuilder([]);
const read = (path: string) => builder.readPdf(path);

export function PdfWindow() {
  const [shown, setShown] = useState<PdfShown | null>(null);
  const doc = usePdf(shown?.pdf ?? null, read);

  useEffect(() => {
    const stop = pdfLink.onShown(setShown);
    pdfLink.ready();
    return stop;
  }, []);

  const pdfName = shown ? shown.name.replace(/\.tex$/, '') + '.pdf' : 'PDF';
  useEffect(() => {
    document.title = pdfName;
    if (tauri) void getCurrentWindow().setTitle(pdfName);
  }, [pdfName]);

  return (
    <div className="app pdf-window">
      <PdfPane
        name={shown?.name ?? ''}
        doc={doc}
        empty={shown ? <PdfNote state={shown.note} onNoTex={() => void builder.openMacTeXPage()} /> : <div className="pdf-note muted">Waiting for the document…</div>}
      />
    </div>
  );
}
