// The toolbar in the window's title bar (docs/SPEC.md, "What both share"),
// from the approved mockups (mockups/src/Chrome.tsx). Step 2 has the parts
// that work now: the file name, the style menu, bold and italic, and the
// buttons that insert an equation, a list or a raw LaTeX block. Compile, the
// PDF and the layout toggle arrive with step 4; Circuit and the ket with v0.2.

import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Bold, Braces, ChevronDown, FileText, Italic, List, PanelLeft, Sigma } from 'lucide-react';
import { currentStyle, inText, insertBlock, isItalic, setStyle, toggleItalic } from '../editor/commands.ts';
import type { InsertKind, Style } from '../editor/commands.ts';
import { currentTopPos } from '../editor/plugins.ts';
import { kindLabel } from '../editor/schema.ts';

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

function StyleMenu({ editor }: { editor: Editor }) {
  const { style, kind } = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const pos = currentTopPos(e.state);
      const node = pos === null ? null : e.state.doc.nodeAt(pos);
      return { style: currentStyle(e.state), kind: node ? kindLabel(node.type.name, node.attrs) : '' };
    },
  });
  return (
    <label className="style-menu">
      <select
        aria-label="Text style"
        value={style === null ? '' : String(style)}
        disabled={style === null}
        onChange={(e) => setStyle(editor, (e.target.value === 'paragraph' ? 'paragraph' : Number(e.target.value)) as Style)}
      >
        {style === null && <option value="">{kind || 'Paragraph'}</option>}
        {STYLES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <ChevronDown size={14} aria-hidden />
    </label>
  );
}

function InsertButton({ editor, kind, icon, label, keys }: { editor: Editor; kind: InsertKind; icon: ReactNode; label: string; keys?: string }) {
  return (
    <button
      type="button"
      tabIndex={0}
      className="text-btn"
      title={keys ? `Insert ${label.toLowerCase()} (${keys})` : `Insert ${label.toLowerCase()}`}
      onMouseDown={keepFocus}
      onClick={() => insertBlock(editor, kind)}
    >
      {icon} {label}
    </button>
  );
}

export function TitleBar(props: { editor: Editor; name: string; sample: boolean; sidebar: boolean; onSidebar: () => void }) {
  const { editor } = props;
  const { bold, italic, text } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ bold: e.isActive('bold'), italic: isItalic(e), text: inText(e.state) }),
  });
  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="lights-space" data-tauri-drag-region />
      <IconButton label={props.sidebar ? 'Hide sidebar' : 'Show sidebar'} pressed={props.sidebar} onClick={props.onSidebar}>
        <PanelLeft size={17} aria-hidden />
      </IconButton>
      <div className="docname" data-tauri-drag-region>
        <FileText size={15} aria-hidden />
        <span>{props.name}</span>
        {props.sample && <span className="tag">Sample</span>}
      </div>
      <div className="tb-group" role="toolbar" aria-label="Text">
        <StyleMenu editor={editor} />
        <IconButton label="Bold" keys="⌘B" pressed={bold} disabled={!text} onClick={() => editor.chain().focus().toggleMark('bold').run()}>
          <Bold size={16} aria-hidden />
        </IconButton>
        <IconButton label="Italic" keys="⌘I" pressed={italic} disabled={!text} onClick={() => toggleItalic(editor)}>
          <Italic size={16} aria-hidden />
        </IconButton>
      </div>
      <div className="tb-group" role="toolbar" aria-label="Insert">
        <InsertButton editor={editor} kind="equation" icon={<Sigma size={15} aria-hidden />} label="Equation" keys="⇧⌘E" />
        <InsertButton editor={editor} kind="list" icon={<List size={15} aria-hidden />} label="List" />
        <InsertButton editor={editor} kind="raw" icon={<Braces size={15} aria-hidden />} label="Raw LaTeX" keys="⇧⌘L" />
      </div>
      <div className="spacer" data-tauri-drag-region />
    </header>
  );
}
