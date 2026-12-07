// The References block in Three panes' Selected block tab: what Page's
// toolbar on the block has (Edit references, the Style menu for a .bib),
// where the references are, and the LaTeX the block writes.

import { useContext } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { BookMarked } from 'lucide-react';
import { referencesAt } from '../editor/references.ts';
import { CircuitContext } from '../editor/views/circuitContext.ts';
import { StyleMenu, whereLine } from '../editor/views/ReferencesView.tsx';
import { CodeBox } from './CodeBox.tsx';

export function ReferencesInspector({ editor, latex }: { editor: Editor; latex: string }) {
  const refs = useContext(CircuitContext)?.references ?? null;
  const data = useEditorState({
    editor,
    selector: ({ editor: e }) => referencesAt(e.state)?.data ?? null,
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  if (!data) return null;
  return (
    <section className="inspector" aria-label="Selected block">
      <div className="insp-h">
        <BookMarked size={16} aria-hidden className="refs-icon" />
        <span className="pane-title" data-kind="References">
          References
        </span>
      </div>
      <p className="muted refs-where">{whereLine(data, refs)}.</p>
      <div className="insp-actions">
        <button type="button" tabIndex={0} className="text-btn primary" onClick={() => refs?.openPanel()}>
          Edit references
        </button>
      </div>
      {data.form === 'bib' && (
        <div className="insp-actions">
          <StyleMenu editor={editor} data={data} refs={refs} />
        </div>
      )}
      <div className="field">
        <span>LaTeX it writes</span>
        <CodeBox source={latex} label="LaTeX the block writes" />
      </div>
    </section>
  );
}
