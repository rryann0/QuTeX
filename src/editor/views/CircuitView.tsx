// A circuit block (docs/SPEC.md, "Circuit"; the approved mockups,
// mockups/src/Blocks.tsx): the circuit's picture, compiled by TeX on its own,
// then "Figure n:" and the caption, typed here like a paragraph. Selected in
// Page, it has a toolbar: Edit circuit, Run (v0.3), Copy as quantikz, Save as
// .tex figure, and Settings, which opens Label, Placement and Full width under it
// (decision of 2026-12-05). In Three panes those are in the right pane. A
// double click on the picture also opens the circuit editor.

import { useContext, useRef, useState } from 'react';
import { NodeViewContent, NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { standaloneTex } from '../../latex/circuit.ts';
import { CopySave, EditCircuitButton, FigureFields } from '../../view/CircuitFields.tsx';
import type { CircuitAttrs } from '../../view/CircuitFields.tsx';
import { CircuitContext } from './circuitContext.ts';
import { keepFocusInView, selectBlock } from './blockView.ts';
import { TexPicture } from './TexPicture.tsx';
import type { Made } from './TexPicture.tsx';
import { RunCircuitButton } from '../../view/HistogramFields.tsx';

function useTex(qasm: string): Made {
  try {
    return { tex: standaloneTex(qasm) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

const CIRCUIT_PICTURE = { label: 'Circuit, compiled by TeX from its quantikz', drawing: 'Drawing the circuit…', failed: 'TeX couldn’t draw this circuit:' };

// The picture of the circuit: TeX's PDF, drawn by pdf.js.
function CircuitPicture({ qasm }: { qasm: string }) {
  return <TexPicture made={useTex(qasm)} what={CIRCUIT_PICTURE} />;
}

export function CircuitView({ node, editor, getPos, decorations }: ReactNodeViewProps) {
  const ctx = useContext(CircuitContext);
  const a = node.attrs as CircuitAttrs & { marker: string };
  const figure = (decorations.find((d) => d.spec?.figure !== undefined)?.spec.figure ?? '') as string;
  const current = decorations.some((d) => d.spec?.current);
  const [settings, setSettings] = useState(false);
  const tools = current && ctx?.layout === 'page';
  // A click on the picture selects the whole figure; the caption takes the cursor.
  const pressed = useRef(-Infinity);
  const select = (e: React.MouseEvent) => {
    e.preventDefault();
    pressed.current = e.timeStamp;
    selectBlock(editor.view, getPos());
  };
  // A double click on the picture opens the circuit editor. The first click
  // selects the figure, and the toolbar it shows pushes the picture down, so
  // the second can land above it: a double click counts if it began on the
  // picture, wherever it ends but on a button, a field or the caption.
  const doubleClick = (e: React.MouseEvent) => {
    const on = e.target as HTMLElement;
    if (e.timeStamp - pressed.current > 1000 || on.closest('button, input, select, textarea, .circuit-settings, .fig-caption')) return;
    ctx?.edit(a.id);
  };
  return (
    <NodeViewWrapper className="b-circuit-view" onDoubleClick={doubleClick}>
      {tools && (
        <div className="circuit-tools" contentEditable={false} onFocus={keepFocusInView}>
          <div className="block-toolbar" role="toolbar" aria-label="Circuit block">
            <EditCircuitButton id={a.id} className={ctx?.editing === a.id ? 'on' : undefined} />
            <RunCircuitButton editor={editor} id={a.id} />
            <CopySave editor={editor} id={a.id} />
            <span className="sep" />
            <button
              type="button"
              tabIndex={0}
              aria-expanded={settings}
              title="Label, placement and width"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSettings(!settings)}
            >
              <SlidersHorizontal size={14} aria-hidden /> Settings <ChevronDown size={13} aria-hidden />
            </button>
          </div>
          {settings && (
            <div className="circuit-settings" role="group" aria-label="Figure settings">
              <FigureFields editor={editor} attrs={a} />
            </div>
          )}
        </div>
      )}
      <div className="fig-picture" contentEditable={false} onMouseDown={select}>
        {ctx && <CircuitPicture qasm={a.qasm} />}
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
