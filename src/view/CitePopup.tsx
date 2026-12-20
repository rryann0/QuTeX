// The cite chip's popup (v0.4 step 1; docs/DECISIONS.md, 2026-12-07): while
// a cite chip is selected, by a click or the arrow keys, a card under it
// changes its form (\citep, \citet and natbib's others, each shown as the
// PDF would print it), its notes and its references. ↩ goes into it, Esc
// back to the text. Round 1 had a second look, a bar; he picked the card.

import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { BookMarked, ChevronDown, ChevronRight, Plus, Quote, Trash2, X } from 'lucide-react';
import { citeNotes, citeText, isCite } from '../latex/cites.ts';
import type { CiteEntry, CiteStyle } from '../latex/cites.ts';
import type { EntryShown } from '../latex/bib.ts';
import { storageOf } from '../editor/plugins.ts';
import { domAt } from '../editor/footnotes.ts';
import { cursorAfter, keysOf, noteField, noteLatex, notesFor, removeCite, removeCiteKey, selectedCite, setCiteCommand, setCiteNotes } from '../editor/citePopup.ts';
import type { SelectedCite } from '../editor/citePopup.ts';
import { startCite } from './CitePicker.tsx';

// The forms a cite can take. With natbib: in brackets and in the sentence
// first, then the rest of natbib's commands; without it LaTeX has \cite alone.
const MAIN = ['citep', 'citet'];
const MORE = ['citealt', 'citealp', 'citeauthor', 'citeyear', 'citeyearpar', 'citenum', 'citet*', 'citep*', 'citealt*', 'citealp*', 'citeauthor*', 'Citet', 'Citep', 'Citealt', 'Citealp', 'Citeauthor', 'citetalias', 'citepalias'];
// Whether a form takes notes: natbib's take two, \citenum none.
const takesNotes = (command: string) => isCite(command) && citeNotes(command) > 0;

interface Form {
  command: string;
  text: string; // what the PDF would print
  known: boolean;
  superscript?: boolean;
}

function formsOf(cite: SelectedCite, entries: Map<string, CiteEntry> | null, style: CiteStyle): { main: Form[]; more: Form[]; current: string } {
  const print = (command: string): Form => {
    const notes = takesNotes(command) ? cite.notes : [];
    const shown = citeText({ command, key: cite.key, notes }, entries, style);
    return { command, text: shown.text, known: shown.known, superscript: shown.superscript };
  };
  if (!style.natbib) return { main: [print('cite')], more: [], current: 'cite' };
  // natbib's \cite is \citet with authors and years, and \citep with numbers
  // or a note (and in REVTeX's RMP).
  const current = cite.command === 'cite' ? (cite.notes.length || !style.authorYear || style.citep ? 'citep' : 'citet') : cite.command;
  const main = MAIN.map(print);
  const seen = new Set(main.map((f) => f.text));
  // Shown only when it prints something of its own: a starred form only
  // where the full list of authors differs, a capital only where a name
  // starts small (van Dam).
  const more = MORE.map(print).filter((f) => f.command === current || (f.known && !seen.has(f.text) && !!seen.add(f.text)));
  return { main, more, current };
}

// Where the card sits: under the chip or above it, and how tall it may be
// where it doesn't fit either side (null: as tall as it is).
interface Place {
  above: boolean;
  max: number | null;
  height: number;
}
const UNDER: Place = { above: false, max: null, height: 0 };

// The cite as LaTeX, for the card's foot.
const latexOf = (c: SelectedCite) => `\\${c.command}${c.notes.map((n) => `[${n}]`).join('')}{${c.key}}`;

