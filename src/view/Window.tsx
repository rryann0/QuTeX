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

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Editor } from '@tiptap/core';
import { selectBlockAt, topBlockAt } from '../editor/blockMenu.ts';
import { BlockTag, blockActions } from './BlockMenu.tsx';
import type { ShowMenu } from './RecentMenu.tsx';
import { AddAtEnd } from './AddAtEnd.tsx';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Save, Settings } from 'lucide-react';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { isTauri } from '@tauri-apps/api/core';
import { listenHere } from '../file/windows.ts';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import type { Node as PMNode } from '@tiptap/pm/model';
import { ownBlocks, watchInputs } from '../editor/files.ts';
import { mapPosition } from '../editor/place.ts';
import { editMenu } from '../editor/editMenu.ts';
import type { EditAction } from '../editor/editMenu.ts';
import { innerBlocks } from '../latex/model.ts';
import type { Block, TexDocument } from '../latex/model.ts';
import { definedBy, unpack, wholePreamble, writeAll } from '../latex/inputs.ts';
import { emptyLayout, preambleOf, writeDocument } from '../latex/write.ts';
import type { Session } from '../file/session.ts';
import type { Compiler } from '../compile/compiler.ts';
import { FIRST_FETCH, compileState, placeLine } from '../compile/status.ts';
import { appExtensions } from '../editor/extensions.ts';
import { fromEditor, toEditorContent } from '../editor/convert.ts';
import { showErrors } from '../editor/errors.ts';
import { currentKey, currentTopPos, nestedTable, numbersKey } from '../editor/plugins.ts';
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
import { useSync } from './useSync.ts';
import type { ReadPdf } from './PdfView.tsx';
import { CodeBox } from './CodeBox.tsx';
import { PdfNote } from './PdfNote.tsx';
import { DocumentPanel } from './DocumentPanel.tsx';
import { openSettings } from '../settings.ts';
import type { FieldName, Package } from '../latex/preamble.ts';
import { storageOf } from '../editor/plugins.ts';
import { keepPortals } from '../editor/portals.ts';
import { missingAfter } from '../editor/packages.ts';
import { addPackages, packageLine, provides, twoColumn } from '../latex/preamble.ts';
import { addTheoremLines, noteIn } from '../latex/theorem.ts';
import { theoremEnvsAfter, theoremsIn, titleOf } from '../editor/theorems.ts';
import { TheoremInspector } from './TheoremInspector.tsx';
import type { TheoremShown } from './TheoremInspector.tsx';
import type { Selection, Transaction } from '@tiptap/pm/state';
import { Atom } from 'lucide-react';
import type { Pictures } from '../circuit/picture.ts';
import { CircuitContext } from '../editor/views/circuitContext.ts';
import type { BlochActions, CircuitSetting, ImageActions, ReferencesActions } from '../editor/views/circuitContext.ts';
import { changeImage, dropTarget, insertImages } from '../editor/images.ts';
import type { DropAt } from '../editor/images.ts';
import { MISSING, fileSource, sourceName } from '../file/images.ts';
import type { ImageFiles, ImageSource, Imported } from '../file/images.ts';
import { graphicsPath, imageFileKind, refusal } from '../latex/image.ts';
import { ImageInspector } from './ImageInspector.tsx';
import { TableInspector } from './TableInspector.tsx';
import { BlochInspector } from './BlochInspector.tsx';
import { blochAttrs } from './BlochFields.tsx';
import { OPEN_BLOCH, insertBloch, takenFigures } from '../editor/bloch.ts';
import { pickRefused, python, pythonPlace } from '../file/python.ts';
import { NO_CIRCUITS, failedNotes, qiskitCircuits } from '../circuit/qiskit.ts';
import { leftOutNote } from '../circuit/paste.ts';
import { downloadOwn, offersOwn, ownOffer, ownUnderway, pythonNow, refreshPython, usePythonPart, watchPython } from './pythonStatus.ts';
import { imageAttrs } from '../editor/views/ImageView.tsx';
import { OPEN_CIRCUIT, backToFigure, circuitAt, follow, insertCircuits, insertionRange, keepMyLatex, placeAfterWait, rewriteFromCircuit, rewriteFromHistogram } from '../editor/circuits.ts';
import { HistogramInspector } from './HistogramInspector.tsx';
import { useNarrow } from './useNarrow.ts';
import { RunCircuitButton } from './HistogramFields.tsx';
import { nodeData } from '../editor/convert.ts';
import { writeInline } from '../latex/inline.ts';
import { CaptionField, CopySave, EditCircuitButton, HandEditOffer, LabelField, PlacementField, QasmField, QuantikzBox, WideField } from './CircuitFields.tsx';
import { CircuitEditor } from './CircuitEditor.tsx';
import type { CircuitAttrs } from './CircuitFields.tsx';
import { fileName } from '../file/backend.ts';
import type { MainFile } from '../file/backend.ts';
import { saveLine } from '../file/status.ts';
import { Notices } from './Notices.tsx';
import { ReferencesPanel } from './ReferencesPanel.tsx';
import { CitePicker } from './CitePicker.tsx';
import { CitePopup } from './CitePopup.tsx';
import { ReferencesInspector } from './ReferencesInspector.tsx';
import { useBib } from './useBib.ts';
import { counting } from '../latex/numbering.ts';
import { macrosOf } from '../latex/printed.ts';
import { bibStyleFor, lookOf } from '../latex/front.ts';
import { frontNode, setFront } from '../editor/front.ts';
import { appendEntries, plainBib, readBib, shown as shownEntry } from '../latex/bib.ts';
import type { EntryShown } from '../latex/bib.ts';
import { bibData, bibFileName, bibFilesText, bibNames, bibPath, natbibTwin, newBibName, setStyleIn, styleIn } from '../latex/references.ts';
import { citeStyle, natbibSetup } from '../latex/cites.ts';
import { changeReferences, insertReferences, referencesAt } from '../editor/references.ts';
import { labelRenameNote } from '../editor/labels.ts';
import { setNumbering } from '../editor/plugins.ts';
import type { Notice } from './Notices.tsx';
import { gitLookNotices } from '../looks/git.ts';
import type { DocSync } from '../git/docSync.ts';
import { gitMarksOf, setGitMarks } from '../editor/gitMarks.ts';
import { comesAfter, pickMarks, pickOnPage, readingOrder } from '../editor/picks.ts';
import type { Placed } from '../editor/picks.ts';
import { applyPick } from '../git/merge.ts';
import { agoLine } from '../git/status.ts';
import { findBlock } from '../editor/sync.ts';
import type { BibFiles } from '../file/bib.ts';

const NOTES_SHOWN = 3; // the newest notes, when several are up at once

// The notices kept when there are too many: the oldest plain notes go
// first, as a problem stays until it is closed (an SVG refused, then three
// images put in by the same drop, would otherwise push the refusal out).
function keepShown(list: Notice[]): Notice[] {
  const kept = [...list];
  while (kept.length > NOTES_SHOWN) {
    const plain = kept.findIndex((n) => !n.problem);
    kept.splice(plain >= 0 ? plain : 0, 1);
  }
  return kept;
}
const NOTICE_GAP = 12; // between the line being typed and the notices over the page
const FOLLOW_MS = 15_000; // how long the cursor is kept in view as pictures draw after an edit
const NARROW_PANES = 1000; // below this window width, Three panes starts with the sidebar hidden

// A preamble with the lines blocks need in it, and those lines in order.
// `whole`: what it has with its own files in it. A theorem of a kind it
// doesn't define gets its \newtheorem line, and amsthm when it needs it.
function withNeeds(preamble: string, whole: string, packages: Package[], envs: string[]): { next: string; lines: string[] } {
  const thm = addTheoremLines(preamble, envs);
  const missing = [...new Set<Package>([...packages, ...(thm.amsthm ? (['amsthm'] as const) : [])])].filter((p) => !provides(whole, p) && !provides(preamble, p));
  const next = addPackages(thm.preamble, missing);
  // pgfplots by its \usepackage line, not the compat line that follows it.
  const added = next.split(/\r?\n/).filter((l) => missing.some((p) => l === packageLine(p).split('\n')[0]));
  return { next, lines: [...added, ...thm.added] };
}
const MAIN_NEEDS = 'main-needs';

// "A, B and C"
const listed = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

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
  openFile(path: string): void; // in a window of its own
  // Changes the preamble of the document a chapter shown by itself is part
  // of, as it is on disk now; false when it couldn't.
  changeMain(change: (preamble: string) => string): Promise<boolean>;
  openPdf(): void; // Page's PDF window
  noTex(): void; // explain, and offer MacTeX's page
  failure(message: string): void; // a compile that failed without TeX's errors
  readPdf: ReadPdf;
  readSynctex(pdf: string): Promise<Uint8Array>; // the shown PDF's SyncTeX record (v0.5 step 3)
  focusWindow(): void; // this window to the front, when Page's PDF window sends a click to the text
  pictures: Pictures; // circuits' pictures, compiled on their own
  copyText(text: string): Promise<void>; // onto the pasteboard
  showMenu: ShowMenu; // macOS's own menu (a block's, RecentMenu.tsx)
  // Asks where with a Save dialog (starting at `suggested`, a path or a
  // name), then writes the file; its path, or null when cancelled or failed.
  saveFile(suggested: string, text: string, notOver: string | null): Promise<string | null>;
  images: ImageFiles; // image figures' files
  pickImage(): Promise<string | null>; // the Open dialog for Image… and Replace…
  pickPython(): Promise<string | null>; // the Open dialog for Choose Python…
  bib: BibFiles; // the .bib beside the document
  pickBib(): Promise<string | null>; // the Open dialog for Import .bib…
}

