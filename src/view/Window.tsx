// The main window, in either layout of the approved mockups (docs/SPEC.md,
// "The main window"):
//
// - Page (layout A): the outline on the left, the document as one page. The
//   PDF opens in its own window (Open PDF).
// - Three panes (layout C): the outline and the insert list on the left, the
//   blocks in a column, and a right pane with the PDF and the selected block.
//
// Both have the toolbar in the title bar and the status bar. Switching keeps
// the same editor on screen (only class names change around it), so the
// cursor, the scroll and undo carry over.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Settings } from 'lucide-react';
import { NodeSelection } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { mapPosition } from '../editor/place.ts';
import type { TexDocument } from '../latex/model.ts';
import { emptyLayout, writeDocument } from '../latex/write.ts';
import type { Session } from '../file/session.ts';
import type { Compiler } from '../compile/compiler.ts';
import { compileState } from '../compile/status.ts';
import { appExtensions } from '../editor/extensions.ts';
import { fromEditor, toEditorContent } from '../editor/convert.ts';
import { showErrors } from '../editor/errors.ts';
import { currentTopPos } from '../editor/plugins.ts';
import { kindLabel } from '../editor/schema.ts';
import { PreambleContext } from '../editor/views/TitleView.tsx';
import { CompileBar, TitleBar } from './TitleBar.tsx';
import type { LayoutName } from './TitleBar.tsx';
import { Outline } from './Outline.tsx';
import { InsertList } from './InsertList.tsx';
import { SlashMenu } from './SlashMenu.tsx';
import { ListToolbar } from './ListToolbar.tsx';
import { StatusBar } from './StatusBar.tsx';
import { CompileState } from './CompileState.tsx';
import { PdfPane, usePdf } from './PdfView.tsx';
import type { ReadPdf } from './PdfView.tsx';
import { CodeBox } from './CodeBox.tsx';
import { PdfNote } from './PdfNote.tsx';
import { DocumentPanel } from './DocumentPanel.tsx';
import { openSettings } from '../settings.ts';
import type { FieldName } from '../latex/preamble.ts';
import { storageOf } from '../editor/plugins.ts';
import { missingAfter } from '../editor/packages.ts';
import { addPackages } from '../latex/preamble.ts';
import type { Package } from '../latex/preamble.ts';
import type { Transaction } from '@tiptap/pm/state';

const ADDED_NOTE_MS = 6000; // as long as "Reloaded" shows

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

// What the window asks of the app.
export interface WindowActions {
  openPdf(): void; // Page's PDF window
  noTex(): void; // explain, and offer MacTeX's page
  failure(message: string): void; // a compile that failed without TeX's errors
  readPdf: ReadPdf;
}

// The selected block's tab in Three panes: its kind and the LaTeX it
// writes (exactly as in the file, when it hasn't been edited).
function SelectedBlock({ editor, doc }: { editor: Editor; doc: TexDocument }) {
  const shown = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const pos = currentTopPos(e.state);
      const node = pos === null ? null : e.state.doc.nodeAt(pos);
      if (!node || node.attrs.id == null) return null;
      const kind = kindLabel(node.type.name, node.attrs);
      const block = fromEditor(e.state.doc, doc).blocks.find((b) => b.id === node.attrs.id);
      if (!block) return { kind, latex: '' };
      const alone: TexDocument = { ...doc, bom: false, preamble: '', blocks: [{ ...block, sourceBefore: '' }], trailing: '', end: '' };
      // Without the blank lines that part it from the block above.
      return { kind, latex: writeDocument(alone).replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd() };
    },
    equalityFn: (a, b) => a?.kind === b?.kind && a?.latex === b?.latex,
  });
  if (!shown) return <div className="inspector muted">Click a block to see it here.</div>;
  return (
    <section className="inspector" aria-label="Selected block">
      <div className="insp-h">
        <span className="pane-title">{shown.kind}</span>
      </div>
      {shown.latex ? (
        <div className="field">
          <span>LaTeX it writes</span>
          <CodeBox source={shown.latex} label="LaTeX the block writes" />
        </div>
      ) : (
        <div className="muted">This block is empty, so it writes nothing.</div>
      )}
    </section>
  );
}

