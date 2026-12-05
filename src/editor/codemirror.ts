// CodeMirror 6 with LaTeX colors, for raw LaTeX blocks, an equation's LaTeX
// and the title fields KaTeX-style drawing can't show.

import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { tags } from '@lezer/highlight';
import { EditorView } from '@codemirror/view';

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

export const latexLanguage = [StreamLanguage.define(stex), syntaxHighlighting(latexColors), EditorView.lineWrapping];
