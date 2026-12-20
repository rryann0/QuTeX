// The editor as the app uses it: the schema with its block views, the
// keyboard of docs/SPEC.md, undo, and the cursor between two blocks that
// can't hold text.

import { Extension } from '@tiptap/core';
import type { AnyExtension } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import type { NodeViewRenderer } from '@tiptap/core';
import type { ReactNodeViewProps } from '@tiptap/react';
import type { ComponentType } from 'react';
import { Gapcursor, Placeholder, TrailingNode, UndoRedo } from '@tiptap/extensions';
import { kindLabel, schemaExtensions } from './schema.ts';
import { QutexPlugins } from './plugins.ts';
import { TexErrors } from './errors.ts';
import { QuietSelection } from './quietSelection.ts';
import {
  backspaceInItem,
  deleteAll, deleteInItem,
  deleteLineInCaption,
  selectAtomBeside,
  inList,
  indentItem,
  insertBlock,
  leaveBlock,
  outdentItem,
  splitItem,
  toggleItalic,
} from './commands.ts';
import { EquationView } from './views/EquationView.tsx';
import { MathView } from './views/MathView.tsx';
import { RawView } from './views/RawView.tsx';
import { TexView } from './views/TexView.tsx';
import { FrontView, TitleView } from './views/TitleView.tsx';
import { CircuitView } from './views/CircuitView.tsx';
import { HistogramView } from './views/HistogramView.tsx';
import { ImageView } from './views/ImageView.tsx';
import { BlochView } from './views/BlochView.tsx';
import { ReferencesView } from './views/ReferencesView.tsx';
import { TheoremView } from './views/TheoremView.tsx';
import { TableView } from './views/TableView.tsx';
import { leaveCaption, selectFigure } from './circuits.ts';
import { enterInTable, selectAcross, selectTable, tabInTable, tableLooks } from './tables.ts';
import { tableEditing } from '@tiptap/pm/tables';
import { texCellsPlugin } from './texCells.ts';
import { LabelRenames } from './labels.ts';
import { SyncFlash } from './sync.ts';
import { PrintedHeadings } from './printedHeadings.ts';
import { GitMarks } from './gitMarks.ts';
import { redrawMath } from './redraw.ts';
import { FootnoteView, footnotesPlugin, selectFootnoteBeside } from './footnotes.ts';

// A block view's outer element carries what the CSS and the outline need:
// the block's id, how it joins the block above, and its kind. Tiptap's React
// views don't draw again when only their decorations change, and a
// figure's toolbar (shown when it is selected) and an equation's and a
// figure's numbers are decorations: those are drawn again then too, or an
// equation put in above another left both numbered (1).
// A theorem's kind name ("Lemma") and look come from the preamble, with its
// number, as decoration attributes (plugins.ts), so its view sets no
// data-kind of its own.
function blockView(component: ComponentType<ReactNodeViewProps>, className: string, kind: 'figure' | 'equation' | 'redraw' | 'theorem' | null = null) {
  const redraw = { update: ({ updateProps }: { updateProps: () => void }) => (updateProps(), true) };
  return ReactNodeViewRenderer(component, {
    className: `block ${className}`,
    // The caption follows "Figure n:" on its line.
    ...(kind === 'figure' && { contentDOMElementTag: 'span' }),
    ...(kind === 'equation' ? { update: redrawMath } : kind !== null && redraw),
    attrs: ({ node }) => ({
      'data-id': String(node.attrs.id ?? ''),
      'data-before': String(node.attrs.before),
      ...(kind !== 'theorem' && { 'data-kind': kindLabel(node.type.name, node.attrs) }),
    }),
  });
}

