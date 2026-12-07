// A Bloch sphere in Three panes' Selected block (docs/SPEC.md, "Bloch
// sphere"; round 1's look A): where its state comes from, the note when its
// circuit has changed since, the caption, label and placement, the width,
// where the file is, and the LaTeX it writes.

import { useContext, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { Orbit } from 'lucide-react';
import { CircuitContext } from '../editor/views/circuitContext.ts';
import { FromCircuitNote, useFromCircuit } from '../editor/views/BlochView.tsx';
import { storageOf } from '../editor/plugins.ts';
import { CodeBox } from './CodeBox.tsx';
import { CaptionField, LabelField, PlacementField, WideField } from './CircuitFields.tsx';
import { FileLine, WidthSlider } from './ImageFields.tsx';
import { BlochStateFields } from './BlochFields.tsx';
import type { BlochAttrs } from './BlochFields.tsx';

export function BlochInspector(props: { editor: Editor; attrs: BlochAttrs; figure: string; caption: string; latex: string }) {
  const { editor, attrs } = props;
  const ctx = useContext(CircuitContext);
  // A new sphere: the state's box is ready to type in.
  const [opening] = useState(() => storageOf(editor.storage).openOnMount.delete(attrs.id));
  const from = useFromCircuit(editor, attrs.state, attrs.vector);
  return (
    <section className="inspector" aria-label="Selected block">
      <div className="insp-h">
        <Orbit size={16} aria-hidden />
        <span className="pane-title" data-kind="Bloch sphere">
          Bloch sphere
        </span>
        {props.figure && <span className="muted">Figure {props.figure}</span>}
      </div>
      <FromCircuitNote editor={editor} id={attrs.id} state={attrs.state} from={from} />
      <BlochStateFields editor={editor} attrs={attrs} autoFocus={opening} />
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
        <CodeBox source={props.latex} label="LaTeX the Bloch sphere writes" />
      </div>
    </section>
  );
}
