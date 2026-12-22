// The toolbar in the window's title bar (docs/SPEC.md, "What both share"),
// from the approved mockups (mockups/src/Chrome.tsx): the file name (it opens
// the Document panel, step 5), the
// style menu, bold and italic, the buttons that insert an equation, a list or
// a raw LaTeX block, then (step 4) whether the PDF is up to date, Compile,
// Open PDF or the right pane's button, and the layout toggle. Circuit came
// with v0.2 step 2, and the |ψ⟩ menu with step 4 (KetMenu.tsx). Home and
// Inline math came with his rule that a main feature has a button
// (2026-12-05). In a narrow window the text and insert buttons move to a
// second row (his pick of look B, 2026-12-06; useTight below). Figure came
// with v0.3 step 3, and its menu of Image… and Bloch sphere with step 4, as
// did the chevron beside Circuit: From Qiskit code… and From OpenQASM…
// (InsertMenus.tsx).

import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Bold, Braces, ChevronDown, Columns3, ExternalLink, FileText, House, Italic, List, PanelLeft, PanelRight, Play, Quote, Radical, Sigma, Superscript, Table } from 'lucide-react';
import { currentStyle, inText, insertBlock, insertInlineMath, isItalic, setStyle, toggleItalic } from '../editor/commands.ts';
import type { InsertKind, Style } from '../editor/commands.ts';
import { currentTopPos, nestedTable } from '../editor/plugins.ts';
import { kindLabel } from '../editor/schema.ts';
import { KetButton } from './KetMenu.tsx';
import { canFootnote, insertFootnote } from '../editor/footnotes.ts';
import { startCite } from './CitePicker.tsx';
import { CircuitButtons, FigureMenu } from './InsertMenus.tsx';
import { kindsOffered, makeTheorem, theoremHere, theoremsIn, unmakeTheorem } from '../editor/theorems.ts';

// Buttons that act on the document keep the cursor where it is. Every
// button says tabIndex={0}: WebKit's Tab skips a button without one unless
// the Mac's keyboard navigation setting is on.
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

