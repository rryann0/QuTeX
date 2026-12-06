// The editor as the app uses it: the schema with its block views, the
// keyboard of docs/SPEC.md, undo, and the cursor between two blocks that
// can't hold text.

import { Extension } from '@tiptap/core';
import type { AnyExtension } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import type { ComponentType } from 'react';
import { Gapcursor, Placeholder, TrailingNode, UndoRedo } from '@tiptap/extensions';
import { kindLabel, schemaExtensions } from './schema.ts';
import { QutexPlugins } from './plugins.ts';
import { TexErrors } from './errors.ts';
import {
  backspaceInItem,
  inList,
  indentItem,
  insertBlock,
  outdentItem,
  splitItem,
  toggleItalic,
} from './commands.ts';
import { EquationView } from './views/EquationView.tsx';
import { MathView } from './views/MathView.tsx';
import { RawView } from './views/RawView.tsx';
import { TitleView } from './views/TitleView.tsx';
import { CircuitView } from './views/CircuitView.tsx';
import { leaveCaption, selectFigure } from './circuits.ts';

// A block view's outer element carries what the CSS and the outline need:
// the block's id, how it joins the block above, and its kind.
function blockView(component: ComponentType<ReactNodeViewProps>, className: string, circuit = false) {
  return ReactNodeViewRenderer(component, {
    className: `block ${className}`,
    ...(circuit && {
      // The caption follows "Figure n:" on its line.
      contentDOMElementTag: 'span',
      // Drawn again when only its decorations change, too: being selected
      // shows its toolbar in Page.
      update: ({ updateProps }: { updateProps: () => void }) => (updateProps(), true),
    }),
    attrs: ({ node }) => ({
      'data-id': String(node.attrs.id ?? ''),
      'data-before': String(node.attrs.before),
      'data-kind': kindLabel(node.type.name, node.attrs),
    }),
  });
}

const VIEWS: Record<string, () => ReturnType<typeof ReactNodeViewRenderer>> = {
  equation: () => blockView(EquationView, 'b-eqblock'),
  raw: () => blockView(RawView, 'b-raw'),
  title: () => blockView(TitleView, 'b-title'),
  circuit: () => blockView(CircuitView, 'b-circuit', true),
  math: () => ReactNodeViewRenderer(MathView, { as: 'span', className: 'math' }),
};

const withViews: AnyExtension[] = schemaExtensions.map((ext) =>
  ext.name in VIEWS ? (ext as AnyExtension).extend({ addNodeView: VIEWS[ext.name] }) : ext,
);

const Keys = Extension.create({
  name: 'qutexKeys',
  priority: 1000,
  addKeyboardShortcuts() {
    const run = (f: () => void) => () => (f(), true);
    return {
      'Mod-b': () => this.editor.commands.toggleMark('bold'),
      'Mod-i': run(() => toggleItalic(this.editor)),
      'Mod-Shift-e': run(() => insertBlock(this.editor, 'equation')),
      'Mod-Shift-l': run(() => insertBlock(this.editor, 'raw')),
      // In a list: Enter makes the next item (or, on an empty item, ends the
      // list); Tab and Shift-Tab indent and outdent.
      // In a figure's caption: Enter goes to the line after it, Esc selects it.
      Enter: () =>
        leaveCaption(this.editor.view) || (inList(this.editor.state) && (splitItem(this.editor.view) || outdentItem(this.editor.view))),
      Escape: () => selectFigure(this.editor.view),
      Tab: () => inList(this.editor.state) && (indentItem(this.editor.view), true),
      'Shift-Tab': () => inList(this.editor.state) && (outdentItem(this.editor.view), true),
      Backspace: () => backspaceInItem(this.editor.view),
    };
  },
});

export const appExtensions: AnyExtension[] = [
  ...withViews,
  QutexPlugins,
  TexErrors,
  Keys,
  UndoRedo,
  Gapcursor,
  TrailingNode.configure({ node: 'paragraph', notAfter: ['paragraph'] }),
  Placeholder.configure({
    placeholder: ({ node }) => (node.type.name === 'paragraph' ? 'Type / to insert a block' : ''),
    includeChildren: false,
  }),
];
