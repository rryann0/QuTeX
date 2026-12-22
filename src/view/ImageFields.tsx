// An image figure's buttons and fields (docs/SPEC.md, "Figure"; his pick of
// look A in v0.3's round 1): Replace…, the width as Half, 80% and Full, and
// in Settings the label, placement, a slider for any other width and where
// the file is. Shared by Page's toolbar on the block and Three panes'
// Selected block.

import { useContext } from 'react';
import type { Editor } from '@tiptap/core';
import { Replace } from 'lucide-react';
import { WIDTHS } from '../latex/image.ts';
import type { WidthUnit } from '../latex/model.ts';
import { changeImage } from '../editor/images.ts';
import { CircuitContext } from '../editor/views/circuitContext.ts';
import { FigureFields } from './CircuitFields.tsx';
import type { FigureAttrs } from './CircuitFields.tsx';

export interface ImageAttrs extends FigureAttrs {
  path: string;
  width: number | null;
  unit: WidthUnit;
  float?: 'table' | null; // in a table float: numbered as a table
}

const keep = (e: React.MouseEvent) => e.preventDefault();

export function ReplaceButton({ id, className }: { id: string; className?: string }) {
  const ctx = useContext(CircuitContext);
  if (!ctx) return null;
  return (
    <button type="button" tabIndex={0} className={className} title="Pick another image; it is copied into figures/" onMouseDown={keep} onClick={() => ctx.images.replace(id)}>
      <Replace size={14} aria-hidden /> Replace…
    </button>
  );
}

// Half, 80% and Full. A width read from a file that is none of these leaves
// all three unpressed; the slider in Settings shows it.
export function WidthButtons({ editor, attrs }: { editor: Editor; attrs: ImageAttrs }) {
  return (
    <span className="width-pick">
      <span className="tb-label" id={`w-${attrs.id}`}>
        Width
      </span>
      <span className="seg-pick" role="radiogroup" aria-labelledby={`w-${attrs.id}`}>
        {WIDTHS.map((w) => (
          <button
            key={w.label}
            type="button"
            tabIndex={0}
            role="radio"
            aria-checked={attrs.width !== null && Math.abs(attrs.width - w.value) < 1e-9}
            title={`${Math.round(w.value * 100)}% of the text width`}
            onMouseDown={keep}
            onClick={() => changeImage(editor.view, attrs.id, { width: w.value })}
          >
            {w.label}
          </button>
        ))}
      </span>
    </span>
  );
}

// What the width is a share of, in words.
function shareOf(unit: WidthUnit, wide: boolean, twoColumn: boolean): string {
  if (!twoColumn || wide) return 'of the text width';
  return unit === 'textwidth' ? 'of the text width (both columns)' : 'of the column’s width';
}

// Any width from 10% to 100%, in steps of 5. A width read from a file stays
// as it is until the slider moves.
export function WidthSlider({ editor, attrs }: { editor: Editor; attrs: ImageAttrs }) {
  const ctx = useContext(CircuitContext);
  const share = attrs.width === null ? null : Math.round(attrs.width * 100);
  const words = share === null ? 'the image’s own size' : `${share}% ${shareOf(attrs.unit, attrs.wide, ctx?.twoColumn ?? false)}`;
  return (
    <label className="field width-slider" onMouseDown={(e) => e.stopPropagation()}>
      <span>Width: {words}</span>
      <input
        type="range"
        tabIndex={0}
        name="width"
        min={10}
        max={100}
        step={5}
        value={Math.min(100, share ?? 100)}
        aria-valuetext={words}
        onChange={(e) => changeImage(editor.view, attrs.id, { width: Number(e.target.value) / 100 })}
      />
    </label>
  );
}

// Where the figure's file is.
export function FileLine({ path }: { path: string }) {
  const outside = path.startsWith('../') || path.startsWith('/');
  return (
    <p className="file-line">
      File <code>{path}</code> {outside ? 'outside the document’s folder' : 'in the document’s folder'}
    </p>
  );
}

// Page's settings panel: Label and Placement, the slider, the file, and
// Full width in a two-column document.
export function ImageSettings({ editor, attrs }: { editor: Editor; attrs: ImageAttrs }) {
  return (
    <>
      <FigureFields editor={editor} attrs={attrs} />
      <WidthSlider editor={editor} attrs={attrs} />
      <FileLine path={attrs.path} />
    </>
  );
}
