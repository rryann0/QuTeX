// An image figure in Three panes' Selected block (docs/SPEC.md, "Figure";
// round 1's look A): Replace… and the width as Half, 80% and Full; the
// caption, label and placement; a slider for any other width; where the file
// is; and the LaTeX it writes.

import { useContext } from 'react';
import type { Editor } from '@tiptap/core';
import { Image } from 'lucide-react';
import { CircuitContext } from '../editor/views/circuitContext.ts';
import { CodeBox } from './CodeBox.tsx';
import { CaptionField, LabelField, PlacementField, WideField } from './CircuitFields.tsx';
import { FileLine, ReplaceButton, WidthButtons, WidthSlider } from './ImageFields.tsx';
import type { ImageAttrs } from './ImageFields.tsx';

export function ImageInspector(props: { editor: Editor; attrs: ImageAttrs; figure: string; caption: string; latex: string }) {
  const { editor, attrs } = props;
  const ctx = useContext(CircuitContext);
  return (
    <section className="inspector" aria-label="Selected block">
      <div className="insp-h">
        <Image size={16} aria-hidden />
        <span className="pane-title" data-kind="Image">
          Image
        </span>
        {props.figure && <span className="muted">{props.attrs.float === 'table' ? 'Table' : 'Figure'} {props.figure}</span>}
      </div>
      <div className="insp-actions">
        <ReplaceButton id={attrs.id} className="text-btn primary" />
        <WidthButtons editor={editor} attrs={attrs} />
      </div>
      <CaptionField key={`c-${attrs.id}`} editor={editor} id={attrs.id} caption={props.caption} />
      <div className="field-row">
        <LabelField key={`l-${attrs.id}`} editor={editor} attrs={attrs} />
        <PlacementField editor={editor} attrs={attrs} />
      </div>
      {(ctx?.twoColumn || attrs.wide) && <WideField editor={editor} attrs={attrs} />}
      <WidthSlider editor={editor} attrs={attrs} />
      <FileLine path={attrs.path} />
      <div className="field">
        <span>LaTeX it writes</span>
        <CodeBox source={props.latex} label="LaTeX the image figure writes" />
      </div>
    </section>
  );
}
