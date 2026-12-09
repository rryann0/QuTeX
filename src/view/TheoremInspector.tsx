// A theorem block in Three panes' Selected block (docs/SPEC.md, "Theorem"):
// its kind, note and label, and the LaTeX it writes.

import type { Editor } from '@tiptap/core';
import { ScrollText, Square } from 'lucide-react';
import { KindSelect, TheoremFields } from '../editor/views/TheoremView.tsx';
import { CodeBox } from './CodeBox.tsx';

export interface TheoremShown {
  env: string;
  title: string;
  number: string;
  note: string | null;
  label: string | null;
}

export function TheoremInspector(props: { editor: Editor; id: string; theorem: TheoremShown; latex: string }) {
  const { editor, id, theorem: t } = props;
  return (
    <section className="inspector" aria-label="Selected block">
      <div className="insp-h">
        {t.title === 'Proof' ? <Square size={16} aria-hidden /> : <ScrollText size={16} aria-hidden />}
        <span className="pane-title" data-kind="Theorem">
          {t.title}
        </span>
        {t.number && <span className="muted">{t.number}</span>}
      </div>
      <label className="field">
        <span>Kind</span>
        <KindSelect editor={editor} id={id} env={t.env} />
      </label>
      <div className="field-row">
        <TheoremFields editor={editor} id={id} note={t.note} label={t.label} />
      </div>
      <div className="field">
        <span>LaTeX it writes</span>
        <CodeBox source={props.latex} label={`LaTeX the ${t.title.toLowerCase()} writes`} />
      </div>
    </section>
  );
}