export function CitePopup(props: {
  editor: Editor;
  sheet: HTMLElement | null;
  entries: EntryShown[];
  printing: { cites: Map<string, CiteEntry>; style: CiteStyle } | null;
  style: CiteStyle;
  onOpenReferences(): void;
  // Without natbib: loads it with numbers and gives the list natbib's twin of
  // its style; null where the style has no twin (or the list is written in
  // the file), as the author forms would then print "(author?)".
  onUseNatbib: (() => void) | null;
}) {
  const { editor, sheet } = props;
  const cite = useEditorState({ editor, selector: ({ editor: e }) => selectedCite(e.state), equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place>(UNDER);
  const [moreOpen, setMoreOpen] = useState(false);
  const [lastPos, setLastPos] = useState<number | null>(null);
  if ((cite?.pos ?? null) !== lastPos) {
    setLastPos(cite?.pos ?? null);
    setMoreOpen(false);
    setPlace(UNDER);
  }
  const show = !!cite && !!sheet && cite.command !== 'nocite';

  // ↩ on a selected chip goes into the card (and doesn't split the line
  // over it, as ProseMirror would).
  useLayoutEffect(() => {
    const storage = storageOf(editor.storage);
    if (!show) return;
    const keys = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.shiftKey || e.metaKey) return false;
      e.preventDefault();
      box.current?.querySelector<HTMLElement>('[data-first]')?.focus();
      return true;
    };
    storage.slashKeys = keys;
    return () => {
      if (storage.slashKeys === keys) storage.slashKeys = null;
    };
  });
  // Under the chip where it fits in the editor's view, else above it; where
  // neither side has room, on the roomier side, scrolling inside.
  const opened = moreOpen;
  useLayoutEffect(() => {
    if (!show || !box.current || !cite || !sheet) return;
    const chipNow = domAt(editor.view, cite.pos);
    if (!(chipNow instanceof HTMLElement)) return;
    const c = chipNow.getBoundingClientRect();
    const view = sheet.closest('.editor-scroll')?.getBoundingClientRect();
    const roomTop = Math.max(view?.top ?? 0, 0) + 8;
    const roomBottom = Math.min(view?.bottom ?? innerHeight, innerHeight) - 8;
    const natural = box.current.scrollHeight;
    const under = roomBottom - c.bottom - 6;
    const over = c.top - 6 - roomTop;
    let next: Place;
    if (natural <= under) next = UNDER;
    else if (natural <= over) next = { above: true, max: null, height: natural };
    else if (under >= over) next = { above: false, max: under, height: under };
    else next = { above: true, max: over, height: over };
    if (next.above !== place.above || next.max !== place.max || next.height !== place.height) setPlace(next);
  }, [show, lastPos, opened, cite, sheet, editor, place]);

  if (!show || !cite || !sheet) return null;
  const chip = domAt(editor.view, cite.pos) as HTMLElement | null;
  if (!chip) return null;
  const c = chip.getBoundingClientRect();
  const s = sheet.getBoundingClientRect();
  // Within the editor's view, not over the outline or the PDF beside it.
  const area = sheet.closest('.editor-scroll')?.getBoundingClientRect();
  const roomLeft = Math.max(area?.left ?? 0, 0) + 8;
  const roomRight = Math.min(area?.right ?? innerWidth, innerWidth) - 8;
  const width = Math.min(380, roomRight - roomLeft);
  const left = Math.max(roomLeft, Math.min(c.left - 6, roomRight - width));
  const top = place.above ? c.top - s.top - sheet.clientTop - place.height - 6 : c.bottom - s.top - sheet.clientTop + 6;

  const style = props.printing?.style ?? props.style;
  const { main, more, current } = formsOf(cite, props.printing?.cites ?? null, style);
  const view = editor.view;
  const back = () => view.focus();
  const two = style.natbib;
  const [before, after] = cite.notes.length === 2 ? cite.notes : ['', cite.notes[0] ?? ''];
  const notesTaken = takesNotes(current);
  const setNote = (which: 'before' | 'after', typed: string) => {
    const was = which === 'before' ? before : after;
    const latex = noteLatex(typed, noteField(was), was);
    setCiteNotes(view, cite.pos, which === 'before' ? notesFor(latex, after, two) : notesFor(before, latex, two));
  };
  const pickForm = (command: string) => {
    if (command !== current) setCiteCommand(view, cite.pos, command, takesNotes(command) ? cite.notes : []);
  };
  const keys = keysOf(cite.key);
  const shownOf = (k: string) => props.entries.find((e) => e.key === k);
  const num = (k: string) => props.printing?.cites.get(k)?.num;
  const add = () => {
    cursorAfter(view, cite.pos);
    startCite(editor);
  };
  const fieldKeys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      back();
    }
  };
  const keep = (e: React.MouseEvent) => e.preventDefault();
  const natbibButton = props.onUseNatbib;
  const printed = (f: Form): ReactNode => <span className={f.superscript ? 'cp-print sup' : 'cp-print'}>{f.text}</span>;

  return (
    <div className="popover cite-pop" ref={box} style={{ top, left: left - s.left - sheet.clientLeft, width, maxHeight: place.max ?? undefined, overflowY: place.max ? 'auto' : undefined }} role="dialog" aria-label="Citation" onKeyDown={(e) => e.key === 'Escape' && back()}>
      <div className="cp-h">
        <Quote size={13} aria-hidden /> Citation
        <span className="cp-grow" />
        <button type="button" tabIndex={0} className="icon-btn" title="Remove the citation" aria-label="Remove the citation" onMouseDown={keep} onClick={() => removeCite(view, cite.pos)}>
          <Trash2 size={14} aria-hidden />
        </button>
      </div>
      <div className="cp-sec" role="radiogroup" aria-label="Form">
        <div className="cp-label">Form</div>
        {main.map((f, i) => (
          <FormRow key={f.command} form={f} on={f.command === current} first={i === 0} onPick={pickForm}>
            {printed(f)}
          </FormRow>
        ))}
        {more.length > 0 && (
          <>
            <button type="button" tabIndex={0} className="cp-more" aria-expanded={moreOpen} onMouseDown={keep} onClick={() => setMoreOpen(!moreOpen)}>
              {moreOpen ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />} More forms
            </button>
            {(moreOpen || more.some((f) => f.command === current)) &&
              more.map((f) => (
                <FormRow key={f.command} form={f} on={f.command === current} onPick={pickForm}>
                  {printed(f)}
                </FormRow>
              ))}
          </>
        )}
        {!style.natbib && (
          <p className="cp-hint">
            Author forms, such as Grover [3], need natbib.
            {natbibButton && (
              <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={keep} onClick={natbibButton}>
                Use natbib
              </button>
            )}
          </p>
        )}
      </div>
      {notesTaken && (
        <div className="cp-sec cp-notes">
          {two && (
            <label className="cp-note">
              <span>Before</span>
              <input type="text" value={noteField(before)} placeholder="e.g. see" onChange={(e) => setNote('before', e.target.value)} onKeyDown={fieldKeys} spellCheck={false} />
            </label>
          )}
          <label className="cp-note">
            <span>{two ? 'After' : 'Note'}</span>
            <input type="text" value={noteField(after)} placeholder="e.g. p. 3" onChange={(e) => setNote('after', e.target.value)} onKeyDown={fieldKeys} spellCheck={false} />
          </label>
        </div>
      )}
      <div className="cp-sec">
        <div className="cp-label">{keys.length === 1 ? 'Reference' : `${keys.length} references`}</div>
        <ul className="cp-refs">
          {keys.map((k) => {
            const e = shownOf(k);
            return (
              <li key={k}>
                <span className="cp-ref">
                  <span className="refs-top">
                    <span className="refs-who">{e ? `${e.who || e.title}${e.year ? `, ${e.year}` : ''}` : k}</span>
                    {num(k) && style.authorYear === false && <span className="refs-num">[{num(k)}]</span>}
                    <code>{k}</code>
                  </span>
                  {e?.who && e.title && <span className="refs-title">{e.title}</span>}
                </span>
                <button type="button" tabIndex={0} className="icon-btn" title="Open in References" aria-label={`Open ${k} in References`} onMouseDown={keep} onClick={props.onOpenReferences}>
                  <BookMarked size={14} aria-hidden />
                </button>
                {keys.length > 1 && (
                  <button type="button" tabIndex={0} className="icon-btn" title="Take out of this citation" aria-label={`Take ${k} out of this citation`} onMouseDown={keep} onClick={() => removeCiteKey(view, cite.pos, k)}>
                    <X size={14} aria-hidden />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <button type="button" tabIndex={0} className="text-btn cp-add" onMouseDown={keep} onClick={add}>
          <Plus size={14} aria-hidden /> Add a reference
        </button>
      </div>
      <div className="cite-foot">
        <kbd>esc</kbd> back to the text · writes <code>{latexOf(cite)}</code>
      </div>
    </div>
  );
}

function FormRow(props: { form: Form; on: boolean; first?: boolean; onPick(command: string): void; children: ReactNode }) {
  const { form, on } = props;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      tabIndex={0}
      data-first={props.first || undefined}
      className={on ? 'cp-form on' : 'cp-form'}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => props.onPick(form.command)}
    >
      <span className="cp-dot" aria-hidden />
      {props.children}
      <code>\{form.command}</code>
    </button>
  );
}