const VIEWS: Record<string, () => NodeViewRenderer> = {
  equation: () => blockView(EquationView, 'b-eqblock', 'equation'),
  // Drawn again with its decorations: the offer to make a file that isn't there.
  raw: () => blockView(RawView, 'b-raw', 'redraw'),
  title: () => blockView(TitleView, 'b-title', 'redraw'),
  front: () => blockView(FrontView, 'b-title', 'redraw'),
  circuit: () => blockView(CircuitView, 'b-circuit', 'figure'),
  histogram: () => blockView(HistogramView, 'b-histogram', 'figure'),
  image: () => blockView(ImageView, 'b-image', 'figure'),
  bloch: () => blockView(BlochView, 'b-bloch', 'figure'),
  // Drawn again with its decorations: the list as printed, and its toolbar.
  references: () => blockView(ReferencesView, 'b-refs', 'redraw'),
  // Drawn again with its decorations: its heading and number.
  theorem: () => blockView(TheoremView, 'b-thm', 'theorem'),
  // Drawn again with its decorations: its toolbar.
  table: () => blockView(TableView, 'b-table', 'redraw'),
  // Both drawn again with their decorations: the numbers and macros in them.
  math: () => ReactNodeViewRenderer(MathView, { as: 'span', className: 'math', update: redrawMath }),
  tex: () => ReactNodeViewRenderer(TexView, { as: 'span', className: 'tex', update: redrawMath }),
  footnote: () => ({ editor, node, view, getPos, decorations, innerDecorations }) => new FootnoteView(editor, node, view, getPos, decorations, innerDecorations),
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
      // On an empty last line of a theorem or an abstract: Enter leaves it.
      // In a table's cell: Tab and Shift-Tab go to the next and last cell,
      // Enter to the cell below, Shift with an arrow selects cell after cell
      // (docs/SPEC.md, "Table").
      Enter: () =>
        enterInTable(this.editor.view) ||
        leaveCaption(this.editor.view) ||
        (inList(this.editor.state) && (splitItem(this.editor.view) || outdentItem(this.editor.view))) ||
        leaveBlock(this.editor.view),
      Escape: () => selectTable(this.editor.view) || selectFigure(this.editor.view),
      Tab: () => tabInTable(this.editor.view, 1) || (inList(this.editor.state) && (indentItem(this.editor.view), true)),
      'Shift-Tab': () => tabInTable(this.editor.view, -1) || (inList(this.editor.state) && (outdentItem(this.editor.view), true)),
      'Shift-ArrowRight': () => selectAcross(this.editor.view, 'horiz', 1),
      'Shift-ArrowLeft': () => selectAcross(this.editor.view, 'horiz', -1),
      'Shift-ArrowDown': () => selectAcross(this.editor.view, 'vert', 1),
      'Shift-ArrowUp': () => selectAcross(this.editor.view, 'vert', -1),
      Backspace: () => deleteAll(this.editor.view) || selectFootnoteBeside(this.editor.view, -1) || backspaceInItem(this.editor.view) || selectAtomBeside(this.editor.view, -1),
      'Mod-Backspace': () => deleteLineInCaption(this.editor.view),
      Delete: () => deleteAll(this.editor.view) || selectFootnoteBeside(this.editor.view, 1) || deleteInItem(this.editor.view) || selectAtomBeside(this.editor.view, 1),
    };
  },
});

// prosemirror-tables' cell selection, arrow keys between cells and the
// grid kept whole; and each cell's alignment and rules, drawn (tables.ts).
const Tables = Extension.create({
  name: 'qutexTables',
  // texCellsPlugin first: it takes a click on a drawn LaTeX cell before the
  // table's own mouse handler does (texCells.ts).
  addProseMirrorPlugins: () => [texCellsPlugin(), tableEditing(), tableLooks],
});

const Footnotes = Extension.create({ name: 'qutexFootnotes', addProseMirrorPlugins: () => [footnotesPlugin] });

export const appExtensions: AnyExtension[] = [
  ...withViews,
  Gapcursor, // before ours, which then get the arrow keys first
  QutexPlugins,
  Footnotes,
  Tables,
  LabelRenames,
  TexErrors,
  SyncFlash,
  PrintedHeadings,
  GitMarks,
  QuietSelection,
  Keys,
  UndoRedo,
  TrailingNode.configure({ node: 'paragraph', notAfter: ['paragraph'] }),
  Placeholder.configure({
    placeholder: ({ node }) => (node.type.name === 'paragraph' ? 'Type / to insert a block' : ''),
    includeChildren: false,
  }),
];
