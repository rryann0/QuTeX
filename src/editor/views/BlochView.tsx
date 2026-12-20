// A Bloch sphere block (docs/SPEC.md, "Bloch sphere"; round 1's look A, his
// pick of 2026-12-06): the sphere Qiskit drew for the state, then
// "Figure n:" and the caption, typed here like a paragraph. Selected in Page,
// it has a toolbar: State, which opens where the state comes from under it,
// and Settings, the label, placement, width and file. In Three panes those
// are in the right pane.
//
// Taken from a circuit that has changed since, a note says so above the
// sphere, which fades, until Draw again (his pick of 2026-12-06: it isn't
// drawn again by itself).

import { useContext, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { NodeViewContent, NodeViewWrapper, useEditorState } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { ChevronDown, Orbit, RotateCcw, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import type { BlochState, Vec3 } from '../../latex/model.ts';
import { BlochSettings, BlochStateFields, NoPython, blochAttrs } from '../../view/BlochFields.tsx';
import { changeBloch, fromNow } from '../bloch.ts';
import type { FromNow } from '../bloch.ts';
import { circuitByMarker } from '../histograms.ts';
import { numbersKey, storageOf } from '../plugins.ts';
import { CircuitContext } from './circuitContext.ts';
import { keepFocusInView, selectBlock } from './blockView.ts';
import { ImagePicture } from './ImagePicture.tsx';
import { folderAt } from '../files.ts';
import { useBlochDrawing } from './blochDrawing.ts';

const keep = (e: React.MouseEvent) => e.preventDefault();

// How a sphere taken from a circuit stands with the circuit now, and the
// circuit's figure number, for the note.
export function useFromCircuit(editor: Editor, state: BlochState, vector: Vec3): { now: FromNow; figure: string } | null {
  return useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!('from' in state)) return null;
      const c = circuitByMarker(e.state, state.from);
      const figure = c ? (numbersKey.getState(e.state)?.numbers.figure.get(c.node.attrs.id as string) ?? '') : '';
      const now = fromNow(e.state, state, vector);
      return { now: 'changed' in now ? ({ ...now, steps: [] } as FromNow) : now, figure };
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
}

// Above the sphere when its circuit no longer gives the vector drawn.
export function FromCircuitNote({ editor, id, state, from }: { editor: Editor; id: string; state: BlochState; from: { now: FromNow; figure: string } | null }) {
  if (!from || !('from' in state)) return null;
  const { now, figure } = from;
  const circuit = figure ? `Figure ${figure}` : 'Its circuit';
  let text: string;
  if ('gone' in now) text = `This sphere was taken from a circuit marked ${state.from}, which isn’t in the document. Pick another under State.`;
  else if ('error' in now) text = `The sphere can’t be taken from ${figure ? `Figure ${figure}` : 'its circuit'} now. ${now.error}`;
  else if (now.changed) text = `${circuit} changed after this sphere was drawn, so it no longer shows q${state.qubit} after gate ${state.after}.`;
  else return null;
  const canDraw = 'changed' in now && now.changed;
  return (
    <div className="stale-note" contentEditable={false} role="status">
      <TriangleAlert size={15} aria-hidden />
      <span>{text}</span>
      {canDraw && (
        <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={keep} onClick={() => changeBloch(editor.view, id, { vector: now.vector })}>
          <RotateCcw size={14} aria-hidden /> Draw again
        </button>
      )}
    </div>
  );
}

export function BlochView({ node, editor, getPos, decorations }: ReactNodeViewProps) {
  const ctx = useContext(CircuitContext);
  const attrs = blochAttrs(node.attrs);
  const figure = (decorations.find((x) => x.spec?.figure !== undefined)?.spec.figure ?? '') as string;
  const current = decorations.some((x) => x.spec?.current);
  const page = ctx?.layout === 'page';
  // A new sphere opens its State panel, with the state's box ready (Page;
  // in Three panes the Selected block takes it).
  const [opening] = useState(() => page && storageOf(editor.storage).openOnMount.delete(attrs.id));
  const [panel, setPanel] = useState<'state' | 'settings' | null>(opening ? 'state' : null);
  const tools = current && page;
  const from = useFromCircuit(editor, attrs.state, attrs.vector);
  const { drawing, again, retry } = useBlochDrawing(attrs.path, attrs.vector, (path) => changeBloch(editor.view, attrs.id, { path }));
  const stale = !!from && 'changed' in from.now && from.now.changed;
  // A click on the sphere selects the whole figure; the caption takes the cursor.
  const select = (e: React.MouseEvent) => {
    e.preventDefault();
    selectBlock(editor.view, getPos());
  };
  const picture = (faded: boolean) => (
    <div className={faded ? 'fig-picture faded' : 'fig-picture'} contentEditable={false} onMouseDown={select}>
      <ImagePicture path={attrs.path} folder={folderAt(editor.state.doc, getPos() ?? 0)} width={attrs.width} again={again} />
    </div>
  );
  const note = (text: string, warn = false, retryable = false) => (
    <div className="fig-picture" contentEditable={false} onMouseDown={select}>
      <div className={warn ? 'fig-note warn' : 'fig-note'}>
        {text}
        {retryable && (
          <button type="button" tabIndex={0} className="text-btn bordered fig-note-btn" onMouseDown={keep} onClick={retry}>
            <RotateCcw size={14} aria-hidden /> Try again
          </button>
        )}
      </div>
    </div>
  );
  const caption = (
    <div className={node.content.size === 0 ? 'fig-caption empty' : 'fig-caption'} data-num={figure || undefined}>
      {/* LaTeX numbers a figure at its caption, so one with none has no number. It is
          drawn by the class: a span the cursor can't enter would send ⌘← past it. */}
      <NodeViewContent<'span'> as="span" className="caption-text" />
      {node.content.size === 0 && (
        <span className="caption-hint" contentEditable={false}>
          Type a caption
        </span>
      )}
    </div>
  );
  return (
    <NodeViewWrapper className="b-bloch-view">
      {tools && (
        <div className="circuit-tools" contentEditable={false} onFocus={keepFocusInView}>
          <div className="block-toolbar" role="toolbar" aria-label="Bloch sphere block">
            <button type="button" tabIndex={0} aria-expanded={panel === 'state'} title="Type the state, or take it from a circuit" onMouseDown={keep} onClick={() => setPanel(panel === 'state' ? null : 'state')}>
              <Orbit size={14} aria-hidden /> State <ChevronDown size={13} aria-hidden />
            </button>
            <span className="sep" />
            <button type="button" tabIndex={0} aria-expanded={panel === 'settings'} title="Label, placement, width" onMouseDown={keep} onClick={() => setPanel(panel === 'settings' ? null : 'settings')}>
              <SlidersHorizontal size={14} aria-hidden /> Settings <ChevronDown size={13} aria-hidden />
            </button>
          </div>
          {panel === 'state' && (
            <div className="circuit-settings bloch-panel" role="group" aria-label="The state">
              <BlochStateFields editor={editor} attrs={attrs} autoFocus={opening} />
            </div>
          )}
          {panel === 'settings' && (
            <div className="circuit-settings" role="group" aria-label="Figure settings">
              <BlochSettings editor={editor} attrs={attrs} />
            </div>
          )}
        </div>
      )}
      {node.attrs.captionAbove && caption}
      <FromCircuitNote editor={editor} id={attrs.id} state={attrs.state} from={from} />
      {!ctx
        ? null
        : drawing.state === 'shown'
          ? picture(stale)
          : drawing.state === 'drawing'
            ? drawing.old
              ? picture(true)
              : note('Drawing the sphere with Qiskit…')
            : drawing.state === 'no-python'
              ? (
                <div className="fig-picture" contentEditable={false}>
                  <NoPython problem={drawing.problem} />
                </div>
              )
              : drawing.state === 'unsaved'
                ? note('Save the document to draw its Bloch spheres: each is a PDF in figures/ beside it.')
                : drawing.state === 'failed'
                  ? note(`Couldn’t draw the sphere: ${drawing.error}`, true, true)
                  : note('Looking for the sphere’s picture…')}
      {!node.attrs.captionAbove && caption}
    </NodeViewWrapper>
  );
}