// "Copied Plot One.png into figures/ as plot-one.png", and the like: what
// putting an image in did on disk. Nothing for a file used where it is
// (one already in the document's folder, figures/ included); "Used the
// existing figures/plot-one.png" when the very same image was already
// there (his wording, 2026-12-06).
function copiedNote(doc: string, source: ImageSource, { path, existing }: Imported): string | null {
  if (!path.startsWith('figures/')) return null;
  if ('path' in source && source.path === `${doc.slice(0, doc.lastIndexOf('/'))}/${path}`) return null;
  if (existing) return `Used the existing ${path}`;
  if ('bytes' in source && source.pasted) return `Saved the pasted image as ${path}`;
  const name = sourceName(source).split(/[\\/]/).pop()!;
  if (imageFileKind(name) === 'convert') return `Made ${name} into a PNG: ${path}`;
  return `Copied ${name} into figures/${path.slice('figures/'.length) === name ? '' : ` as ${path.slice('figures/'.length)}`}`;
}

// Qiskit code (docs/SPEC.md, "Circuit"): the question a paste puts up, the
// note while it runs, and what is said when there is no Python to run it.
const QISKIT_ASK = 'qiskit-paste';
const RUNNING = 'Running the Qiskit code with Python…';
const NO_PYTHON_FOR_CODE = 'Qiskit code is run by Python with Qiskit, and QuTeX found none. Pick one with Choose Python… in Settings, or install Qiskit.';
// The note while QuTeX's own Python, asked for from the note above, comes.
const OWN_COMING = 'own-python-coming';

// The note of a label renamed in its refs: each step of typing the label
// replaces it (src/editor/labels.ts).
const LABEL_RENAME_NOTE = 'label-rename';

