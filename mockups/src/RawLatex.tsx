import { useEffect, useRef } from 'react';
import { EditorView, lineNumbers } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { StreamLanguage, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { tags } from '@lezer/highlight';

const latexColors = HighlightStyle.define([
  { tag: tags.keyword, color: '#1d4ed8' },
  { tag: tags.tagName, color: '#1d4ed8' },
  { tag: tags.bracket, color: '#52525b' },
  { tag: tags.comment, color: '#71717a', fontStyle: 'italic' },
  { tag: tags.string, color: '#047857' },
  { tag: tags.atom, color: '#9333ea' },
  { tag: tags.number, color: '#b45309' },
]);

// CodeMirror 6 with the stex mode: the editor inside the raw LaTeX block.
export function CodeBox({
  source,
  numbers = false,
  plain = false,
  label,
}: {
  source: string;
  numbers?: boolean;
  plain?: boolean;
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: source,
        extensions: [
          ...(plain ? [] : [StreamLanguage.define(stex), syntaxHighlighting(latexColors)]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': label }),
          ...(numbers ? [lineNumbers()] : []),
        ],
      }),
    });
    return () => view.destroy();
  }, [source, numbers, plain, label]);
  return <div className="codebox" ref={host} />;
}
