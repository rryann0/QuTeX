// The toolbar's |ψ⟩ button and its menu (docs/SPEC.md, "Notation helpers";
// his pick of 2026-12-06): Ket and Bra, each showing what to type for it,
// then the common states and the gate matrices. A pick goes in at the caret
// when typing math, else in the text or as a new equation (ketMenu.ts). A
// state or gate puts in its definition, or with Settings' "Put in the symbol
// alone", its symbol.
//
// Opened with the pointer, the menu leaves the keyboard where it was, so a
// pick goes in where the caret is. Opened from the keyboard, it takes the
// keyboard: the arrow keys move, Return picks, Esc goes back to the button.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { ChevronDown } from 'lucide-react';
import { mathHtml } from '../editor/katex.ts';
import { putNotation } from '../editor/ketMenu.ts';
import type { Put } from '../editor/ketMenu.ts';
import { GATES, STATES, itemLatex } from '../editor/notation.ts';
import type { MenuItem } from '../editor/notation.ts';
import { ketSymbolsSetting, openSettings } from '../settings.ts';

const Tex = ({ latex }: { latex: string }) => <span className="ket-math" dangerouslySetInnerHTML={{ __html: mathHtml(latex, false) ?? latex }} />;

// The menu's items in reading order, with the row each sits in (for ↑ ↓).
type Entry =
  | { key: string; row: number; kind: 'slot'; slot: 'ket' | 'bra' }
  | { key: string; row: number; kind: 'item'; item: MenuItem; state: boolean }
  | { key: string; row: number; kind: 'settings' };

const ENTRIES: Entry[] = [
  { key: 'ket', row: 0, kind: 'slot', slot: 'ket' },
  { key: 'bra', row: 1, kind: 'slot', slot: 'bra' },
  ...STATES.map((item, i): Entry => ({ key: `state-${item.id}`, row: 2 + Math.floor(i / 4), kind: 'item', item, state: true })),
  ...GATES.map((item): Entry => ({ key: `gate-${item.id}`, row: 4, kind: 'item', item, state: false })),
  { key: 'settings', row: 5, kind: 'settings' },
];

const SLOTS = {
  ket: { name: 'Ket', shown: '\\ket{\\dots}', typed: '|psi>', example: '\\ket{\\psi}' },
  bra: { name: 'Bra', shown: '\\bra{\\dots}', typed: '<psi|', example: '\\bra{\\psi}' },
};

