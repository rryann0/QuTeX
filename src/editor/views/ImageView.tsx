// An image figure (docs/SPEC.md, "Figure"; round 1's look A, his pick of
// 2026-12-06): the image from its file, then "Figure n:" and the caption,
// typed here like a paragraph (above the image when the file had it there).
// Selected in Page, it has a toolbar: Replace…, the width as Half, 80% and
// Full, and Settings, which opens the label, placement, a slider for any
// other width and where the file is. In Three panes those are in the right
// pane.

import { useContext, useState } from 'react';
import { NodeViewContent, NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { ImageSettings, ReplaceButton, WidthButtons } from '../../view/ImageFields.tsx';
import type { ImageAttrs } from '../../view/ImageFields.tsx';
import { imageLatex } from '../../latex/image.ts';
import { nodeData } from '../convert.ts';
import type { ImageData } from '../../latex/model.ts';
import { CircuitContext } from './circuitContext.ts';
import { keepFocusInView, selectBlock } from './blockView.ts';
import { ImagePicture } from './ImagePicture.tsx';
import { LookBlock, V03 } from '../../looks/v03/index.tsx';

export const imageAttrs = (a: Record<string, unknown>): ImageAttrs => ({
  id: a.id as string,
  path: a.path as string,
  width: a.width as number | null,
  unit: a.unit as ImageAttrs['unit'],
  label: a.label as string | null,
  placement: a.placement as string | null,
  wide: a.wide as boolean,
});

export function ImageView(props: ReactNodeViewProps) {
  const { node, editor, getPos, decorations } = props;
  const ctx = useContext(CircuitContext);
  const attrs = imageAttrs(node.attrs);
  const figure = (decorations.find((x) => x.spec?.figure !== undefined)?.spec.figure ?? '') as string;
  const current = decorations.some((x) => x.spec?.current);
  const [settings, setSettings] = useState(false);
  const tools = current && ctx?.layout === 'page';
  // A click on the image selects the whole figure; the caption takes the cursor.
  const select = (e: React.MouseEvent) => {
    e.preventDefault();
    selectBlock(editor.view, getPos());
  };
  // Round 1 of v0.3 (src/looks/v03/): a Bloch sphere's look, until step 4 builds it.
  if (V03 && attrs.path.startsWith('figures/bloch'))
    return <LookBlock {...props} node={{ attrs: { latex: imageLatex(nodeData(node) as ImageData, '\n') } } as unknown as typeof node} />;
  const caption = (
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
  );
  return (
    <NodeViewWrapper className="b-image-view">
      {tools && (
        <div className="circuit-tools" contentEditable={false} onFocus={keepFocusInView}>
          <div className="block-toolbar" role="toolbar" aria-label="Image block">
            <ReplaceButton id={attrs.id} />
            <span className="sep" />
            <WidthButtons editor={editor} attrs={attrs} />
            <span className="sep" />
            <button
              type="button"
              tabIndex={0}
              aria-expanded={settings}
              title="Label, placement, any width"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSettings(!settings)}
            >
              <SlidersHorizontal size={14} aria-hidden /> Settings <ChevronDown size={13} aria-hidden />
            </button>
          </div>
          {settings && (
            <div className="circuit-settings" role="group" aria-label="Figure settings">
              <ImageSettings editor={editor} attrs={attrs} />
            </div>
          )}
        </div>
      )}
      {node.attrs.captionAbove && caption}
      <div className="fig-picture" contentEditable={false} onMouseDown={select}>
        {ctx && <ImagePicture path={attrs.path} width={attrs.width} />}
      </div>
      {!node.attrs.captionAbove && caption}
    </NodeViewWrapper>
  );
}