// `place`: where to put the cursor and scroll to once the page is drawn.
export function Window(props: {
  session: Session;
  compiler: Compiler;
  doc: TexDocument;
  place: Place | null;
  layout: LayoutName;
  panel: FieldName | null; // open the Document panel at this field (a document new from a template)
  onLayout: (l: LayoutName) => void;
  actions: WindowActions;
}) {
  const { session, compiler, doc, place, layout, actions } = props;
  const editor = useEditor({
    extensions: appExtensions,
    content: toEditorContent(doc),
    editorProps: { attributes: { 'aria-label': 'Document', spellcheck: 'true' } },
  });
  const status = useSyncExternalStore(session.subscribe, session.getStatus);
  const compile = useSyncExternalStore(compiler.subscribe, compiler.getStatus);
  // The preamble, as the Document panel and the \usepackage lines added for
  // blocks leave it. It isn't in the editor's document (schema.ts says why).
  // Saving and compiling read the ref; the state redraws the title block and
  // the panel.
  const [preamble, setPreambleShown] = useState(doc.preamble);
  const preambleNow = useRef(doc.preamble);
  const setPreamble = useCallback(
    (next: string) => {
      if (next === preambleNow.current) return;
      preambleNow.current = next;
      setPreambleShown(next);
      session.edited();
      compiler.edited();
    },
    [session, compiler],
  );
  const pdfDoc = usePdf(compile.pdf, actions.readPdf);
  const [sidebar, setSidebar] = useState(true);
  const [rightPane, setRightPane] = useState(true);
  const [tab, setTab] = useState<'pdf' | 'block'>('pdf');
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  const scroller = useRef<HTMLElement>(null);
  // The Document panel, and the field it opened at; `fromPage`: opened from
  // the title block, so closing it goes back to the page.
  const [docPanel, setDocPanel] = useState<{ field: FieldName | null; fromPage: boolean } | null>(() =>
    props.panel ? { field: props.panel, fromPage: false } : null,
  );
  const [docButton, setDocButton] = useState<HTMLButtonElement | null>(null);
  // "Added \usepackage{amsmath} to the preamble", for a few seconds.
  const [added, setAdded] = useState<Package[] | null>(null);

  // The session compares the file as it would be saved now with the file on
  // disk, and the compiler compiles it; both hear of every change.
  useEffect(() => {
    if (!editor) return;
    const detachSession = session.attach(() => writeDocument(fromEditor(editor.state.doc, doc, preambleNow.current)));
    const detachCompiler = compiler.attach(() => {
      const layout = emptyLayout();
      const text = writeDocument(fromEditor(editor.state.doc, doc, preambleNow.current), layout);
      return { text, layout };
    });
    const changed = () => {
      session.edited();
      compiler.edited();
    };
    editor.on('update', changed);
    return () => {
      editor.off('update', changed);
      detachSession();
      detachCompiler();
    };
  }, [editor, doc, session, compiler]);

  // Enter or a double click on the title block opens the Document panel.
  useEffect(() => {
    if (!editor) return;
    const storage = storageOf(editor.storage);
    storage.openDocument = (field) => setDocPanel({ field, fromPage: true });
    return () => {
      storage.openDocument = null;
    };
  }, [editor]);

  // A block typed or changed that needs a package the preamble doesn't
  // load: the \usepackage line is added, and the status bar says so.
  useEffect(() => {
    if (!editor) return;
    let timer = 0;
    const heard = ({ editor: e, transaction }: { editor: Editor; transaction: Transaction }) => {
      const missing = missingAfter(transaction, e.state.doc, preambleNow.current);
      if (!missing.length || preambleNow.current === null) return;
      setPreamble(addPackages(preambleNow.current, missing));
      setAdded(missing);
      clearTimeout(timer);
      timer = window.setTimeout(() => setAdded(null), ADDED_NOTE_MS);
    };
    editor.on('transaction', heard);
    return () => {
      editor.off('transaction', heard);
      clearTimeout(timer);
    };
  }, [editor, setPreamble]);

  // The last compile's errors, on their blocks.
  useEffect(() => {
    if (editor && !editor.isDestroyed) showErrors(editor.view, compile.errors);
  }, [editor, compile.errors]);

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
    w.currentTex = () => writeDocument(fromEditor(editor.state.doc, doc, preambleNow.current));
    w.qutexEditor = editor;
    return () => {
      delete w.currentTex;
      delete w.qutexEditor;
    };
  }, [editor, doc]);

  const compileNow = useCallback(() => compiler.compileNow(), [compiler]);
  // Closed with Esc or ×: the focus goes back where the panel was opened from.
  const closeDocPanel = useCallback(() => {
    setDocPanel((open) => {
      if (open?.fromPage) editor?.commands.focus();
      else docButton?.focus();
      return null;
    });
  }, [editor, docButton]);
  if (!editor) return null;
  const panes = layout === 'panes';
  return (
    <div className={`app layout-${layout}`}>
      <TitleBar
        editor={editor}
        name={status.name}
        sample={status.path === null}
        sidebar={sidebar}
        onSidebar={() => setSidebar(!sidebar)}
        documentOpen={docPanel !== null}
        onDocument={() => setDocPanel(docPanel ? null : { field: null, fromPage: false })}
        documentButton={setDocButton}
      >
        <CompileBar
          state={<CompileState editor={editor} status={compile} onNoTex={actions.noTex} onFailure={() => actions.failure(compile.failure ?? '')} />}
          layout={layout}
          rightPane={rightPane}
          onCompile={compileNow}
          onOpenPdf={actions.openPdf}
          onRightPane={() => setRightPane(!rightPane)}
          onLayout={props.onLayout}
        />
      </TitleBar>
      <div className="main">
        {sidebar && (
          <aside className="sidebar">
            <Outline editor={editor} />
            {panes && <InsertList editor={editor} />}
            {/* Settings, also QuTeX > Settings… (⌘,), at the sidebar's foot. */}
            <button type="button" tabIndex={0} className="side-foot" title="Settings (⌘,)" onClick={openSettings}>
              <Settings size={15} aria-hidden /> Settings
            </button>
          </aside>
        )}
        <main className={panes ? 'editor-scroll fill plain-bg' : 'editor-scroll fill page-bg'} ref={scroller}>
          <article className={panes ? 'column' : 'sheet'} ref={setSheet}>
            <PreambleContext.Provider value={preamble}>
              <EditorContent editor={editor} className="blocks" />
            </PreambleContext.Provider>
            <ListToolbar editor={editor} sheet={sheet} />
            <SlashMenu editor={editor} sheet={sheet} />
          </article>
        </main>
        {/* The Document panel takes a column on the right, in place of the right pane. */}
        {docPanel && <DocumentPanel preamble={preamble} onChange={setPreamble} field={docPanel.field} onClose={closeDocPanel} />}
        {panes && rightPane && !docPanel && (
          <div className="rightpane">
            <div className="pane-tabs" role="tablist" aria-label="Right pane">
              <button type="button" tabIndex={0} role="tab" aria-selected={tab === 'pdf'} onClick={() => setTab('pdf')}>
                PDF
              </button>
              <button type="button" tabIndex={0} role="tab" aria-selected={tab === 'block'} onClick={() => setTab('block')}>
                Selected block
              </button>
            </div>
            {tab === 'pdf' ? (
              <PdfPane name={status.name} doc={pdfDoc} empty={<PdfNote state={{ kind: compileState(compile).kind, failure: compile.failure }} onNoTex={actions.noTex} />} />
            ) : (
              <SelectedBlock editor={editor} doc={doc} />
            )}
          </div>
        )}
      </div>
      <StatusBar session={session} compiler={compiler} pages={pdfDoc?.numPages ?? null} added={added} />
    </div>
  );
}
