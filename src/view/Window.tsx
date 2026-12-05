// The main window in Page (layout A of the approved mockups): the toolbar in
// the title bar, the outline on the left, the document as one page, and the
// status bar.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { NodeSelection } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { mapPosition } from '../editor/place.ts';
import type { TexDocument } from '../latex/model.ts';
import { writeDocument } from '../latex/write.ts';
import type { Session } from '../file/session.ts';
import { appExtensions } from '../editor/extensions.ts';
import { fromEditor, toEditorContent } from '../editor/convert.ts';
import { PreambleContext } from '../editor/views/TitleView.tsx';
import { TitleBar } from './TitleBar.tsx';
import { Outline } from './Outline.tsx';
import { SlashMenu } from './SlashMenu.tsx';
import { ListToolbar } from './ListToolbar.tsx';
import { StatusBar } from './StatusBar.tsx';

// Where the person was in the document: kept across a reload, when another
// app changed the file.
export interface Place {
  scroll: number;
  doc: PMNode; // the document the positions below are in
  from: number;
  to: number;
  block: string | null; // the kind of block selected whole, as an equation is when clicked once
  focused: boolean;
}
let placeNow: (() => Place) | null = null;
export const currentPlace = (): Place | null => placeNow?.() ?? null;

// `place`: where to put the cursor and scroll to once the page is drawn.
export function Window({ session, doc, place }: { session: Session; doc: TexDocument; place: Place | null }) {
  const editor = useEditor({
    extensions: appExtensions,
    content: toEditorContent(doc),
    editorProps: { attributes: { 'aria-label': 'Document', spellcheck: 'true' } },
  });
  const status = useSyncExternalStore(session.subscribe, session.getStatus);
  const [sidebar, setSidebar] = useState(true);
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  const scroller = useRef<HTMLElement>(null);

  // The session compares the file as it would be saved now with the file on
  // disk, and hears of every change.
  useEffect(() => {
    if (!editor) return;
    const detach = session.attach(() => writeDocument(fromEditor(editor.state.doc, doc)));
    const changed = () => session.edited();
    editor.on('update', changed);
    return () => {
      editor.off('update', changed);
      detach();
    };
  }, [editor, doc, session]);

  useEffect(() => {
    if (!editor) return;
    const read = () => ({
      scroll: scroller.current?.scrollTop ?? 0,
      doc: editor.state.doc,
      from: editor.state.selection.from,
      to: editor.state.selection.to,
      block: editor.state.selection instanceof NodeSelection ? editor.state.selection.node.type.name : null,
      focused: editor.isFocused,
    });
    placeNow = read;
    return () => {
      if (placeNow === read) placeNow = null;
    };
  }, [editor]);

  // Back to the place kept. Equations and the title block are drawn a moment
  // after the text, so the page may not be tall enough at first: the scroll
  // is tried again for a few frames.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !editor || !place) return;
    const doc = editor.state.doc;
    const from = mapPosition(place.doc, doc, place.from);
    const to = mapPosition(place.doc, doc, place.to);
    const block = place.block !== null && doc.nodeAt(from)?.type.name === place.block;
    const chain = block ? editor.chain().setNodeSelection(from) : editor.chain().setTextSelection({ from, to });
    (place.focused ? chain.focus(undefined, { scrollIntoView: false }) : chain).run();
    let frames = 0;
    let raf = 0;
    const step = () => {
      el.scrollTop = place.scroll;
      if (Math.abs(el.scrollTop - place.scroll) > 1 && ++frames < 30) raf = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(raf);
  }, [place, editor]);

  // For the checks in scripts/: the file as it would be saved now.
  useEffect(() => {
    if (!import.meta.env.DEV || !editor) return;
    const w = window as unknown as { currentTex?: () => string; qutexEditor?: Editor };
    w.currentTex = () => writeDocument(fromEditor(editor.state.doc, doc));
    w.qutexEditor = editor;
    return () => {
      delete w.currentTex;
      delete w.qutexEditor;
    };
  }, [editor, doc]);

  if (!editor) return null;
  return (
    <div className="app">
      <TitleBar
        editor={editor}
        name={status.name}
        sample={status.path === null}
        sidebar={sidebar}
        onSidebar={() => setSidebar(!sidebar)}
      />
      <div className="main">
        {sidebar && (
          <aside className="sidebar">
            <Outline editor={editor} />
          </aside>
        )}
        <main className="editor-scroll fill page-bg" ref={scroller}>
          <article className="sheet" ref={setSheet}>
            <PreambleContext.Provider value={doc.preamble}>
              <EditorContent editor={editor} className="blocks" />
            </PreambleContext.Provider>
            <ListToolbar editor={editor} sheet={sheet} />
            <SlashMenu editor={editor} sheet={sheet} />
          </article>
        </main>
      </div>
      <StatusBar session={session} />
    </div>
  );
}
