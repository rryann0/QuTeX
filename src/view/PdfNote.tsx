// What the PDF pane (and Page's PDF window) shows before there is a PDF to
// show: compiling, TeX's errors to fix first, a compile that failed, or no
// TeX on this Mac.

import type { StateKind } from '../compile/status.ts';
import { NO_TEX } from '../compile/status.ts';

export interface NoteState {
  kind: StateKind;
  failure: string | null;
}

export function PdfNote({ state, onNoTex }: { state: NoteState; onNoTex: () => void }) {
  switch (state.kind) {
    case 'no-tex':
      return (
        <div className="pdf-note">
          <p>{NO_TEX.text}</p>
          <button type="button" tabIndex={0} className="text-btn bordered" onClick={onNoTex}>
            {NO_TEX.open}
          </button>
        </div>
      );
    case 'fetching':
      return <div className="pdf-note muted">Downloading TeX files. The first PDF takes longer; after it, QuTeX compiles without the internet.</div>;
    case 'busy':
    case 'unknown':
      return <div className="pdf-note muted">Compiling…</div>;
    case 'errors':
      return <div className="pdf-note muted">The PDF appears once TeX’s errors are fixed.</div>;
    case 'failed':
      return <div className="pdf-note muted">{state.failure}</div>;
    default:
      return <div className="pdf-note muted">No PDF yet.</div>;
  }
}
