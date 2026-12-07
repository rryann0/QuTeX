// A histogram in Three panes' Selected block (docs/SPEC.md, "Histogram";
// round 1's look A): Run again, Copy as pgfplots and Save as .tex figure; the
// circuit it counts, its shots and seed; the counts as a table; then the
// caption, label and placement, what the bars show, and the LaTeX it writes.

import { useContext } from 'react';
import type { Editor } from '@tiptap/core';
import { ChartColumn } from 'lucide-react';
import { CircuitContext } from '../editor/views/circuitContext.ts';
import { CodeBox } from './CodeBox.tsx';
import { CaptionField, LabelField, PlacementField, WideField } from './CircuitFields.tsx';
import {
  BarsField,
  CountsOfField,
  CountsTable,
  DecimalsField,
  HistogramCopySave,
  ReversedField,
  RunAgainButton,
  SeedField,
  ShotsField,
  StaleNote,
  useFreshness,
  useHistogram,
} from './HistogramFields.tsx';

export function HistogramInspector({ editor, id, figure, caption, latex }: { editor: Editor; id: string; figure: string; caption: string; latex: string }) {
  const ctx = useContext(CircuitContext);
  const d = useHistogram(editor, id);
  const f = useFreshness(editor, id);
  if (!d) return null;
  const attrs = { id, label: d.label ?? null, placement: d.placement, wide: d.wide };
  return (
    <section className="inspector" aria-label="Selected block">
      <div className="insp-h">
        <ChartColumn size={16} aria-hidden />
        <span className="pane-title" data-kind="Histogram">
          Histogram
        </span>
        {figure && <span className="muted">Figure {figure}</span>}
      </div>
      <div className="insp-actions">
        <RunAgainButton editor={editor} id={id} className="text-btn primary" />
        <HistogramCopySave editor={editor} id={id} />
      </div>
      <StaleNote editor={editor} id={id} d={d} f={f} />
      <div className={d.bars === 'exact' ? 'field-row' : 'field-row three'}>
        <CountsOfField editor={editor} d={d} id={id} />
        {d.bars !== 'exact' && <ShotsField key={`s-${id}`} editor={editor} d={d} id={id} />}
        {d.bars !== 'exact' && <SeedField key={`r-${id}`} editor={editor} d={d} id={id} />}
      </div>
      <CountsTable d={d} />
      <CaptionField key={`c-${id}`} editor={editor} id={id} caption={caption} />
      <div className="field-row">
        <LabelField key={`l-${id}`} editor={editor} attrs={attrs} />
        <PlacementField editor={editor} attrs={attrs} />
      </div>
      <div className="field-row">
        <BarsField editor={editor} d={d} id={id} />
        <ReversedField editor={editor} d={d} id={id} />
      </div>
      {d.bars !== 'counts' && (
        <div className="field-row">
          <DecimalsField editor={editor} d={d} id={id} />
          <span className="field-gap" />
        </div>
      )}
      {(ctx?.twoColumn || d.wide) && <WideField editor={editor} attrs={attrs} />}
      <div className="field">
        <span>LaTeX it writes</span>
        <CodeBox source={latex} label="LaTeX the histogram writes" />
      </div>
    </section>
  );
}
