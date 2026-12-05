// The main window in Page (layout A of the approved mockups): the toolbar in
// the title bar, the outline on the left, and the document as one page.

import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import type { TexDocument } from '../latex/model.ts';
import { writeDocument } from '../latex/write.ts';
import { appExtensions } from '../editor/extensions.ts';
import { fromEditor, toEditorContent } from '../editor/convert.ts';
import { PreambleContext } from '../editor/views/TitleView.tsx';
import { TitleBar } from './TitleBar.tsx';
import { Outline } from './Outline.tsx';
import { SlashMenu } from './SlashMenu.tsx';
import { ListToolbar } from './ListToolbar.tsx';

export function Window({ name, doc, sample }: { name: string; doc: TexDocument; sample: boolean }) {
  const editor = useEditor({
    extensions: appExtensions,
    content: toEditorContent(doc),
    editorProps: { attributes: { 'aria-label': 'Document', spellcheck: 'true' } },
  });
  const [sidebar, setSidebar] = useState(true);
  const [sheet, setSheet] = useState<HTMLElement | null>(null);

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
      <TitleBar editor={editor} name={name} sample={sample} sidebar={sidebar} onSidebar={() => setSidebar(!sidebar)} />
      <div className="main">
        {sidebar && (
          <aside className="sidebar">
            <Outline editor={editor} />
          </aside>
        )}
        <main className="editor-scroll fill page-bg">
          <article className="sheet" ref={setSheet}>
            <PreambleContext.Provider value={doc.preamble}>
              <EditorContent editor={editor} className="blocks" />
            </PreambleContext.Provider>
            <ListToolbar editor={editor} sheet={sheet} />
            <SlashMenu editor={editor} sheet={sheet} />
          </article>
        </main>
      </div>
    </div>
  );
}
