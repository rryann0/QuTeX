// Notices that pop up at the bottom of the window (his ask after v0.2 step 2:
// the status bar is easy to miss). A note ("Added \usepackage{tikz} to the
// preamble", "Saved the figure as grover-2q.tex") leaves after six seconds,
// or later while the pointer rests on it. A problem (a save that failed, a
// file moved, a paste that didn't read) is red and stays until it is fixed or
// closed. Each can be closed with its ×. Notes are read out politely by a
// screen reader; a problem is read out at once. A question (Qiskit code
// pasted) has buttons, and stays until one is picked or it is closed. A note
// that lasts (QuTeX's own TeX getting its files the first time) stays while
// what it tells of goes on.

import { useEffect, useState } from 'react';
import type { Ref } from 'react';
import { CircleAlert, Info, X } from 'lucide-react';

export interface Notice {
  id: number; // a notice put up again (the same key) starts its time again
  key: string; // a newer notice with the same key takes its place
  text: string;
  problem: boolean;
  detail?: string; // the whole message, shown when the pointer rests on it
  // A question (Qiskit code pasted: Run, or Paste as text): its buttons, and
  // it stays until one is picked or it is closed.
  actions?: { label: string; run: () => void }[];
  stay?: boolean; // a note that stays until the window takes it away, or it is closed
}

export const NOTE_MS = 6000;

function NoticeView({ notice, onClose }: { notice: Notice; onClose: (key: string) => void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (notice.problem || notice.actions || notice.stay || held) return;
    const t = setTimeout(() => onClose(notice.key), NOTE_MS);
    return () => clearTimeout(t);
  }, [notice.id, notice.key, notice.problem, notice.actions, notice.stay, held, onClose]);
  const Icon = notice.problem ? CircleAlert : Info;
  return (
    <div
      className={notice.problem ? 'notice problem' : 'notice'}
      role={notice.problem ? 'alert' : undefined}
      title={notice.detail}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
    >
      <Icon size={16} className="notice-icon" aria-hidden />
      <span className="notice-text">{notice.text}</span>
      {notice.actions?.map((a, i) => (
        <button key={a.label} type="button" tabIndex={0} className={i === 0 ? 'text-btn primary notice-act' : 'text-btn bordered notice-act'} onMouseDown={(e) => e.preventDefault()} onClick={a.run}>
          {a.label}
        </button>
      ))}
      <button type="button" tabIndex={0} className="notice-close" aria-label="Close notice" onMouseDown={(e) => e.preventDefault()} onClick={() => onClose(notice.key)}>
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

export function Notices({ notices, onClose, ref }: { notices: Notice[]; onClose: (key: string) => void; ref?: Ref<HTMLDivElement> }) {
  return (
    <div className="notices" aria-live="polite" ref={ref}>
      {notices.map((n) => (
        <NoticeView key={`${n.key}:${n.id}`} notice={n} onClose={onClose} />
      ))}
    </div>
  );
}
