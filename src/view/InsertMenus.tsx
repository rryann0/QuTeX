// The toolbar's Figure and Circuit buttons with menus (v0.3 step 4; his
// picks of 2026-12-06). Figure opens a menu: Image… and Bloch sphere.
// Circuit still puts in an empty circuit at once; the chevron beside it opens
// a menu: From Qiskit code… and From OpenQASM…, each a card to paste or type
// the code into, under the button.

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { Atom, Check, ChevronDown, Code, FileCode, Image, Orbit } from 'lucide-react';
import { insertBlock } from '../editor/commands.ts';
import { pasteQasm } from '../editor/circuits.ts';
import { storageOf } from '../editor/plugins.ts';
import { readPasted } from '../circuit/paste.ts';
import { pythonPlace } from '../file/python.ts';
import { downloadOwn, offersOwn, ownOffer, ownUnderway, usePythonStatus } from './pythonStatus.ts';

const keep = (e: React.MouseEvent) => e.preventDefault();

export interface Item {
  label: string;
  kind: string; // its colour (styles.css)
  icon: ReactNode;
  pick: () => void;
  checked?: boolean; // one of a choice (a table's Lines menu): a tick in the icon's place when picked
  disabled?: boolean;
}

// Closes on a click elsewhere, on Esc, and when the keyboard leaves it.
export function useDismiss(open: boolean, box: React.RefObject<HTMLElement | null>, close: (back: boolean) => void) {
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && close(false);
    const left = (e: FocusEvent) => box.current && e.target instanceof Node && e.target !== document.body && !box.current.contains(e.target) && close(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close(true);
    };
    addEventListener('mousedown', away);
    addEventListener('focusin', left);
    addEventListener('keydown', esc, { capture: true });
    return () => {
      removeEventListener('mousedown', away);
      removeEventListener('focusin', left);
      removeEventListener('keydown', esc, { capture: true });
    };
  }, [open, box, close]);
}

// A menu of items under a button: ↑ ↓ move, Return picks, Esc closes.
export function Menu({ label, items, onClose }: { label: string; items: Item[]; onClose: (back: boolean) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => list.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(), []);
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(at + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
  };
  return (
    <div className="popover insert-menu" role="menu" aria-label={label} ref={list} onKeyDown={move}>
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          tabIndex={-1}
          role={it.checked === undefined ? 'menuitem' : 'menuitemradio'}
          aria-checked={it.checked}
          disabled={it.disabled}
          className="pop-item"
          data-kind={it.kind}
          onMouseDown={keep}
          onClick={() => {
            onClose(false);
            it.pick();
          }}
        >
          <span className="pop-icon" aria-hidden>
            {it.checked === undefined ? it.icon : it.checked && <Check size={15} />}
          </span>
          {it.label}
        </button>
      ))}
    </div>
  );
}

// Figure ▾: Image… or Bloch sphere.
export function FigureMenu({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback((back: boolean) => {
    setOpen(false);
    if (back) button.current?.focus();
  }, []);
  useDismiss(open, box, close);
  const items: Item[] = [
    { label: 'Image…', kind: 'image', icon: <Image size={15} />, pick: () => insertBlock(editor, 'image') },
    { label: 'Bloch sphere', kind: 'bloch', icon: <Orbit size={15} />, pick: () => insertBlock(editor, 'bloch') },
  ];
  return (
    <div className="menu-box" ref={box}>
      <button
        ref={button}
        type="button"
        tabIndex={0}
        className="text-btn"
        aria-label="Figure"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Insert a figure: an image, or a Bloch sphere"
        onMouseDown={keep}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Image size={15} aria-hidden /> <span className="lbl">Figure</span>
        <ChevronDown size={13} aria-hidden className="menu-more" />
      </button>
      {open && <Menu label="Insert a figure" items={items} onClose={close} />}
    </div>
  );
}

// Circuit, and the chevron beside it: From Qiskit code… or From OpenQASM….
export function CircuitButtons({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState<'menu' | 'qiskit' | 'qasm' | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const chevron = useRef<HTMLButtonElement>(null);
  const close = useCallback((back: boolean) => {
    setOpen(null);
    if (back) chevron.current?.focus();
  }, []);
  useDismiss(open === 'menu', box, close);
  const items: Item[] = [
    { label: 'From Qiskit code…', kind: 'circuit', icon: <Code size={15} />, pick: () => setOpen('qiskit') },
    { label: 'From OpenQASM…', kind: 'circuit', icon: <FileCode size={15} />, pick: () => setOpen('qasm') },
  ];
  return (
    <div className="menu-box split" ref={box}>
      <button type="button" tabIndex={0} className="text-btn split-main" aria-label="Circuit" title="Insert a circuit" onMouseDown={keep} onClick={() => insertBlock(editor, 'circuit')}>
        <Atom size={15} aria-hidden /> <span className="lbl">Circuit</span>
      </button>
      <button
        ref={chevron}
        type="button"
        tabIndex={0}
        className="text-btn split-more"
        aria-label="More ways to put in a circuit"
        aria-haspopup="menu"
        aria-expanded={open === 'menu'}
        title="A circuit from Qiskit code or OpenQASM"
        onMouseDown={keep}
        onClick={() => setOpen(open === 'menu' ? null : 'menu')}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && open !== 'menu') {
            e.preventDefault();
            setOpen('menu');
          }
        }}
      >
        <ChevronDown size={13} aria-hidden />
      </button>
      {open === 'menu' && <Menu label="Put in a circuit" items={items} onClose={close} />}
      {(open === 'qiskit' || open === 'qasm') && <CodeCard editor={editor} kind={open} onClose={close} />}
    </div>
  );
}