function IconButton(props: { label: string; pressed?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode; keys?: string }) {
  return (
    <button
      type="button"
      tabIndex={0}
      className="icon-btn"
      aria-label={props.label}
      title={props.keys ? `${props.label} (${props.keys})` : props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onMouseDown={keepFocus}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

const STYLES: { value: string; label: string }[] = [
  { value: 'paragraph', label: 'Paragraph' },
  { value: '1', label: 'Heading 1' },
  { value: '2', label: 'Heading 2' },
  { value: '3', label: 'Heading 3' },
];

// The theorem kinds are styles too (round 1's look B, his pick of
// 2026-12-09). Picked in a paragraph, it becomes that kind of theorem; in a
// theorem's text, the kind changes, and Paragraph takes the theorem apart.
function StyleMenu({ editor }: { editor: Editor }) {
  const { style, kind, thm, kinds } = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const top = currentTopPos(e.state);
      // A table in a list or a theorem names itself, not the block around it.
      const pos = top === null ? null : (nestedTable(e.state, top)?.pos ?? top);
      const node = pos === null ? null : e.state.doc.nodeAt(pos);
      const here = theoremHere(e.state);
      const inText = here && e.state.selection.$from.parent.type.name === 'paragraph';
      return {
        style: currentStyle(e.state),
        kind: node ? kindLabel(node.type.name, node.attrs) : '',
        thm: inText ? (here.node.attrs.env as string) : null,
        kinds: kindsOffered(theoremsIn(e.state)),
      };
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  const value = thm !== null ? `thm:${thm}` : style === null ? '' : String(style);
  const pick = (v: string) => {
    if (v.startsWith('thm:')) return makeTheorem(editor, v.slice(4));
    if (thm !== null) return unmakeTheorem(editor);
    setStyle(editor, (v === 'paragraph' ? 'paragraph' : Number(v)) as Style);
  };
  return (
    <label className="style-menu">
      <select aria-label="Text style" value={value} disabled={style === null && thm === null} onChange={(e) => pick(e.target.value)}>
        {style === null && thm === null && <option value="">{kind || 'Paragraph'}</option>}
        {STYLES.map((s) => (
          <option key={s.value} value={s.value} disabled={thm !== null && s.value !== 'paragraph'}>
            {s.label}
          </option>
        ))}
        {kinds.length > 0 && (
          <optgroup label="Theorem">
            {kinds.map((k) => (
              <option key={k.env} value={`thm:${k.env}`}>
                {k.title}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <ChevronDown size={14} aria-hidden />
    </label>
  );
}

// In a narrow window the insert buttons show their icons only (styles.css);
// with less room still, so do the buttons on the right (useTight).
function InsertButton(props: { editor: Editor; kind: InsertKind; icon: ReactNode; label: string; keys?: string; title?: string }) {
  const { editor, kind, icon, label, keys } = props;
  return (
    <button
      type="button"
      tabIndex={0}
      className="text-btn"
      aria-label={label}
      title={props.title ?? (keys ? `Insert ${label.toLowerCase()} (${keys})` : `Insert ${label.toLowerCase()}`)}
      onMouseDown={keepFocus}
      onClick={() => insertBlock(editor, kind)}
    >
      {icon} <span className="lbl">{label}</span>
    </button>
  );
}

export type LayoutName = 'page' | 'panes';

// Page or Three panes (docs/SPEC.md, "The main window").
export function LayoutToggle({ layout, onLayout }: { layout: LayoutName; onLayout: (l: LayoutName) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label="Layout">
      <button type="button" tabIndex={0} role="radio" aria-checked={layout === 'page'} title="Page" onClick={() => onLayout('page')}>
        <FileText size={15} aria-hidden /> <span className="lbl">Page</span>
      </button>
      <button type="button" tabIndex={0} role="radio" aria-checked={layout === 'panes'} title="Three panes" onClick={() => onLayout('panes')}>
        <Columns3 size={15} aria-hidden /> <span className="lbl">Panes</span>
      </button>
    </div>
  );
}

// The right end of the toolbar: the PDF's state, Compile, then Open PDF
// (Page) or the right pane's button (Three panes), and the toggle.
export function CompileBar(props: {
  state: ReactNode;
  layout: LayoutName;
  rightPane: boolean;
  onCompile: () => void;
  onOpenPdf: () => void;
  onRightPane: () => void;
  onLayout: (l: LayoutName) => void;
}) {
  return (
    <>
      {props.state}
      <button type="button" tabIndex={0} className="text-btn" title="Compile now (⌘↩)" onMouseDown={keepFocus} onClick={props.onCompile}>
        <Play size={15} aria-hidden /> <span className="lbl">Compile</span>
      </button>
      {props.layout === 'page' ? (
        <button type="button" tabIndex={0} className="text-btn" title="Open the PDF in its own window" onClick={props.onOpenPdf}>
          <ExternalLink size={15} aria-hidden /> <span className="lbl">Open PDF</span>
        </button>
      ) : (
        <IconButton label={props.rightPane ? 'Hide right pane' : 'Show right pane'} pressed={props.rightPane} onClick={props.onRightPane}>
          <PanelRight size={17} aria-hidden />
        </IconButton>
      )}
      <LayoutToggle layout={props.layout} onLayout={props.onLayout} />
    </>
  );
}

// When the toolbar doesn't fit, it makes room in three steps, and takes each
// back once there is room for it again: first the insert buttons show their
// icons only, as in a narrow window (a long file name, Save and the PDF's
// state at once); then the buttons on the right do too, keeping their
// tooltips, and the file name is cut short, to no less than 120px (about 14
// letters); then the text and insert buttons move to a second row under the
// band, where they keep their words while there is room, and the file name
// grows back (cut to no less than 40px only if the band alone can't hold
// it). The real window opens 1280 wide, where the sample, with Save…, needs
// the second step. Returns 0 to 3.
const ROWS = 3;
const NAME_KEPT = 120;
// The widest words the compile state shows while a document is edited
// (src/compile/status.ts; "Downloading…" is narrower); "Couldn’t compile",
// "No TeX found" and "Couldn’t get TeX files" are wider, but rare, and
// counting them cost the sample its one row at 1470. A step they take comes
// back when they go.
const WIDEST_STATES = ['PDF out of date'];
let measurer: CanvasRenderingContext2D | null = null;
function useTight(header: RefObject<HTMLElement | null>): number {
  const [level, setLevel] = useState(0);
  // Both kept less the toolbar's width, so a step taken at one width is
  // judged right at another (a window made 735 wide, then 1470 at once,
  // kept the second step).
  const short = useRef<number[]>([]); // the room at each level when it ran short (negative)
  const gave = useRef<number[]>([]); // the room each level made, measured once in it
  const rare = useRef<boolean[]>([]); // each level ran short only by the rare words
  useLayoutEffect(() => {
    const el = header.current;
    if (!el) return;
    const spacer = el.querySelector<HTMLElement>(':scope > .spacer');
    const name = el.querySelector<HTMLElement>('.docname-text');
    const widestIn = (ctx: CanvasRenderingContext2D) => Math.max(...WIDEST_STATES.map((t) => ctx.measureText(t).width));
    // How much wider than those the words are now, shown or kept for
    // VoiceOver.
    const statusOver = () => {
      const lbl = el.querySelector<HTMLElement>('.compile-state .lbl');
      const ctx = (measurer ??= document.createElement('canvas').getContext('2d'));
      if (!lbl || !ctx) return 0;
      ctx.font = getComputedStyle(lbl).font;
      return Math.max(0, Math.ceil(ctx.measureText(lbl.textContent ?? '').width - widestIn(ctx)));
    };
    // The compile state's words change as it compiles ("PDF up to date",
    // "PDF out of date", "Compiling…"), so the room is measured as if they
    // were its widest. Else a wider state took the toolbar a step down while
    // typing, and the step never came back (found in the real app at 1280).
    const statusExtra = () => {
      const lbl = el.querySelector<HTMLElement>('.compile-state .lbl');
      const style = lbl && getComputedStyle(lbl);
      // None yet, or the words kept only for VoiceOver at this step.
      if (!lbl || !style || style.position === 'absolute' || style.display === 'none') return 0;
      const ctx = (measurer ??= document.createElement('canvas').getContext('2d'));
      if (!ctx) return 0;
      ctx.font = style.font;
      return Math.max(0, Math.ceil(widestIn(ctx) - lbl.getBoundingClientRect().width));
    };
    // The room left at the right end: the spacer's width, or less than
    // nothing when the last button runs past the toolbar's padding.
    const room = () => {
      const last = el.lastElementChild as HTMLElement | null;
      if (!spacer || !last) return 0;
      const end = el.getBoundingClientRect().left + el.clientWidth - parseFloat(getComputedStyle(el).paddingRight);
      return spacer.offsetWidth + Math.min(0, end - last.getBoundingClientRect().right) - statusExtra();
    };
    const measure = () => {
      if (!spacer) return;
      // From the second step the file name is cut by as much as the toolbar
      // runs short, and grows back as room comes.
      if (name && level < 2) name.style.maxWidth = '';
      else if (name)
        for (let i = 0; i < 3; i++) {
          const want = Math.min(name.scrollWidth, Math.max(level < ROWS ? NAME_KEPT : 40, name.clientWidth + room()));
          if (Math.abs(want - name.clientWidth) <= 0.5) break;
          name.style.maxWidth = `${want}px`;
        }
      // The room there would be with the file name uncut.
      const free = room() - (name ? name.scrollWidth - name.clientWidth : 0);
      if (room() < -1 && level < ROWS) {
        short.current[level] = free - el.clientWidth;
        rare.current[level] = room() + statusOver() >= -1;
        setLevel(level + 1);
        return;
      }
      if (level === 0) return;
      // Taken for words like "Couldn’t compile", which have gone: back.
      if (rare.current[level - 1] && statusOver() === 0) {
        rare.current[level - 1] = false;
        gave.current[level] = 0;
        setLevel(level - 1);
        return;
      }
      if (!gave.current[level]) gave.current[level] = Math.max(1, free - el.clientWidth - short.current[level - 1]);
      // A step comes back with 4px to spare: the compile state's words are
      // counted at their widest, so they no longer move the room.
      if (free > gave.current[level] + 4) {
        gave.current[level] = 0;
        setLevel(level - 1);
      }
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  });
  return level;
}

export function TitleBar(props: {
  editor: Editor;
  name: string;
  sample: boolean;
  sidebar: boolean;
  onSidebar: () => void;
  onHome: () => void;
  documentOpen: boolean;
  onDocument: () => void;
  documentButton: (el: HTMLButtonElement | null) => void;
  children?: ReactNode;
}) {
  const { editor, documentButton } = props;
  const header = useRef<HTMLElement>(null);
  const tight = useTight(header);
  const { bold, italic, text, footnote } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: isItalic(e),
      text: inText(e.state),
      footnote: inText(e.state) && canFootnote(e.state),
    }),
  });
  const rows = tight >= ROWS;
  const groups = (
    <>
      <div className="tb-group" role="toolbar" aria-label="Text">
        <StyleMenu editor={editor} />
        <IconButton label="Bold" keys="⌘B" pressed={bold} disabled={!text} onClick={() => editor.chain().focus().toggleMark('bold').run()}>
          <Bold size={16} aria-hidden />
        </IconButton>
        <IconButton label="Italic" keys="⌘I" pressed={italic} disabled={!text} onClick={() => toggleItalic(editor)}>
          <Italic size={16} aria-hidden />
        </IconButton>
        <IconButton label="Inline math" keys="$" disabled={!text} onClick={() => insertInlineMath(editor)}>
          <Radical size={16} aria-hidden />
        </IconButton>
        <IconButton label="Cite" keys="[@" disabled={!text} onClick={() => startCite(editor)}>
          <Quote size={16} aria-hidden />
        </IconButton>
        <IconButton label="Footnote" disabled={!footnote} onClick={() => insertFootnote(editor)}>
          <Superscript size={16} aria-hidden />
        </IconButton>
      </div>
      <div className="tb-group" role="toolbar" aria-label="Insert">
        <InsertButton editor={editor} kind="equation" icon={<Sigma size={15} aria-hidden />} label="Equation" keys="⇧⌘E" />
        <InsertButton editor={editor} kind="list" icon={<List size={15} aria-hidden />} label="List" />
        <InsertButton editor={editor} kind="raw" icon={<Braces size={15} aria-hidden />} label="Raw LaTeX" keys="⇧⌘L" />
        <CircuitButtons editor={editor} />
        <FigureMenu editor={editor} />
        <InsertButton editor={editor} kind="table" icon={<Table size={15} aria-hidden />} label="Table" />
        <KetButton editor={editor} />
      </div>
    </>
  );
  const classes = ['titlebar', tight >= 1 && 'tight', tight >= 2 && 'tight-2', rows && 'rows'];
  return (
    <>
      <header className={classes.filter(Boolean).join(' ')} ref={header} data-tauri-drag-region>
        <div className="lights-space" data-tauri-drag-region />
        {/* The home screen in this window (his ask, 2026-12-15); ⌘N opens it in a window of its own, so the tooltip names no keys. */}
        <IconButton label="Home" onClick={props.onHome}>
          <House size={17} aria-hidden />
        </IconButton>
        <IconButton label={props.sidebar ? 'Hide sidebar' : 'Show sidebar'} pressed={props.sidebar} onClick={props.onSidebar}>
          <PanelLeft size={17} aria-hidden />
        </IconButton>
        <button
          ref={documentButton}
          type="button"
          tabIndex={0}
          className="docname"
          aria-haspopup="dialog"
          aria-expanded={props.documentOpen}
          title={`${props.name}: title, author, preamble and Sync`}
          onClick={props.onDocument}
        >
          <FileText size={15} aria-hidden />
          <span className="docname-text">{props.name}</span>
          {props.sample && <span className="tag">Sample</span>}
          <ChevronDown size={14} aria-hidden className="docname-more" />
        </button>
        {!rows && groups}
        <div className="spacer" data-tauri-drag-region />
        {props.children}
      </header>
      {rows && <div className="toolrow">{groups}</div>}
    </>
  );
}
