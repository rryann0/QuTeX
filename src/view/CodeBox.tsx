import { useEffect, useRef } from 'react';
import { EditorView } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { tags } from '@lezer/highlight';

// LaTeX colors from the approved mockups (mockups/src/RawLatex.tsx).
const latexColors = HighlightStyle.define([
  { tag: tags.keyword, color: '#1d4ed8' },
  { tag: tags.tagName, color: '#1d4ed8' },
  { tag: tags.bracket, color: '#52525b' },
  { tag: tags.comment, color: '#71717a', fontStyle: 'italic' },
  { tag: tags.string, color: '#047857' },
  { tag: tags.atom, color: '#9333ea' },
  { tag: tags.number, color: '#b45309' },
]);

// CodeMirror 6 with the stex mode, showing a raw LaTeX block. Read-only until
// the editor arrives (v0.1, step 2).
export function CodeBox({ source, label }: { source: string; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: source,
        extensions: [
          StreamLanguage.define(stex),
          syntaxHighlighting(latexColors),
          EditorView.lineWrapping,
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorView.contentAttributes.of({ 'aria-label': label }),
        ],
      }),
    });
    return () => view.destroy();
  }, [source, label]);
  return <div className="codebox" ref={host} />;
}
