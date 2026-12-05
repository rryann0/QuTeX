// The editor as the app uses it: the schema with its block views, the
// keyboard of docs/SPEC.md, undo, and the cursor between two blocks that
// can't hold text.

import { Extension } from '@tiptap/core';
import type { AnyExtension } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import type { ComponentType } from 'react';
import { Gapcursor, Placeholder, TrailingNode, UndoRedo } from '@tiptap/extensions';
import { schemaExtensions } from './schema.ts';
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

// A block view's outer element carries what the CSS and the outline need:
// the block's id, how it joins the block above, and its kind.
function blockView(component: ComponentType<ReactNodeViewProps>, className: string, kind: string) {
  return ReactNodeViewRenderer(component, {
    className: `block ${className}`,
    attrs: ({ node }) => ({
      'data-id': String(node.attrs.id ?? ''),
      'data-before': String(node.attrs.before),
      'data-kind': kind,
    }),
  });
}

const VIEWS: Record<string, () => ReturnType<typeof ReactNodeViewRenderer>> = {
  equation: () => blockView(EquationView, 'b-eqblock', 'Equation'),
  raw: () => blockView(RawView, 'b-raw', 'Raw LaTeX'),
  title: () => blockView(TitleView, 'b-title', 'Title'),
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
      Enter: () => inList(this.editor.state) && (splitItem(this.editor.view) || outdentItem(this.editor.view)),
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