function KetCard(props: { alone: boolean; fromKeyboard: boolean; onPick: (put: Put) => void; onClose: (back: boolean) => void }) {
  const { alone } = props;
  const [active, setActive] = useState<string | null>(props.fromKeyboard ? 'ket' : null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const card = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (props.fromKeyboard) buttons.current.get('ket')?.focus();
  }, [props.fromKeyboard]);

  // In a narrow window the card moves left to stay inside it.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const over = el.getBoundingClientRect().right - (innerWidth - 8);
    if (over > 0) el.style.left = `${el.offsetLeft - Math.min(over, el.getBoundingClientRect().left - 8)}px`;
  }, []);

  const go = (key: string) => {
    setActive(key);
    buttons.current.get(key)?.focus();
  };

  // ← → go through the items in reading order; ↑ ↓ to the row above or
  // below, keeping to the same column where there is one.
  const move = (e: React.KeyboardEvent) => {
    const at = ENTRIES.findIndex((x) => x.key === active);
    const here = ENTRIES[at] ?? ENTRIES[0];
    let next: Entry | undefined;
    if (e.key === 'ArrowRight') next = ENTRIES[(at + 1) % ENTRIES.length];
    else if (e.key === 'ArrowLeft') next = ENTRIES[(at - 1 + ENTRIES.length) % ENTRIES.length];
    else if (e.key === 'Home') next = ENTRIES[0];
    else if (e.key === 'End') next = ENTRIES[ENTRIES.length - 1];
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const rows = ENTRIES[ENTRIES.length - 1].row + 1;
      const row = (here.row + (e.key === 'ArrowDown' ? 1 : rows - 1)) % rows;
      const column = ENTRIES.filter((x) => x.row === here.row).indexOf(here);
      const inRow = ENTRIES.filter((x) => x.row === row);
      next = inRow[Math.min(column, inRow.length - 1)];
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      props.onClose(true);
      return;
    } else return;
    e.preventDefault();
    if (next) go(next.key);
  };

  const pick = (x: Entry) => {
    if (x.kind === 'settings') {
      props.onClose(false);
      openSettings('general');
    } else if (x.kind === 'slot') props.onPick({ slot: x.slot });
    else props.onPick({ latex: itemLatex(x.item, alone), inline: alone && x.state });
  };

  // What the item pointed at or focused puts in, drawn as it will show.
  const shown = ENTRIES.find((x) => x.key === active);
  const preview = !shown ? null : shown.kind === 'slot' ? SLOTS[shown.slot].example : shown.kind === 'item' ? itemLatex(shown.item, alone) : null;

  const button = (x: Entry, className: string, label: string, content: React.ReactNode, title?: string) => (
    <button
      key={x.key}
      ref={(el) => {
        if (el) buttons.current.set(x.key, el);
        else buttons.current.delete(x.key);
      }}
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={x.key === active ? `${className} on` : className}
      aria-label={label}
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={() => setActive(x.key)}
      onFocus={() => setActive(x.key)}
      onClick={() => pick(x)}
    >
      {content}
    </button>
  );

  const slotRow = (x: Entry & { kind: 'slot' }) => {
    const s = SLOTS[x.slot];
    return button(
      x,
      'pop-item ket-slot',
      `${s.name}: put one in and type its name, or type ${s.typed}`,
      <>
        <span className="ket-slot-name">{s.name}</span>
        <Tex latex={s.shown} />
        <span className="ket-typed">
          type <kbd>{s.typed}</kbd>
        </span>
      </>,
    );
  };

  const items = (state: boolean) =>
    ENTRIES.filter((x): x is Entry & { kind: 'item' } => x.kind === 'item' && x.state === state).map((x) =>
      button(x, 'ket-cell', x.item.label, <Tex latex={x.item.shown} />, x.item.typed ? `${x.item.label}. Type ${x.item.typed} for the symbol alone.` : x.item.label),
    );

  return (
    <div className="popover ket-menu" role="menu" aria-label="Kets, states and gates" onKeyDown={move} ref={card}>
      {slotRow(ENTRIES[0] as Entry & { kind: 'slot' })}
      {slotRow(ENTRIES[1] as Entry & { kind: 'slot' })}
      <div className="pop-sep" role="separator" />
      <div className="pop-h">States</div>
      <div className="ket-grid states" role="group" aria-label="States">
        {items(true)}
      </div>
      <div className="pop-h">Gates</div>
      <div className="ket-grid gates" role="group" aria-label="Gates">
        {items(false)}
      </div>
      <div className="pop-sep" role="separator" />
      <div className="ket-foot">
        <div className="ket-preview" aria-hidden>
          {preview ? <Tex latex={preview} /> : <span className="ket-preview-empty">Point at a state or gate to see what it puts in.</span>}
        </div>
        {button(
          ENTRIES[ENTRIES.length - 1],
          'ket-settings',
          alone ? 'Puts in the symbol alone. Change in Settings' : 'Puts in the definition. Change in Settings',
          <>
            {alone ? 'Puts in the symbol alone.' : 'Puts in the definition.'} <span className="ket-settings-link">Settings…</span>
          </>,
        )}
      </div>
    </div>
  );
}

export function KetButton({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState<{ fromKeyboard: boolean } | null>(null);
  const [alone, setAlone] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const show = (fromKeyboard: boolean) => {
    // Settings' switch, as it is now: it may have changed since last time.
    void ketSymbolsSetting().then(setAlone);
    setOpen({ fromKeyboard });
  };
  const close = (back: boolean) => {
    setOpen(null);
    if (back) button.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    // A click anywhere else closes it; so does the keyboard leaving it, and
    // Esc while the keyboard is still in the document.
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(null);
    };
    const left = (e: FocusEvent) => {
      if (open.fromKeyboard && box.current && !box.current.contains(e.target as Node)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || box.current?.contains(document.activeElement)) return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(null);
    };
    addEventListener('mousedown', away);
    addEventListener('focusin', left);
    addEventListener('keydown', esc, { capture: true });
    return () => {
      removeEventListener('mousedown', away);
      removeEventListener('focusin', left);
      removeEventListener('keydown', esc, { capture: true });
    };
  }, [open]);

  return (
    <div className="ket-menu-box" ref={box}>
      <button
        ref={button}
        type="button"
        tabIndex={0}
        className="text-btn ket"
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-label="Kets, states and gates"
        title="Kets, states and gates (or type |psi> anywhere)"
        onMouseDown={(e) => e.preventDefault()}
        // A click from the keyboard (Return, Space) has no click count.
        onClick={(e) => (open ? setOpen(null) : show(e.detail === 0))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            show(true);
          }
        }}
      >
        <span className="ket-label" dangerouslySetInnerHTML={{ __html: mathHtml('\\ket{\\psi}', false) ?? '|ψ⟩' }} />
        <ChevronDown size={13} aria-hidden className="ket-more" />
      </button>
      {open && (
        <KetCard
          alone={alone}
          fromKeyboard={open.fromKeyboard}
          onClose={close}
          onPick={(put) => {
            setOpen(null);
            putNotation(editor, put);
          }}
        />
      )}
    </div>
  );
}
