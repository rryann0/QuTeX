// Page's PDF window (docs/SPEC.md, "The main window"): the PDF pane alone,
// filling a window of its own, fed by the main window (src/pdfLink.ts).
// Going to the text (v0.5 step 3) is worked out by the document's window:
// this one passes on where it was clicked and draws the marks it gets back.

import { useEffect, useMemo, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { devBuilder, tauriBuilder } from './compile/backend.ts';
import type { Builder } from './compile/backend.ts';
import { pdfLink } from './pdfLink.ts';
import type { PdfShown, PdfSyncState } from './pdfLink.ts';
import type { PaneSync } from './sync/marks.ts';
import { PdfPane, usePdf } from './view/PdfView.tsx';
import { setWindowTitle } from './view/title.ts';
import { PdfNote } from './view/PdfNote.tsx';

const tauri = isTauri();
const builder: Builder = tauri ? tauriBuilder : devBuilder([]);
const read = (path: string) => builder.readPdf(path);

export function PdfWindow() {
  const [shown, setShown] = useState<PdfShown | null>(null);
  const [synced, setSynced] = useState<PdfSyncState | null>(null);
  const doc = usePdf(shown?.pdf ?? null, read);

  useEffect(() => {
    const stops = [pdfLink.onShown(setShown), pdfLink.onSync(setSynced)];
    pdfLink.ready();
    return () => stops.forEach((stop) => stop());
  }, []);

  const pdfName = shown ? shown.name.replace(/\.tex$/, '') + '.pdf' : 'PDF';
  useEffect(() => {
    setWindowTitle(pdfName);
  }, [pdfName]);

  const sync = useMemo<PaneSync | undefined>(
    () =>
      synced
        ? {
            ...synced,
            pick: (spot) => pdfLink.ask({ type: 'pick', spot }),
            point: (spot) => pdfLink.ask({ type: 'point', spot }),
            setFollow: (on) => pdfLink.ask({ type: 'follow', on }),
          }
        : undefined,
    [synced],
  );

  return (
    <div className="app pdf-window">
      <PdfPane
        name={shown?.name ?? ''}
        doc={doc}
        empty={shown ? <PdfNote state={shown.note} onNoTex={() => void builder.openMacTeXPage()} /> : <div className="pdf-note muted">Waiting for the document…</div>}
        sync={sync}
      />
    </div>
  );
}