const PLACEHOLDER = {
  qiskit: 'from qiskit import QuantumCircuit\n\nqc = QuantumCircuit(2)\nqc.h(0)\nqc.cx(0, 1)\nqc.measure_all()',
  qasm: 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\nh q[0];\ncx q[0], q[1];',
};

// The card to paste or type the code into. Qiskit code is run by his own
// Python; each QuantumCircuit it leaves in a variable becomes a circuit
// block, labelled from the variable's name.
function CodeCard({ editor, kind, onClose }: { editor: Editor; kind: 'qiskit' | 'qasm'; onClose: (back: boolean) => void }) {
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const status = usePythonStatus();
  const card = useRef<HTMLDivElement>(null);
  const hint = useId();
  const title = kind === 'qiskit' ? 'Circuits from Qiskit code' : 'Circuits from OpenQASM';
  useDismiss(!running, card, onClose);
  const qiskit = storageOf(editor.storage).qiskit;
  const noPython = kind === 'qiskit' && status !== null && !status.python;
  // QuTeX's own Python offered while there is none (v0.5 step 5).
  const own = noPython && !status.problem && offersOwn(status) ? status : null;
  const go = async () => {
    if (!code.trim() || running) return;
    if (kind === 'qasm') {
      const read = readPasted(code);
      if (!read) return setProblem('This isn’t OpenQASM: it starts with the line OPENQASM 2.0;');
      if ('error' in read) return setProblem(read.error);
      onClose(false);
      pasteQasm(editor.view, code, storageOf(editor.storage).note);
      editor.view.focus();
      return;
    }
    if (!qiskit) return;
    setRunning(true);
    setProblem(null);
    const why = await qiskit.run(code);
    setRunning(false);
    if (why) setProblem(why);
    else onClose(false);
  };
  return (
    <div className="popover code-card" role="dialog" aria-label={title} ref={card}>
      <div className="code-card-h">{title}</div>
      <label className="field">
        <span>{kind === 'qiskit' ? 'Paste or type Python that makes QuantumCircuits' : 'Paste or type OpenQASM 2'}</span>
        <textarea
          className="mono"
          tabIndex={0}
          name="code"
          rows={9}
          spellCheck={false}
          // The card opens to be typed in.
          autoFocus
          placeholder={PLACEHOLDER[kind]}
          value={code}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? hint : undefined}
          onChange={(e) => {
            setCode(e.target.value);
            setProblem(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.metaKey) {
              e.preventDefault();
              void go();
            }
          }}
        />
        {problem && (
          <span className="field-problem" id={hint}>
            {problem}
          </span>
        )}
      </label>
      {kind === 'qiskit' && (
        <p className="code-card-note">
          {status?.python
            ? `Each QuantumCircuit the code leaves in a variable becomes a circuit, labelled from its name. Runs with Qiskit ${status.python.qiskit}, ${status.python.own ? 'in QuTeX’s own Python' : `in the Python in ${pythonPlace(status.python.path, status.home)}`}.`
            : status
              ? (status.problem ??
                ownUnderway(status) ??
                (own ? ownOffer(own, 'Qiskit code is run by Python with Qiskit, and QuTeX found none.') : 'Qiskit code is run by Python with Qiskit, and QuTeX found none.'))
              : 'Looking for Python with Qiskit…'}
        </p>
      )}
      {own && (
        // The Python buttons on a row of their own, over Cancel and Run.
        <div className="code-card-python">
          {!ownUnderway(own) && (
            <button type="button" tabIndex={0} className="text-btn primary" onClick={() => void downloadOwn().then((why) => why && setProblem(why))}>
              {own.own.state === 'failed' ? 'Download again' : 'Download Python'}
            </button>
          )}
          <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => qiskit?.choosePython()}>
            Choose Python…
          </button>
          <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => qiskit?.installPage()}>
            How to install Qiskit
          </button>
        </div>
      )}
      <div className="code-card-actions">
        {noPython && !own && (
          <>
            <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => qiskit?.choosePython()}>
              Choose Python…
            </button>
            <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => qiskit?.installPage()}>
              How to install Qiskit
            </button>
          </>
        )}
        <span className="spacer" />
        <button type="button" tabIndex={0} className="text-btn bordered" disabled={running} onClick={() => onClose(true)}>
          Cancel
        </button>
        <button type="button" tabIndex={0} className="text-btn primary" title="⌘↩" disabled={!code.trim() || running || noPython} onClick={() => void go()}>
          {kind === 'qiskit' ? (running ? 'Running…' : 'Run') : 'Put in'}
        </button>
      </div>
    </div>
  );
}
