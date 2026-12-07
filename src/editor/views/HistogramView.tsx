// A histogram block (docs/SPEC.md, "Histogram"; round 1's look A, his pick
// of 2026-12-06): the circuit's outcomes drawn by TeX with pgfplots,
// compiled on its own as a circuit's picture is, then "Figure n:" and the
// caption, typed here like a paragraph. Selected in Page, it has a toolbar:
// Run again, Copy as pgfplots, Save as .tex figure, and Settings, which opens
// its settings under it. In Three panes those are in the right pane. When its
// circuit no longer gives its numbers, a note says so above the picture,
// which fades, until Run again.

import { useContext, useState } from 'react';
import { NodeViewContent, NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { standaloneHistogram } from '../../latex/histogram.ts';
import type { Editor } from '@tiptap/core';
import type { HistogramData } from '../../latex/model.ts';
import { histogramData } from '../histograms.ts';
import { LabelField, PlacementField, WideField } from '../../view/CircuitFields.tsx';
import {
  BarsField,
  CountsOfField,
  DecimalsField,
  HistogramCopySave,
  ReversedField,
  RunAgainButton,
  SeedField,
  ShotsField,
  StaleNote,
  outOfDate,
  useFreshness,
} from '../../view/HistogramFields.tsx';
import type { Freshness } from '../../view/HistogramFields.tsx';
import { CircuitContext } from './circuitContext.ts';
import { keepFocusInView, selectBlock } from './blockView.ts';
import { TexPicture } from './TexPicture.tsx';

const PICTURE = {
  label: 'Histogram of the outcomes, drawn by TeX with pgfplots',
  drawing: 'Drawing the histogram…',
  failed: 'TeX couldn’t draw this histogram:',
};

// The settings under Page's toolbar (round 1's look A): Label and Placement,
// Shots and Seed for a run, Bars show and Outcomes written, the decimals when
// the bars show chances, Full width in two columns, and Counts of when its
// circuit isn't in the document.
export function HistogramSettings({ editor, id, d, f }: { editor: Editor; id: string; d: HistogramData; f: Freshness }) {
  const ctx = useContext(CircuitContext);
  const attrs = { id, label: d.label ?? null, placement: d.placement, wide: d.wide };
  return (
    <>
      {f.kind === 'no-circuit' && (
        <div className="field-row">
          <CountsOfField editor={editor} d={d} id={id} />
          <span className="field-gap" />
        </div>
      )}
      <div className="field-row">
        <LabelField editor={editor} attrs={attrs} />
        <PlacementField editor={editor} attrs={attrs} />
      </div>
      {d.bars !== 'exact' && (
        <div className="field-row">
          <ShotsField key={`s-${id}`} editor={editor} d={d} id={id} />
          <SeedField key={`r-${id}`} editor={editor} d={d} id={id} />
        </div>
      )}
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
    </>
  );
}

export function HistogramView({ node, editor, getPos, decorations }: ReactNodeViewProps) {
  const ctx = useContext(CircuitContext);
  const id = node.attrs.id as string;
  const d = histogramData(node);
  const figure = (decorations.find((x) => x.spec?.figure !== undefined)?.spec.figure ?? '') as string;
  const current = decorations.some((x) => x.spec?.current);
  const [settings, setSettings] = useState(false);
  const f = useFreshness(editor, id);
  const tools = current && ctx?.layout === 'page';
  // A click on the picture selects the whole figure; the caption takes the cursor.
  const select = (e: React.MouseEvent) => {
    e.preventDefault();
    selectBlock(editor.view, getPos());
  };
  if (!d) return <NodeViewWrapper />;
  return (
    <NodeViewWrapper className="b-histogram-view">
      {tools && (
        <div className="circuit-tools" contentEditable={false} onFocus={keepFocusInView}>
          <div className="block-toolbar" role="toolbar" aria-label="Histogram block">
            <RunAgainButton editor={editor} id={id} />
            <span className="sep" />
            <HistogramCopySave editor={editor} id={id} />
            <span className="sep" />
            <button
              type="button"
              tabIndex={0}
              aria-expanded={settings}
              title="Label, placement, shots and more"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSettings(!settings)}
            >
              <SlidersHorizontal size={14} aria-hidden /> Settings <ChevronDown size={13} aria-hidden />
            </button>
          </div>
          {settings && (
            <div className="circuit-settings" role="group" aria-label="Figure settings">
              <HistogramSettings editor={editor} id={id} d={d} f={f} />
            </div>
          )}
        </div>
      )}
      <StaleNote editor={editor} id={id} d={d} f={f} />
      <div className={outOfDate(f) ? 'fig-picture faded' : 'fig-picture'} contentEditable={false} onMouseDown={select}>
        {ctx && <TexPicture made={{ tex: standaloneHistogram(d) }} what={PICTURE} />}
      </div>
      <div className={node.content.size === 0 ? 'fig-caption empty' : 'fig-caption'}>
        {/* LaTeX numbers a figure at its caption, so one with none has no number. */}
        {figure && (
          <span className="fl" contentEditable={false}>
            Figure {figure}:
          </span>
        )}
        <NodeViewContent<'span'> as="span" className="caption-text" />
        {node.content.size === 0 && (
          <span className="caption-hint" contentEditable={false}>
            Type a caption
          </span>
        )}
      </div>
    </NodeViewWrapper>
  );
}