// The selected block's tab in Three panes: its kind and the LaTeX it
// writes (exactly as in the file, when it hasn't been edited). A circuit has
// its settings here (the approved mockup); a figure edited by hand, the offer
// to keep its LaTeX or rewrite it.
function SelectedBlock({ editor, doc }: { editor: Editor; doc: TexDocument }) {
  const shown = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const top = currentTopPos(e.state);
      // A table in a list or a theorem shows itself, not the block around it.
      const pos = top === null ? null : (nestedTable(e.state, top)?.pos ?? top);
      const node = pos === null ? null : e.state.doc.nodeAt(pos);
      if (!node || node.attrs.id == null) return null;
      const kind = kindLabel(node.type.name, node.attrs);
      const id = node.attrs.id as string;
      if (node.type.name === 'circuit') {
        const d = nodeData(node);
        const a = node.attrs;
        const attrs: CircuitAttrs = { id, qasm: a.qasm, label: a.label, placement: a.placement, wide: a.wide };
        const figure = numbersKey.getState(e.state)?.numbers.figure.get(id) ?? '';
        return { kind, id, latex: '', circuit: { attrs, figure, caption: d?.kind === 'circuit' && d.caption ? writeInline(d.caption) : '' }, handEdited: false };
      }
      const all = (bs: Block[]): Block[] => bs.flatMap((b) => [b, ...all(innerBlocks(b))]);
      const block = all(fromEditor(e.state.doc, doc).blocks).find((b) => b.id === id);
      const handEdited = node.type.name === 'raw' && (node.attrs.circuit != null || node.attrs.histogram != null);
      const offer = node.attrs.histogram != null ? ('histogram' as const) : ('circuit' as const);
      if (!block) return { kind, id, latex: '', circuit: null, handEdited, offer };
      const alone: TexDocument = { ...doc, bom: false, within: preambleOf(doc), preamble: '', blocks: [{ ...block, sourceBefore: '' }], trailing: '', end: '' };
      // Without the blank lines that part it from the block above.
      const latex = writeDocument(alone).replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd();
      if (node.type.name === 'histogram') {
        const d = nodeData(node);
        const figure = numbersKey.getState(e.state)?.numbers.figure.get(id) ?? '';
        return { kind, id, latex, circuit: null, handEdited, offer, histogram: { figure, caption: d?.kind === 'histogram' && d.caption ? writeInline(d.caption) : '' } };
      }
      if (node.type.name === 'bloch') {
        const d = nodeData(node);
        const figure = numbersKey.getState(e.state)?.numbers.figure.get(id) ?? '';
        return { kind, id, latex, circuit: null, handEdited, offer, bloch: { attrs: blochAttrs(node.attrs), figure, caption: d?.kind === 'bloch' && d.caption ? writeInline(d.caption) : '' } };
      }
      if (node.type.name === 'image') {
        const d = nodeData(node);
        const ns = numbersKey.getState(e.state)?.numbers;
        const figure = (node.attrs.float === 'table' ? ns?.table : ns?.figure)?.get(id) ?? '';
        return { kind, id, latex, circuit: null, handEdited, offer, image: { attrs: imageAttrs(node.attrs), figure, caption: d?.kind === 'image' && d.caption ? writeInline(d.caption) : '' } };
      }
      if (node.type.name === 'table') {
        const number = numbersKey.getState(e.state)?.numbers.table.get(id) ?? '';
        return { kind, id, latex, circuit: null, handEdited, offer, table: { number } };
      }
      if (node.type.name === 'theorem') {
        const env = node.attrs.env as string;
        const number = numbersKey.getState(e.state)?.numbers.theorem.get(id) ?? '';
        const theorem: TheoremShown = { env, title: titleOf(theoremsIn(e.state), env), number, note: noteIn(node.attrs.note, theoremsIn(e.state)).note, label: node.attrs.label };
        return { kind, id, latex, circuit: null, handEdited, offer, theorem };
      }
      return { kind, id, latex, circuit: null, handEdited, offer };
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  if (!shown) return <div className="inspector muted">Click a block to see it here.</div>;
  if (shown.kind === 'References') return <ReferencesInspector key={shown.id} editor={editor} latex={shown.latex} />;
  if ('histogram' in shown && shown.histogram)
    return <HistogramInspector key={shown.id} editor={editor} id={shown.id} figure={shown.histogram.figure} caption={shown.histogram.caption} latex={shown.latex} />;
  if ('bloch' in shown && shown.bloch)
    return <BlochInspector key={shown.id} editor={editor} attrs={shown.bloch.attrs} figure={shown.bloch.figure} caption={shown.bloch.caption} latex={shown.latex} />;
  if ('table' in shown && shown.table) return <TableInspector key={shown.id} editor={editor} id={shown.id} number={shown.table.number} latex={shown.latex} />;
  if ('theorem' in shown && shown.theorem) return <TheoremInspector key={shown.id} editor={editor} id={shown.id} theorem={shown.theorem} latex={shown.latex} />;
  if ('image' in shown && shown.image)
    return <ImageInspector key={shown.id} editor={editor} attrs={shown.image.attrs} figure={shown.image.figure} caption={shown.image.caption} latex={shown.latex} />;
  if (shown.circuit) {
    const { attrs, figure, caption } = shown.circuit;
    return (
      <section className="inspector" aria-label="Selected block">
        <div className="insp-h">
          <Atom size={16} aria-hidden />
          <span className="pane-title" data-kind="Circuit">
            Circuit
          </span>
          {figure && <span className="muted">Figure {figure}</span>}
        </div>
        <div className="insp-actions">
          <EditCircuitButton id={attrs.id} className="text-btn primary" />
          <RunCircuitButton editor={editor} id={attrs.id} className="text-btn" />
          <CopySave editor={editor} id={attrs.id} />
        </div>
        <CaptionField key={`c-${attrs.id}`} editor={editor} id={attrs.id} caption={caption} />
        <div className="field-row">
          <LabelField key={`l-${attrs.id}`} editor={editor} attrs={attrs} />
          <PlacementField editor={editor} attrs={attrs} />
        </div>
        <TwoColumnOnly attrs={attrs}>
          <WideField editor={editor} attrs={attrs} />
        </TwoColumnOnly>
        <QasmField key={`q-${attrs.id}`} editor={editor} attrs={attrs} />
        <QuantikzBox qasm={attrs.qasm} />
      </section>
    );
  }
  return (
    <section className="inspector" aria-label="Selected block">
      <div className="insp-h">
        <span className="pane-title" data-kind={shown.kind}>
          {shown.kind}
        </span>
      </div>
      {shown.handEdited && (
        <HandEditOffer
          kind={shown.offer}
          onKeep={() => keepMyLatex(editor.view, shown.id)}
          onRewrite={() => (shown.offer === 'histogram' ? rewriteFromHistogram : rewriteFromCircuit)(editor.view, shown.id)}
        />
      )}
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

// Full width shows in a two-column document, or for a figure already across
// both columns.
function TwoColumnOnly({ attrs, children }: { attrs: CircuitAttrs; children: React.ReactNode }) {
  const ctx = useContext(CircuitContext);
  return ctx?.twoColumn || attrs.wide ? children : null;
}

// `place`: where to put the cursor and scroll to once the page is drawn.
export function Window(props: {
  session: Session;
  compiler: Compiler;
  sync: DocSync; // Git sync (v0.5 step 6)
  doc: TexDocument;
  place: Place | null;
  layout: LayoutName;
  panel: FieldName | null; // open the Document panel at this field (a document new from a template)
  main: MainFile | null; // a chapter or subfile opened by itself: the document it is part of
  onLayout: (l: LayoutName) => void;
  onHome: () => void; // the home screen's window, brought forward or made; this document stays open
  actions: WindowActions;
}) {
  const { session, compiler, sync: gitSync, doc, place, layout, main, actions } = props;
  const editor = useEditor({
    extensions: appExtensions,
    content: toEditorContent(doc),
    editorProps: { attributes: { 'aria-label': 'Document', spellcheck: 'true' } },
    onBeforeCreate: ({ editor }) => keepPortals(editor),
  });
  const status = useSyncExternalStore(session.subscribe, session.getStatus);
  // The file whose folder pictures, new figures and .bib files are in.
  const lead = main && !main.subfile ? main.path : null; // a chapter's are by its main document
  const home = lead ?? status.path;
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
  // The References panel (docs/SPEC.md, "Citations"), a column on the right
  // as the Document panel is; one of the two at a time.
  const [refsPanel, setRefsPanel] = useState(false);
  // The Document panel, and the field it opened at; `fromPage`: opened from
  // the title block, so closing it goes back to the page.
  const [docPanel, setDocPanel] = useState<{ field: FieldName | null; fromPage: boolean; toSync?: boolean; goLine?: { line: number } } | null>(() =>
    props.panel ? { field: props.panel, fromPage: false } : null,
  );
  // Three panes in a window under 1000 wide starts with the sidebar hidden
  // (his pick, 2026-12-06): on switching to it, on opening a file in it, and
  // when the window is made that narrow. The sidebar's button brings it back.
  // It comes back by itself once the window is wide again or the layout is
  // Page, unless it was hidden or shown by hand in between. So does Page
  // while the Document or References panel is open: at 735 wide the sidebar
  // and the panel left the page a letter wide.
  const narrow = useNarrow(NARROW_PANES);
  const hiddenForRoom = useRef(false);
  const panelOpen = docPanel !== null || refsPanel;
  useLayoutEffect(() => {
    if ((layout === 'panes' || panelOpen) && narrow)
      setSidebar((shown) => {
        if (shown) hiddenForRoom.current = true;
        return false;
      });
    else if (hiddenForRoom.current) {
      hiddenForRoom.current = false;
      setSidebar(true);
    }
  }, [layout, narrow, panelOpen]);
  const [rightPane, setRightPane] = useState(true);
  const [tab, setTab] = useState<'pdf' | 'block'>('pdf');
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  const scroller = useRef<HTMLElement>(null);
  const [docButton, setDocButton] = useState<HTMLButtonElement | null>(null);
  // The circuit editor, docked at the window's foot: the circuit it edits, and
  // a number that, each time it changes, puts the keyboard in its grid.
  const [circuitEditor, setCircuitEditor] = useState<{ id: string; focus: number } | null>(null);
  const circuitEditorNow = useRef(circuitEditor);
  useEffect(() => {
    circuitEditorNow.current = circuitEditor;
  });
  const editCircuit = useCallback((id: string) => setCircuitEditor((open) => ({ id, focus: (open?.focus ?? 0) + 1 })), []);
  // Done or Esc: the keyboard goes back to the figure in the document.
  const closeCircuitEditor = useCallback(() => {
    const open = circuitEditorNow.current;
    setCircuitEditor(null);
    if (open && editor && !editor.isDestroyed) backToFigure(editor.view, open.id);
  }, [editor]);
  // With the editor open, selecting another circuit switches it there (his
  // pick of 2026-12-06); the cursor put in text leaves it where it is.
  const selectedCircuit = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const pos = e ? currentTopPos(e.state) : null;
      const node = pos === null || !e ? null : e.state.doc.nodeAt(pos);
      return node?.type.name === 'circuit' ? (node.attrs.id as string) : null;
    },
  });
  const [seenCircuit, setSeenCircuit] = useState(selectedCircuit);
  if (seenCircuit !== selectedCircuit) {
    setSeenCircuit(selectedCircuit);
    // Not when the circuit it edits was just deleted: then it closes (CircuitEditor).
    const switches = circuitEditor && selectedCircuit && selectedCircuit !== circuitEditor.id && editor && circuitAt(editor.state, circuitEditor.id);
    if (switches) setCircuitEditor({ id: selectedCircuit, focus: circuitEditor.focus });
  }
  const editedFigure = useEditorState({
    editor,
    selector: ({ editor: e }) => (e && circuitEditor ? (numbersKey.getState(e.state)?.numbers.figure.get(circuitEditor.id) ?? '') : ''),
  });
  // A new circuit opens the editor (his pick of 2026-12-06).
  useEffect(() => {
    if (!editor) return;
    const heard = ({ transaction }: { transaction: Transaction }) => {
      const id = transaction.getMeta(OPEN_CIRCUIT);
      if (typeof id === 'string') editCircuit(id);
      if (typeof transaction.getMeta(OPEN_BLOCH) === 'string') {
        setRightPane(true);
        setTab('block');
      }
    };
    editor.on('transaction', heard);
    return () => void editor.off('transaction', heard);
  }, [editor, editCircuit]);
  // Opened, the figure shows above the editor, which takes the window's foot.
  const editingId = circuitEditor?.id;
  const editingFocus = circuitEditor?.focus;
  useEffect(() => {
    if (!editor || !editingId || !editingFocus) return;
    const raf = requestAnimationFrame(() => {
      const at = circuitAt(editor.state, editingId);
      const dom = at && editor.view.nodeDOM(at.pos);
      if (dom instanceof HTMLElement) dom.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(raf);
  }, [editor, editingId, editingFocus]);
  // Notices at the bottom of the window (Notices.tsx): notes from what was
  // just done ("Added \usepackage{amsmath} to the preamble", "Saved the
  // figure as grover-2q.tex"), and the problems the status bar also shows in
  // red, from the moment they start until they are fixed or closed.
  const [notes, setNotes] = useState<Notice[]>([]);
  // QuTeX's own Python was asked for from the note that there is no Python
  // for Qiskit code: a note shows it coming, then that it's ready.
  const [ownAsked, setOwnAsked] = useState(false);
  const ownLine = usePythonPart((s) => (ownAsked ? ownUnderway(s) : null));
  const noteId = useRef(0);
  // `key`: a note that replaces the last one with the same key, as one
  // that counts up while a key is typed does.
  const showNote = useCallback((text: string, problem = false, key = text) => {
    const note: Notice = { id: ++noteId.current, key, text, problem };
    setNotes((list) => keepShown([...list.filter((n) => n.key !== key), note]));
  }, []);
  // Going between the PDF and the text (v0.5 step 3).
  const sync = useSync({ editor, pdf: compile.pdf, read: actions.readSynctex, readPdf: actions.readPdf, mainPreamble: doc.within, note: showNote, focusWindow: actions.focusWindow });
  // A label renamed says in how many refs it was renamed too (labels.ts);
  // each step of typing it replaces the note.
  useEffect(() => {
    if (!editor) return;
    const heard = ({ appendedTransactions }: { appendedTransactions: Transaction[] }) => {
      const renamed = labelRenameNote(appendedTransactions);
      if (renamed) showNote(renamed, false, LABEL_RENAME_NOTE);
    };
    editor.on('transaction', heard);
    return () => void editor.off('transaction', heard);
  }, [editor, showNote]);
  // A question with buttons, under its own key (a problem with buttons in red).
  const showAsk = useCallback((key: string, text: string, actions: NonNullable<Notice['actions']>, problem = false) => {
    const note: Notice = { id: ++noteId.current, key, text, problem, actions };
    setNotes((list) => keepShown([...list.filter((n) => n.key !== key), note]));
  }, []);
  // A problem as a notice. The one saying there is no Python for Qiskit code
  // has Open Settings, which shows Settings' Python pane (his pick of
  // 2026-12-08), where Choose Python… is.
  const showProblem = useCallback(
    (text: string) => {
      if (text !== NO_PYTHON_FOR_CODE) return showNote(text, true);
      const open = () => {
        setNotes((list) => list.filter((n) => n.key !== text));
        openSettings('python');
      };
      // QuTeX's own Python offered (v0.5 step 5); while it comes, its note
      // says so instead.
      const s = pythonNow();
      if (ownUnderway(s)) return setOwnAsked(true);
      const offer = offersOwn(s) && !s.problem ? s : null;
      const download = () => {
        setNotes((list) => list.filter((n) => n.key !== text));
        setOwnAsked(true);
        void downloadOwn().then((why) => why && showNote(`Couldn’t download QuTeX’s own Python: ${why}`, true));
      };
      const said = offer ? ownOffer(offer, 'Qiskit code is run by Python with Qiskit, and QuTeX found none.') : text;
      const actions = offer ? [{ label: offer.own.state === 'failed' ? 'Download again' : 'Download Python', run: download }, { label: 'Open Settings', run: open }] : [{ label: 'Open Settings', run: open }];
      const note: Notice = { id: ++noteId.current, key: text, text: said, problem: true, actions };
      setNotes((list) => keepShown([...list.filter((n) => n.key !== text), note]));
    },
    [showNote],
  );
  // A chapter opened by itself says which document it is drawn by; not again
  // when it is reloaded.
  const reloaded = place !== null;
  const mainPath = main?.path ?? null;
  useEffect(() => {
    if (!mainPath || reloaded) return;
    const whole = fileName(mainPath);
    showAsk('part-of', `This file is part of ${whole}, and is shown with its commands and style. The PDF here has only this file’s pages.`, [
      { label: `Open ${whole}`, run: () => actions.openFile(mainPath) },
    ]);
  }, [mainPath, reloaded, actions, showAsk]);
  // Round 1 of v0.5 step 6: a scene's notices (src/looks/git.ts).
  useEffect(() => gitLookNotices(showNote, showAsk), [showNote, showAsk]);
  // Git sync (v0.5 step 6, src/git/docSync.ts): what a sync says, and the
  // tags on the blocks that came in, taken once this window's editor is up
  // (a merge makes the window again).
  const gitStatus = useSyncExternalStore(gitSync.subscribe, gitSync.getStatus);
  useEffect(() => {
    if (!editor || editor.isDestroyed || !gitSync.hasWaiting()) return;
    for (const n of gitSync.takeNotes()) {
      if (n.action) showAsk('git-sync', n.text, [n.action], n.problem);
      else showNote(n.text, n.problem, 'git-sync');
    }
    const marks = gitSync.takeMarks();
    if (marks) {
      const ids = ownBlocks(editor.state.doc).map((node) => node.attrs.id as string);
      // The picks waiting stay outlined; a tag isn't put on their blocks.
      const clashes = gitMarksOf(editor).filter((m) => 'clash' in m);
      const onPick = new Set(clashes.map((m) => m.id));
      setGitMarks(editor, [
        ...marks.blocks.filter((b) => ids[b.at] && !onPick.has(ids[b.at])).map((b) => ({ id: ids[b.at], came: b.came })),
        ...clashes,
      ]);
    }
  }, [editor, gitSync, gitStatus, showNote, showAsk]);
  // Part (b): a pick on the page, or in the preamble, is this window's to
  // make. False when its text in place isn't there any more.
  useEffect(() => {
    if (!editor) return;
    return gitSync.setPickers(
      (p, choice) => !editor.isDestroyed && pickOnPage(editor, doc, preambleNow.current, p, choice, gitMarksOf(editor)),
      (p, choice) => {
        const next = preambleNow.current === null ? null : applyPick(preambleNow.current, p.part, choice);
        if (next === null) return false;
        setPreamble(next);
        return true;
      },
    );
  }, [editor, gitSync, doc, setPreamble]);
  // A login asked for during a sync: the Document panel opens at its Sync
  // part, where the card is.
  const [seenAsk, setSeenAsk] = useState(gitStatus.showPanel);
  if (seenAsk !== gitStatus.showPanel) {
    setSeenAsk(gitStatus.showPanel);
    setRefsPanel(false);
    setDocPanel({ field: null, fromPage: false, toSync: true });
  }
  // The notice saying what waits goes once every version is picked, or once
  // Show it has brought one into view.
  const dropShowIt = () => setNotes((list) => list.filter((n) => !(n.key === 'git-sync' && n.actions?.some((a) => a.label === 'Show it'))));
  const allPicked = !!gitStatus.picking && gitStatus.picking.items.every((p) => p.picked);
  const [seenAllPicked, setSeenAllPicked] = useState(allPicked);
  if (seenAllPicked !== allPicked) {
    setSeenAllPicked(allPicked);
    if (allPicked) dropShowIt();
  }
  // Show it, Show on the page and the status bar's "Pick a version…": the
  // pick asked for, else the first one waiting in reading order (the next
  // one after the pick shown last, for the status bar), comes into view: on
  // the page, or in the Document panel's list.
  const [seenPick, setSeenPick] = useState(gitStatus.showPick);
  const [lastShown, setLastShown] = useState<Placed['key'] | null>(null);
  const [scrollPick, setScrollPick] = useState<{ block: string; n: number } | null>(null);
  const [panelPick, setPanelPick] = useState<{ pick: string; n: number } | null>(null);
  if (seenPick !== gitStatus.showPick) {
    setSeenPick(gitStatus.showPick);
    const live = editor && !editor.isDestroyed ? editor : null;
    const order = readingOrder(live?.state.doc ?? null, live ? gitMarksOf(live) : [], gitStatus.picking?.items ?? []);
    const waiting = order.filter((o) => !o.pick.picked);
    const target = gitStatus.showPickId
      ? order.find((o) => o.pick.id === gitStatus.showPickId)
      : gitStatus.showNext && lastShown
        ? (waiting.find((o) => comesAfter(o.key, lastShown)) ?? waiting[0])
        : waiting[0];
    if (target) {
      setLastShown(target.key);
      if (target.at) setScrollPick({ block: target.at, n: gitStatus.showPick });
      else {
        setRefsPanel(false);
        setDocPanel({ field: null, fromPage: false, toSync: true });
        setPanelPick({ pick: target.pick.id, n: gitStatus.showPick });
      }
      dropShowIt();
    }
  }
  useEffect(() => {
    if (!editor || editor.isDestroyed || !scrollPick) return;
    // At the top of the page area (the block's scroll margin leaves room for
    // its tag), so the other version and the buttons sit under it.
    const at = findBlock(editor.state.doc, scrollPick.block);
    const dom = at && editor.view.nodeDOM(at.pos);
    if (dom instanceof HTMLElement) dom.scrollIntoView({ block: 'start' });
  }, [editor, scrollPick]);
  useEffect(() => {
    if (!panelPick) return;
    document.querySelector(`.dp-pick[data-pick="${CSS.escape(panelPick.pick)}"]`)?.scrollIntoView({ block: 'start' });
  }, [panelPick]);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const onCloseNotice = useRef<Map<string, () => void>>(new Map());
  const closeNotice = useCallback((key: string) => {
    setNotes((list) => list.filter((n) => n.key !== key));
    setClosed((c) => new Set(c).add(key));
    onCloseNotice.current.get(key)?.();
    onCloseNotice.current.delete(key);
  }, []);
  const problems: Notice[] = [];
  if (status.problem) {
    const line = saveLine(status);
    problems.push({ id: 0, key: line.text, text: line.text, problem: true, detail: line.detail });
  }
  if (compile.placeProblem) {
    const text = placeLine(status.name);
    problems.push({ id: 0, key: text, text, problem: true, detail: compile.placeProblem });
  }
  // QuTeX's own TeX getting its files the first time (v0.4 step 2): a note
  // while that compile runs.
  if (compile.firstFetch) problems.push({ id: 0, key: FIRST_FETCH, text: FIRST_FETCH, problem: false, stay: true });
  // QuTeX's own Python asked for from the note above: a note while it comes.
  if (ownLine) problems.push({ id: 0, key: OWN_COMING, text: ownLine, problem: false, stay: true });
  const notices = [...problems.filter((p) => !closed.has(p.key)), ...notes];
  // A problem closed and fixed shows again if it comes back.
  const problemKeys = problems.map((p) => p.key);
  const [lastKeys, setLastKeys] = useState(problemKeys.join('\n'));
  if (lastKeys !== problemKeys.join('\n')) {
    setLastKeys(problemKeys.join('\n'));
    setClosed((c) => new Set([...c].filter((k) => problemKeys.includes(k))));
  }
  // The room the notices take over the page, kept clear for the cursor:
  // typing scrolls the line being typed above them, not under them.
  const noticesEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = noticesEl.current;
    const page = scroller.current;
    if (!editor || !el || !page) return;
    const keepRoom = () => {
      if (editor.isDestroyed) return;
      const top = el.getBoundingClientRect().top;
      const bottom = page.getBoundingClientRect().bottom;
      const room = el.childElementCount ? Math.max(0, Math.ceil(bottom - top) + NOTICE_GAP) : 0;
      editor.view.setProps({
        scrollThreshold: { top: 0, right: 0, left: 0, bottom: room },
        scrollMargin: { top: 5, right: 5, left: 5, bottom: Math.max(5, room) }, // 5: ProseMirror's own
      });
      // A notice come up over the line being typed: the page moves up so the
      // line shows.
      if (!room || !editor.isFocused) return;
      const caret = editor.view.coordsAtPos(editor.state.selection.head);
      const over = caret.bottom - (top - NOTICE_GAP);
      if (over > 0 && caret.top < bottom) page.scrollTop += over;
    };
    keepRoom();
    const watch = new ResizeObserver(keepRoom);
    watch.observe(el);
    return () => watch.disconnect();
  }, [editor]);

  // Pictures drawn a moment after an edit (pasted circuits, a new one) grow
  // and can push the cursor out of view: until the user types, moves the
  // cursor, scrolls or clicks, the page's growing scrolls it back into view
  // (his pick, 2026-12-05).
  useEffect(() => {
    const page = scroller.current;
    if (!editor || !page) return;
    let follow: { doc: PMNode; selection: Selection; until: number } | null = null;
    const edited = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged && transaction.scrolledIntoView)
        follow = { doc: editor.state.doc, selection: editor.state.selection, until: performance.now() + FOLLOW_MS };
    };
    const stop = () => (follow = null);
    const watch = new ResizeObserver(() => {
      if (!follow || editor.isDestroyed) return;
      const { state } = editor;
      const same = state.doc === follow.doc && state.selection.eq(follow.selection);
      if (!same || performance.now() > follow.until || !editor.isFocused) follow = null;
      else editor.view.dispatch(state.tr.scrollIntoView());
    });
    watch.observe(editor.view.dom);
    editor.on('transaction', edited);
    page.addEventListener('wheel', stop, { passive: true });
    page.addEventListener('mousedown', stop);
    return () => {
      watch.disconnect();
      editor.off('transaction', edited);
      page.removeEventListener('wheel', stop);
      page.removeEventListener('mousedown', stop);
    };
  }, [editor]);

  // "Reloaded", as the file changed in another app.
  useEffect(() => {
    if (status.reloaded) showNote(`Reloaded: ${status.reloaded} was changed in another app`);
  }, [status.reloaded, showNote]);

  // The session compares the file as it would be saved now with the file on
  // disk, and the compiler compiles it; both hear of every change.
  useEffect(() => {
    if (!editor) return;
    const detachSession = session.attach(() => writeAll(fromEditor(editor.state.doc, doc, preambleNow.current)));
    const detachCompiler = compiler.attach(() => {
      const layout = emptyLayout();
      const now = editor.state.doc;
      const text = writeAll(fromEditor(now, doc, preambleNow.current), layout);
      return { text, layout, doc: now };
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

  // \input{…} typed in the page shows its file at once, or offers to make it.
  useEffect(() => {
    if (!editor) return;
    return watchInputs(editor, doc, { bring: (n) => session.bring(n), missing: (n) => session.missing(n), make: (n) => session.make(n) }, () => preambleNow.current);
  }, [editor, doc, session]);

  // Enter or a double click on the title block opens the Document panel;
  // pasting OpenQASM may put up a notice.
  useEffect(() => {
    if (!editor) return;
    const storage = storageOf(editor.storage);
    storage.openDocument = (field) => {
      setRefsPanel(false);
      setDocPanel({ field, fromPage: true });
    };
    storage.note = showNote;
    return () => {
      storage.openDocument = null;
      storage.note = null;
    };
  }, [editor, showNote]);

  // ---- Image figures (docs/SPEC.md, "Figure") ----
  // Images picked, dropped or pasted are copied into figures/ beside the
  // document, then put in figures. The sample has no folder: it is saved
  // first (the Save dialog), as the image needs a place beside it.
  const folderFor = useCallback(async (): Promise<string | null> => {
    if (session.getStatus().path === null && !(await session.save('user'))) return null;
    return lead ?? session.getStatus().path;
  }, [session, lead]);
  const copyIn = useCallback(
    async (sources: ImageSource[]): Promise<string[] | null> => {
      const usable = sources.filter((s) => {
        const why = refusal(sourceName(s));
        if (why) showNote(why, true);
        return !why;
      });
      if (!usable.length) return null;
      const doc = await folderFor();
      if (!doc) return null;
      const paths: string[] = [];
      for (const s of usable) {
        try {
          const done = await actions.images.copyIn(doc, s);
          paths.push(done.path);
          const said = copiedNote(doc, s, done);
          if (said) showNote(said);
        } catch (e) {
          showNote(`Couldn’t put in ${sourceName(s).split(/[\\/]/).pop()}: ${String(e)}`, true);
        }
      }
      return paths;
    },
    [actions, folderFor, showNote],
  );
  const addImages = useCallback(
    async (sources: ImageSource[], at: DropAt | null) => {
      const paths = await copyIn(sources);
      if (paths?.length && editor && !editor.isDestroyed) insertImages(editor.view, paths, at);
    },
    [copyIn, editor],
  );
  const pickImage = useCallback(async () => {
    const path = await actions.pickImage();
    if (path) await addImages([{ path }], null);
  }, [actions, addImages]);
  const replaceImage = useCallback(
    async (id: string) => {
      const path = await actions.pickImage();
      const paths = path ? await copyIn([{ path }]) : null;
      if (paths?.length && editor && !editor.isDestroyed) changeImage(editor.view, id, { path: paths[0] });
    },
    [actions, copyIn, editor],
  );
  useEffect(() => {
    if (!editor) return;
    const storage = storageOf(editor.storage);
    storage.images = { pick: () => void pickImage(), add: (sources, at) => void addImages(sources, at) };
    return () => {
      storage.images = null;
    };
  }, [editor, pickImage, addImages]);

  // ---- Bloch spheres (docs/SPEC.md, "Bloch sphere") ----
  // A new sphere is drawn into figures/ beside the document, so the sample
  // is saved first, as for an image. The drawing waits for Python; the block
  // goes in even when there is none, and says so in the sphere's place.
  const addBloch = useCallback(async () => {
    const docPath = await folderFor();
    if (!docPath || !editor || editor.isDestroyed) return;
    try {
      const path = await python.freeFigure(docPath, 'bloch', takenFigures(editor.state));
      insertBloch(editor.view, path, editor.storage);
    } catch (e) {
      showNote(`Couldn’t put in a Bloch sphere: ${String(e)}`, true);
    }
  }, [folderFor, editor, showNote]);
  // Once it has come: ready, or why not. Stopped, nothing is said.
  useEffect(() => {
    if (!ownAsked) return;
    let seen = false;
    return watchPython(() => {
      const s = pythonNow();
      if (ownUnderway(s)) return void (seen = true);
      if (!seen) return;
      setOwnAsked(false);
      if (s?.python?.own) showNote('QuTeX’s own Python is ready. Paste the Qiskit code again to run it.');
      else if (s?.own?.state === 'failed') showNote(`Couldn’t download QuTeX’s own Python: ${s.own.problem}.`, true);
    });
  }, [ownAsked, showNote]);
  const choosePython = useCallback(async () => {
    const path = await actions.pickPython();
    if (!path) return;
    try {
      const got = await python.pick(path);
      await refreshPython();
      // A pick that failed before is answered now.
      setNotes((list) => list.filter((n) => !n.text.startsWith('Couldn’t use ')));
      showNote(`Using Qiskit ${got.qiskit}, with the Python in ${pythonPlace(got.path, pythonNow()?.home ?? null)}`);
    } catch (e) {
      showNote(pickRefused(path, pythonNow()?.home ?? null, e), true);
    }
  }, [actions, showNote]);
  useEffect(() => {
    if (!editor) return;
    const storage = storageOf(editor.storage);
    storage.bloch = { insert: () => void addBloch() };
    return () => {
      storage.bloch = null;
    };
  }, [editor, addBloch]);

  // ---- Circuits from Qiskit code (docs/SPEC.md, "Circuit") ----
  // Run by his own Python; each QuantumCircuit left in a variable becomes a
  // circuit block. `range`: where a paste put it, followed while the code
  // ran; else the cursor. The answer is null when it went in, or what went
  // wrong, for the caller to show.
  const runQiskit = useCallback(
    async (code: string, range: (() => [number, number]) | null): Promise<string | null> => {
      if (!editor) return null;
      if (!pythonNow()) await refreshPython();
      const s = pythonNow();
      if (!s?.python) return s?.problem ?? NO_PYTHON_FOR_CODE;
      showNote(RUNNING);
      let answer;
      try {
        answer = await python.runQiskit(code);
      } catch (e) {
        return `Couldn’t run the code: ${String(e)}`;
      } finally {
        setNotes((list) => list.filter((n) => n.key !== RUNNING));
      }
      const got = qiskitCircuits(answer);
      if ('error' in got) return got.error;
      if (!got.circuits.length && !got.tooBig.length && !got.failed.length) return NO_CIRCUITS;
      if (editor.isDestroyed) return null;
      insertCircuits(editor.view, got.circuits, range ? placeAfterWait(editor.state, range()) : null);
      editor.view.focus();
      const left = leftOutNote(got.tooBig);
      if (left) showNote(left);
      for (const f of failedNotes(got.failed)) showNote(f, true);
      return null;
    },
    [editor, showNote],
  );
  // ⌘V of Qiskit code asks first (his pick of 2026-12-06): Run, or Paste as
  // text. The place it was pasted is followed meanwhile.
  const offerQiskit = useCallback(
    (text: string) => {
      if (!editor) return;
      const { from, to } = editor.state.selection;
      const followed = follow(editor, [[from, to], insertionRange(editor.state)]);
      onCloseNotice.current.get(QISKIT_ASK)?.();
      onCloseNotice.current.set(QISKIT_ASK, followed.stop);
      const done = () => {
        setNotes((list) => list.filter((n) => n.key !== QISKIT_ASK));
        onCloseNotice.current.delete(QISKIT_ASK);
        followed.stop();
      };
      showAsk(QISKIT_ASK, 'This is Qiskit code. Run it to put in its circuits?', [
        {
          label: 'Run',
          run: () => {
            const block = followed.ranges()[1];
            done();
            void runQiskit(text, () => block).then((problem) => problem && showProblem(problem));
          },
        },
        {
          label: 'Paste as text',
          run: () => {
            const [a, b] = followed.ranges()[0];
            done();
            if (editor.isDestroyed) return;
            const storage = storageOf(editor.storage);
            const size = editor.state.doc.content.size;
            editor.view.dispatch(editor.state.tr.setSelection(TextSelection.between(editor.state.doc.resolve(Math.min(a, size)), editor.state.doc.resolve(Math.min(b, size)))));
            editor.view.focus();
            if (storage.qiskit) storage.qiskit.asText = true;
            try {
              editor.view.pasteText(text);
            } finally {
              if (storage.qiskit) storage.qiskit.asText = false;
            }
          },
        },
      ]);
    },
    [editor, showAsk, runQiskit, showProblem],
  );
  useEffect(() => {
    if (!editor) return;
    const storage = storageOf(editor.storage);
    storage.qiskit = {
      offer: offerQiskit,
      run: (code) => runQiskit(code, null),
      choosePython: () => void choosePython(),
      installPage: () => python.openInstallPage(),
      asText: false,
    };
    return () => {
      storage.qiskit = null;
    };
  }, [editor, offerQiskit, runQiskit, choosePython]);
  // The files are read again when the window comes forward: an image may
  // have been exported again under the same name meanwhile.
  const [seen, setSeen] = useState(0);
  useEffect(() => {
    const forward = () => setSeen((n) => n + 1);
    addEventListener('focus', forward);
    return () => removeEventListener('focus', forward);
  }, []);
  // A pick changed files beside the document (a picture, a .bib): read
  // again, and the PDF is out of date.
  const [seenTouched, setSeenTouched] = useState(gitStatus.touched);
  if (seenTouched !== gitStatus.touched) {
    setSeenTouched(gitStatus.touched);
    setSeen((n) => n + 1);
  }
  const touchedBefore = useRef(gitStatus.touched);
  useEffect(() => {
    if (touchedBefore.current === gitStatus.touched) return;
    touchedBefore.current = gitStatus.touched;
    compiler.filesChanged();
  }, [gitStatus.touched, compiler]);
  // ---- Citations (docs/SPEC.md, "Citations") ----
  // The References block of the .bib form names a .bib beside the document,
  // or several (\bibliography{refs,more}): read when known, again when the
  // window comes forward, and written at once by the References panel (his
  // pick of 2026-12-07), which then compiles again, as BibTeX reads them.
  const refsBlock = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const at = e ? referencesAt(e.state) : null;
      return at ? { form: at.data.form, name: at.data.name, style: at.data.style } : null;
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  const bibPaths = useMemo(
    () => (home !== null && refsBlock?.form === 'bib' ? bibNames(refsBlock.name).map((n) => bibPath(home, n)) : []),
    [home, refsBlock],
  );
  const bibProblem = useCallback((text: string) => showNote(text, true), [showNote]);
  const [bib, writeBibFile] = useBib(actions.bib, bibPaths, seen, bibProblem);
  const bibNow = useRef(bib);
  useLayoutEffect(() => {
    bibNow.current = bib;
  });
  // `written`: what goes with the change (the document's cites of a key
  // renamed), done once the file is written and before the compile that
  // starts, so BibTeX never sees the file without it.
  const writeBib = useCallback(
    async (text: string, at: string, written?: () => void) => {
      const ok = await writeBibFile(text, at);
      if (ok) {
        written?.();
        compiler.filesChanged();
      }
      return ok;
    },
    [writeBibFile, compiler],
  );
  // Whole entries added (Paste BibTeX, Import .bib…): to the block's .bib
  // (`into`, one of its names, or the first), or to a new <document>.bib
  // with a References block at the end, the sample being saved first. Keys
  // already in any of the block's files are left out.
  const addEntries = useCallback(
    async (entries: { key: string; text: string }[], from: string | null, into?: string): Promise<boolean> => {
      if (!editor) return false;
      const block = referencesAt(editor.state);
      if (block?.data.form === 'list') return false;
      const docPath = await folderFor();
      if (!docPath || editor.isDestroyed) return false;
      const names = block ? bibNames(block.data.name) : [];
      const name = into ?? names[0] ?? newBibName(docPath);
      const path = bibPath(docPath, name);
      let existing: string | null;
      try {
        existing = await actions.bib.read(path);
      } catch (e) {
        showNote(`Couldn’t read ${bibFileName(name)}: ${String(e)}`, true);
        return false;
      }
      // Where each key is already: this file as it is on disk, and the others as read.
      const have = new Map(readBib(existing ?? '').map((e) => [e.key, bibFileName(name)]));
      for (const f of bibNow.current.files) if (f.path !== path) for (const e of f.entries) if (!have.has(e.key)) have.set(e.key, f.name);
      const fresh = entries.filter((e) => !have.has(e.key));
      const file = bibFileName(name);
      const left = entries.length - fresh.length;
      const leftOut = left ? `; ${left === 1 ? 'one was' : `${left} were`} there already and left out` : '';
      if (!fresh.length) {
        const all = names.length > 1 ? bibFilesText(names) : file;
        showNote(entries.length === 1 ? `${entries[0].key} is already in ${have.get(entries[0].key) ?? file}` : `They are all in ${all} already`);
        return false;
      }
      if (!(await writeBib(appendEntries(existing ?? '', fresh.map((e) => e.text)), path))) return false;
      if (!block && !editor.isDestroyed) insertReferences(editor.view, bibData(name, bibStyleFor(lookOf(preambleNow.current).cls)));
      const what = fresh.length === 1 ? fresh[0].key : `${fresh.length} references`;
      showNote(`Added ${what}${from ? ` from ${from}` : ''} to ${file}${leftOut}`);
      return true;
    },
    [editor, folderFor, actions, writeBib, showNote],
  );
  const importBib = useCallback(async () => {
    const path = await actions.pickBib();
    if (!path) return;
    let text: string | null;
    try {
      text = await actions.bib.read(path);
    } catch (e) {
      return showNote(`Couldn’t read ${fileName(path)}: ${String(e)}`, true);
    }
    const found = readBib(text ?? '');
    if (!found.length) return showNote(`${fileName(path)} holds no BibTeX entries`, true);
    await addEntries(
      found.map((e) => ({ key: e.key, text: text!.slice(e.from, e.to) })),
      fileName(path),
    );
  }, [actions, addEntries, showNote]);
  const openReferences = useCallback(() => {
    setDocPanel(null);
    setRefsPanel(true);
  }, []);
  const closeReferences = useCallback(() => {
    setRefsPanel(false);
    editor?.commands.focus();
  }, [editor]);
  // References from the insert list or the / menu: the block made, with an
  // empty .bib beside the document (or the one there already); when there
  // is one, it is selected. The panel opens either way.
  const addReferencesBlock = useCallback(async () => {
    if (!editor) return;
    const block = referencesAt(editor.state);
    if (block) {
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, block.pos)).scrollIntoView());
      editor.view.focus();
      return openReferences();
    }
    const docPath = await folderFor();
    if (!docPath || editor.isDestroyed) return;
    const name = newBibName(docPath);
    const path = bibPath(docPath, name);
    const existing = await actions.bib.read(path).catch(() => null);
    if (existing === null && !(await writeBib('', path))) return;
    insertReferences(editor.view, bibData(name, bibStyleFor(lookOf(preambleNow.current).cls)));
    if (existing === null) showNote(`Made ${bibFileName(name)} beside the document for its references`);
    openReferences();
  }, [editor, folderFor, actions, writeBib, showNote, openReferences]);
  useEffect(() => {
    if (!editor) return;
    const storage = storageOf(editor.storage);
    storage.references = { insert: () => void addReferencesBlock(), open: openReferences };
    return () => {
      storage.references = null;
    };
  }, [editor, addReferencesBlock, openReferences]);
  // What numbering needs from outside the document: the preamble's
  // theorems and counters, its own files' included, and the .bbl of the last
  // compile.
  const within = doc.within; // changes with the main document's preamble (App.tsx)
  const wholeNow = useMemo(() => definedBy({ within, files: doc.files }, preamble), [preamble, doc, within]);
  const countingNow = useMemo(() => counting(wholeNow), [wholeNow]);
  // Where the title block is drawn from: a .sty only says how \title prints.
  const titlesNow = useMemo(() => wholePreamble(preamble, doc.files?.filter((f) => f.path.endsWith('.tex'))), [preamble, doc]);
  // How the class prints the paper, for the page's headings and title block.
  const lookNow = useMemo(() => lookOf(wholeNow), [wholeNow]);
  // The title, authors and date set after \begin{document}, for the panel.
  const frontNow = useEditorState({ editor, selector: ({ editor: e }) => (e ? ((frontNode(e.state.doc)?.node.attrs.latex as string | undefined) ?? null) : null) });
  // `what` names the field or action, so each starts its own step of undo.
  const frontWhat = useRef<string | null>(null);
  const changeFront = useCallback(
    (latex: string, what: string) => {
      if (!editor || editor.isDestroyed) return;
      setFront(editor.view, latex, what !== frontWhat.current);
      frontWhat.current = what;
    },
    [editor],
  );
  const natbibNow = useMemo(() => natbibSetup(wholeNow), [wholeNow]);
  const bstNow = styleIn(wholeNow);
  const macrosNow = useMemo(() => macrosOf(wholeNow ?? ''), [wholeNow]);
  const ownTex = compile.tex?.engine === 'tectonic';
  useEffect(() => {
    if (editor && !editor.isDestroyed) setNumbering(editor.view, { counting: countingNow, bbl: compile.bbl, natbib: natbibNow, bst: bstNow, macros: macrosNow, ownTex });
  }, [editor, countingNow, compile.bbl, natbibNow, bstNow, macrosNow, ownTex]);
  const printingNow = useEditorState({ editor, selector: ({ editor: e }) => (e ? (numbersKey.getState(e.state)?.printing ?? null) : null) });
  const refsForm = refsBlock?.form ?? null;
  const listItems = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const at = e ? referencesAt(e.state) : null;
      return at?.data.form === 'list' ? at.data.items : null;
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  // The references the cite picker offers, in the order the panel lists them.
  const citable = useMemo<EntryShown[]>(() => {
    if (refsForm === 'list') return (listItems ?? []).map((it) => ({ key: it.key, who: '', year: '', title: plainBib(it.text) }));
    if (refsForm !== 'bib') return [];
    const order = new Map((printingNow?.entries ?? []).map((e, i) => [e.key, i]));
    // A key in two files: BibTeX takes the first.
    const seenKeys = new Set<string>();
    return bib.entries
      .map(({ entry: e }, i) => ({ e, i }))
      .filter(({ e }) => !seenKeys.has(e.key) && !!seenKeys.add(e.key))
      .sort((a, b) => (order.get(a.e.key) ?? order.size + a.i) - (order.get(b.e.key) ?? order.size + b.i))
      .map(({ e }) => shownEntry(e));
  }, [refsForm, listItems, bib.entries, printingNow]);
  // The cite popup's Use natbib (his pick of 2026-12-07): natbib with
  // numbers, so the cites print as before, and the list's style made
  // natbib's version of it (plain to plainnat), which gives the author forms
  // their names. Offered only for a .bib whose style has such a version.
  const natbibFor = refsBlock?.form === 'bib' && !natbibNow ? natbibTwin(refsBlock.style ?? bstNow) : null;
  const addNatbib = useCallback(() => {
    const pre = preambleNow.current;
    const at = editor ? referencesAt(editor.state) : null;
    if (!editor || at?.data.form !== 'bib') return;
    const own = at.data.style;
    const was = own ?? bstNow;
    const twin = natbibTwin(was);
    if (!twin) return;
    const change = (p: string) => (own === null ? setStyleIn(addPackages(p, ['natbib']), twin) : addPackages(p, ['natbib']));
    const done = (where: string) => {
      if (own !== null) changeReferences(editor.view, { style: twin });
      showNote(`Added ${packageLine('natbib')} to ${where} and changed the list’s style from ${was} to ${twin}, natbib’s version of it`);
    };
    if (main) return void actions.changeMain(change).then((ok) => ok && done(fileName(main.path)));
    if (pre === null) return;
    setPreamble(change(pre));
    done('the preamble');
  }, [editor, main, actions, bstNow, setPreamble, showNote]);

  // Dropping image files from Finder (his pick of 2026-12-06): a line shows
  // the gap between blocks where they will go. The app hears the drop from
  // Tauri, with the files' paths; a plain browser (the checks in scripts/)
  // from the page, with the files' bytes.
  const [dropLine, setDropLine] = useState<{ top: number; left: number; width: number } | null>(null);
  useEffect(() => {
    if (!editor) return;
    const view = editor.view;
    const hasImages = (names: string[]) => names.some((n) => ['as-is', 'convert'].includes(imageFileKind(n)));
    if (isTauri()) {
      let images = false;
      // Tauri calls the position physical, but on macOS wry gives the
      // window's points as AppKit has them (wry 0.58, drag_drop.rs), so
      // they are used as they are there. Halved, a drop by the text missed it
      // and went to the cursor (found in the real app, 2026-12-06).
      const scale = /Mac/.test(navigator.userAgent) ? 1 : window.devicePixelRatio || 1;
      const stop = getCurrentWebview().onDragDropEvent(({ payload: p }) => {
        if (p.type === 'leave') return setDropLine(null);
        const x = p.position.x / scale;
        const y = p.position.y / scale;
        if (p.type === 'enter') images = hasImages(p.paths);
        if (p.type === 'enter' || p.type === 'over') return setDropLine(images ? (dropTarget(view, x, y)?.line ?? null) : null);
        setDropLine(null);
        const target = dropTarget(view, x, y);
        void addImages(
          p.paths.map((path) => ({ path })),
          target?.at ?? null,
        );
      });
      return () => void stop.then((unlisten) => unlisten());
    }
    const files = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const over = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      setDropLine(dropTarget(view, e.clientX, e.clientY)?.line ?? null);
    };
    const leave = (e: DragEvent) => {
      if (files(e) && !view.dom.contains(e.relatedTarget as Node | null)) setDropLine(null);
    };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setDropLine(null);
      const at = dropTarget(view, e.clientX, e.clientY)?.at ?? null;
      void Promise.all([...(e.dataTransfer?.files ?? [])].map((f) => fileSource(f, false))).then((sources) => addImages(sources, at));
    };
    const page = view.dom.closest('main') ?? view.dom;
    page.addEventListener('dragover', over as EventListener);
    page.addEventListener('dragleave', leave as EventListener);
    page.addEventListener('drop', drop as EventListener, true);
    return () => {
      page.removeEventListener('dragover', over as EventListener);
      page.removeEventListener('dragleave', leave as EventListener);
      page.removeEventListener('drop', drop as EventListener, true);
    };
  }, [editor, addImages]);

  // What blocks typed in a chapter opened by itself need and its main document
  // doesn't have: a notice offers to add it there. It goes once it's there.
  const wanted = useRef<{ packages: Package[]; envs: string[] }>({ packages: [], envs: [] });
  const askMain = useCallback(() => {
    const { packages, envs } = wanted.current;
    const gone = () => setNotes((list) => list.filter((n) => n.key !== MAIN_NEEDS));
    if (!main || !(packages.length || envs.length)) return;
    const { lines } = withNeeds(main.preamble, main.whole, packages, envs);
    if (!lines.length) {
      wanted.current = { packages: [], envs: [] };
      return gone();
    }
    const name = fileName(main.path);
    const run = async () => {
      // Its preamble as it is on disk now.
      let added: string[] = [];
      const done = await actions.changeMain((preamble) => {
        const got = withNeeds(preamble, main.whole, packages, envs);
        added = got.lines;
        return got.next;
      });
      if (!done) return; // the notice stays, to try again
      wanted.current = { packages: [], envs: [] };
      gone();
      if (added.length) showNote(`Added ${listed(added)} to ${name}`);
    };
    showAsk(MAIN_NEEDS, `This needs ${listed(lines)}, which ${name} doesn’t have.`, [{ label: `Add to ${name}`, run: () => void run() }]);
  }, [main, actions, showAsk, showNote]);
  useEffect(() => askMain(), [askMain]);

  // A block typed or changed that needs a package the preamble doesn't
  // load: the \usepackage line is added, and a notice says so.
  useEffect(() => {
    if (!editor) return;
    const heard = ({ editor: e, transaction }: { editor: Editor; transaction: Transaction }) => {
      if (!transaction.docChanged) return;
      // What a file the preamble brings in loads or defines is there too.
      const whole = definedBy(doc, preambleNow.current);
      const missing = missingAfter(transaction, e.state.doc, whole);
      const envs = theoremEnvsAfter(transaction, e.state.doc, whole);
      if (main) {
        if (!missing.length && !envs.length) return;
        wanted.current = { packages: [...wanted.current.packages, ...missing], envs: [...wanted.current.envs, ...envs] };
        return askMain();
      }
      if (preambleNow.current === null) return;
      const { next, lines } = withNeeds(preambleNow.current, whole!, missing, envs);
      if (!lines.length) return;
      setPreamble(next);
      showNote(`Added ${listed(lines)} to the preamble`);
    };
    editor.on('transaction', heard);
    return () => void editor.off('transaction', heard);
  }, [editor, doc, main, askMain, setPreamble, showNote]);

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
    w.currentTex = () => writeAll(fromEditor(editor.state.doc, doc, preambleNow.current));
    w.qutexEditor = editor;
    return () => {
      delete w.currentTex;
      delete w.qutexEditor;
    };
  }, [editor, doc]);

  // Edit > Undo and Redo in the menu bar (src/editor/editMenu.ts). The back
  // end sends them to this window alone: when it, or its PDF window, is in
  // front (docs/SPEC.md, "Windows"; with the PDF window in front this window
  // hasn't the keys, so no check for focus here, v0.5 step 1). In a plain
  // browser the checks call it as `window.qutexEditMenu`.
  useEffect(() => {
    if (!editor) return;
    const act = (action: EditAction) => editMenu(editor, action);
    if (!isTauri()) {
      if (!import.meta.env.DEV) return;
      const w = window as unknown as { qutexEditMenu?: (action: EditAction) => void };
      w.qutexEditMenu = (action) => editMenu(editor, action);
      return () => void delete w.qutexEditMenu;
    }
    const stops = [listenHere('menu-undo', () => act('undo')), listenHere('menu-redo', () => act('redo'))];
    return () => stops.forEach((stop) => void stop.then((unlisten) => unlisten()));
  }, [editor]);

  // File > Sync (v0.5 step 6): Sync for a document that syncs; for one that
  // doesn't, the Document panel at Sync with a Git address…. In a plain
  // browser the checks call it as `window.qutexSyncMenu`.
  useEffect(() => {
    const act = () => {
      if (gitSync.getStatus().git?.url) void gitSync.sync();
      else {
        setRefsPanel(false);
        setDocPanel({ field: null, fromPage: false, toSync: true });
        gitSync.openConnect();
      }
    };
    if (!isTauri()) {
      if (!import.meta.env.DEV) return;
      const w = window as unknown as { qutexSyncMenu?: () => void };
      w.qutexSyncMenu = act;
      return () => void delete w.qutexSyncMenu;
    }
    const stop = listenHere('menu-sync', act);
    return () => void stop.then((unlisten) => unlisten());
  }, [gitSync]);

  // What circuit blocks need from the window.
  const rawTexts = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return '';
      const texts: string[] = [];
      e.state.doc.forEach((n) => void (n.type.name === 'raw' && texts.push(String(n.attrs.latex))));
      return texts.join('\n');
    },
  });
  const columns = twoColumn(preamble, rawTexts ? [rawTexts] : []);
  const search = useMemo(() => graphicsPath(wholeNow), [wholeNow]);
  // Part (b): the picks waiting, outlined on the page and under their
  // figures, kept beside the tags of what came in.
  const picking = gitStatus.picking;
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const had = gitMarksOf(editor);
    const clashes = picking
      ? pickMarks(editor.state.doc, doc, preambleNow.current, picking, {
          label: picking.label,
          by: (p) => (p.by ? `by ${p.by.who}, ${agoLine(p.by.when, Date.now())}` : ''),
          picture: (p) => () => (home === null ? Promise.reject(MISSING) : actions.images.read(home, p.picture!.theirs!, search)),
          onPick: (p, choice) => void gitSync.pick(p.id, choice),
        }, had)
      : [];
    if (!clashes.length && !had.some((m) => 'clash' in m)) return;
    const onPick = new Set(clashes.map((m) => m.id));
    setGitMarks(editor, [...had.filter((m) => 'came' in m && !onPick.has(m.id)), ...clashes]);
  }, [editor, picking, doc, gitSync, actions, home, search]);
  const imageActions = useMemo<ImageActions>(
    () => ({
      read: (path) => (home === null ? Promise.reject(MISSING) : actions.images.read(home, path, search)),
      pick: () => void pickImage(),
      add: (sources, at) => void addImages(sources, at),
      replace: (id) => void replaceImage(id),
      saved: home !== null,
      seen,
    }),
    [actions, home, search, pickImage, addImages, replaceImage, seen],
  );
  const blochActions = useMemo<BlochActions>(
    () => ({
      // A sphere drawn makes the last PDF out of date, its file having been
      // missing or old when TeX ran.
      draw: (path, v) => (home === null ? Promise.reject(new Error('Save the document first.')) : python.drawBloch(home, path, v).then(() => compiler.filesChanged())),
      free: (path) =>
        home === null || !editor ? Promise.resolve(path) : python.freeFigure(home, /^figures\/([a-z0-9-]+?)(?:-\d+)?\.pdf$/.exec(path)?.[1] ?? 'bloch', takenFigures(editor.state)),
      choosePython: () => void choosePython(),
      installPage: () => python.openInstallPage(),
    }),
    [home, editor, choosePython, compiler],
  );
  const preambleStyle = styleIn(preamble);
  const referencesActions = useMemo<ReferencesActions>(
    () => ({
      bibName: bib.files.length ? bibFilesText(bib.files.map((f) => f.name)) : null,
      bibCount: bib.files.some((f) => f.text !== null) ? bib.entries.length : null,
      bibMissing: bib.files.find((f) => f.read && f.text === null)?.name ?? null,
      compiled: compile.upToDate,
      panelOpen: refsPanel,
      openPanel: openReferences,
      preambleStyle,
      setPreambleStyle: (style) => preambleNow.current !== null && setPreamble(setStyleIn(preambleNow.current, style)),
    }),
    [bib, compile.upToDate, refsPanel, openReferences, preambleStyle, setPreamble],
  );
  const circuitSetting = useMemo<CircuitSetting>(
    () => ({
      pictures: actions.pictures,
      images: imageActions,
      bloch: blochActions,
      references: referencesActions,
      layout,
      twoColumn: columns,
      editing: editingId ?? null,
      edit: editCircuit,
      actions: {
        copy: actions.copyText,
        note: showNote,
        saveFile: (suggested, text) => {
          const folder = status.path ? status.path.slice(0, status.path.length - fileName(status.path).length) : '';
          return actions.saveFile(folder + suggested, text, status.path).then((path) => path && fileName(path));
        },
      },
    }),
    [actions, imageActions, blochActions, referencesActions, layout, columns, showNote, status.path, editingId, editCircuit],
  );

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
  // A top-level block's LaTeX as the file has it (Copy LaTeX in its menu).
  const latexOf = (id: string): string | null => {
    if (!editor) return null;
    const layout = emptyLayout();
    const text = writeAll(fromEditor(editor.state.doc, doc, preambleNow.current), layout);
    const b = layout.blocks.find((x) => x.id === id);
    if (!b || b.from === undefined || b.to === undefined) return null;
    const { main, files } = unpack(text);
    return (b.file ? (files.find((f) => f.path === b.file)?.text ?? '') : main).slice(b.from, b.to);
  };
  const showBlockMenu = (pos: number, x: number, y: number) => {
    if (editor) actions.showMenu(blockActions(editor, pos, latexOf, (t) => void actions.copyText(t)), x, y);
  };

  return (
    <div className={`app layout-${layout}${circuitEditor ? ' with-circuit-editor' : ''}`}>
      <TitleBar
        editor={editor}
        name={status.name}
        sample={status.path === null}
        sidebar={sidebar}
        onSidebar={() => {
          hiddenForRoom.current = false;
          setSidebar(!sidebar);
        }}
        onHome={props.onHome}
        documentOpen={docPanel !== null}
        onDocument={() => {
          setRefsPanel(false);
          setDocPanel(docPanel ? null : { field: null, fromPage: false });
        }}
        documentButton={setDocButton}
      >
        {/* Save, when there is something autosave won't save: a sample, a
            change with autosave off, a file moved or a save that failed. */}
        {(status.path === null || status.problem !== null || (!status.autosave && status.dirty)) && (
          <button
            type="button"
            tabIndex={0}
            className="text-btn"
            title="Save (⌘S)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void session.save('user')}
          >
            <Save size={15} aria-hidden /> <span className="lbl">{status.path === null ? 'Save…' : 'Save'}</span>
          </button>
        )}
        <CompileBar
          state={<CompileState
              editor={editor}
              status={compile} onNoTex={actions.noTex} onFailure={() => actions.failure(compile.failure ?? '')}
              onPreamble={(line) => {
                setRefsPanel(false);
                setDocPanel({ field: null, fromPage: false, goLine: { line } });
              }}
            />}
          layout={layout}
          rightPane={rightPane || panelOpen}
          onCompile={compileNow}
          onOpenPdf={actions.openPdf}
          onRightPane={() => {
            // It hides or shows what is there: a panel takes the pane's place.
            setDocPanel(null);
            setRefsPanel(false);
            setRightPane(!(rightPane || panelOpen));
          }}
          onLayout={props.onLayout}
        />
      </TitleBar>
      <CircuitContext.Provider value={circuitSetting}>
      <div className="main">
        {sidebar && (
          <aside className="sidebar">
            {/* The outline and insert list scroll; Settings below them stays in view. */}
            <div className="side-scroll">
              <Outline editor={editor} />
              {panes && <InsertList editor={editor} />}
            </div>
            {/* Settings, also QuTeX > Settings… (⌘,), at the sidebar's foot. */}
            <button type="button" tabIndex={0} className="side-foot" title="Settings (⌘,)" onClick={() => openSettings()}>
              <Settings size={15} aria-hidden /> Settings
            </button>
          </aside>
        )}
        <main
          className={panes ? 'editor-scroll fill plain-bg' : 'editor-scroll fill page-bg'}
          ref={scroller}
          onContextMenu={(e) => {
            // A block's menu, from a right-click on it (his ask, 2026-12-17).
            if (!editor || !(e.target as Element).closest('.ProseMirror')) return;
            const view = editor.view;
            const pos = topBlockAt(view, e.clientX, e.clientY);
            if (pos === null) return;
            e.preventDefault();
            selectBlockAt(view, pos, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos);
            view.focus();
            showBlockMenu(pos, e.clientX, e.clientY);
          }}
          onMouseDownCapture={(e) => {
            // A printed piece opens as its text, at the left: a column scrolled
            // sideways (Panes) goes back there once the button is up. Capture,
            // as the editor takes a title's piece away during the press.
            if ((e.target as Element).closest('.raw-print, .printed-pieces'))
              window.addEventListener('mouseup', () => requestAnimationFrame(() => scroller.current?.scrollTo({ left: 0 })), { once: true });
          }}
          onMouseDown={(e) => {
            // A click beside the text (the grey around the page, the page's
            // margins) deselects: no outline, no cursor until a click in text
            // (his pick, 2026-12-17).
            const t = e.target as Element;
            if (!editor || !(t === e.currentTarget || t === sheet || t.classList.contains('blocks'))) return;
            e.preventDefault();
            (document.activeElement as HTMLElement | null)?.blur();
            // WebKit draws the cursor wherever the selection is in editable text, focused or not.
            getSelection()?.removeAllRanges();
            editor.view.dispatch(editor.state.tr.setMeta(currentKey, { active: false, focusId: null }).setMeta('addToHistory', false));
          }}
        >
          <article
            className={panes ? 'column' : 'sheet'}
            ref={setSheet}
            data-cls={lookNow.cls}
            data-ieee={lookNow.ieee}
            data-society={lookNow.society}
            data-layout={lookNow.layout}
            data-journal={lookNow.journal}
          >
            {/* Before the text, so ⇧Tab from it gets there. */}
            {editor && <BlockTag editor={editor} sheet={sheet} show={showBlockMenu} />}
            <PreambleContext.Provider value={titlesNow}>
              <EditorContent editor={editor} className="blocks" />
            </PreambleContext.Provider>
            {editor && <AddAtEnd editor={editor} />}
            <ListToolbar editor={editor} sheet={sheet} />
            <SlashMenu editor={editor} sheet={sheet} />
            <CitePicker editor={editor} sheet={sheet} entries={citable} numbers={printingNow?.labels ?? null} onOpenReferences={openReferences} />
            <CitePopup editor={editor} sheet={sheet} entries={citable} printing={printingNow} style={citeStyle(natbibNow, bstNow, null)} onOpenReferences={openReferences} onUseNatbib={natbibFor ? addNatbib : null} />
          </article>
        </main>
        {/* The Document panel takes a column on the right, in place of the right pane. */}
        {docPanel && (
          <DocumentPanel
            preamble={preamble}
            onChange={setPreamble}
            front={frontNow}
            onFront={changeFront}
            field={docPanel.field}
            onClose={closeDocPanel}
            sync={gitSync}
            name={status.name}
            saved={status.path !== null}
            toSync={docPanel.toSync}
            errors={compile.errors.filter((e) => e.where.kind === 'preamble')}
            goLine={docPanel.goLine}
          />
        )}
        {refsPanel && !docPanel && (
          <ReferencesPanel
            editor={editor}
            bib={bib}
            sample={status.path === null}
            newFile={home === null ? null : bibFileName(newBibName(home))}
            addEntries={addEntries}
            writeBib={writeBib}
            importBib={() => void importBib()}
            note={showNote}
            onClose={closeReferences}
          />
        )}
        {panes && rightPane && !docPanel && !refsPanel && (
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
              <PdfPane
                name={status.name}
                doc={pdfDoc}
                empty={<PdfNote state={{ kind: compileState(compile).kind, failure: compile.failure }} onNoTex={actions.noTex} />}
                sync={sync}
              />
            ) : (
              <SelectedBlock editor={editor} doc={doc} />
            )}
          </div>
        )}
      </div>
      {circuitEditor && (
        <CircuitEditor editor={editor} id={circuitEditor.id} figure={editedFigure} focus={circuitEditor.focus} onClose={closeCircuitEditor} />
      )}
      </CircuitContext.Provider>
      {dropLine && <div className="drop-line" style={dropLine} aria-hidden />}
      <Notices notices={notices} onClose={closeNotice} ref={noticesEl} />
      <StatusBar session={session} compiler={compiler} sync={gitSync} pages={pdfDoc?.numPages ?? null} />
    </div>
  );
}
