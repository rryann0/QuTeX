// What the status bar says about saving (docs/SPEC.md, "What both share":
// "saved or not"). `warn` shows it in red. A problem also pops up as a notice
// with the whole `text`, so the status bar shows `short` and the whole text
// when the pointer rests on it (his pick, 2026-12-05); `detail` is the
// system's own message, shown when the pointer rests on the notice.

import type { Status } from './session.ts';

export interface SaveLine {
  text: string;
  warn: boolean;
  short?: string;
  detail?: string;
}

// "Couldn't save paper.tex: Permission denied (os error 13)." → "permission denied"
function reason(message: string): string {
  const after = message.includes(': ') ? message.slice(message.indexOf(': ') + 2) : message;
  const short = after.replace(/\s*\(os error \d+\)/, '').replace(/\.$/, '');
  return short.charAt(0).toLowerCase() + short.slice(1);
}

export function saveLine(s: Status): SaveLine {
  const p = s.problem;
  if (p?.kind === 'save-failed')
    return {
      text: `Couldn’t save ${s.name}: ${reason(p.message)}. Your changes are still here; ⌘S tries again.`,
      warn: true,
      short: 'Couldn’t save',
      detail: p.message,
    };
  if (p?.kind === 'missing') return { text: `${s.name} was moved or deleted. ⌘S saves it again where it was.`, warn: true, short: 'File moved or deleted' };
  if (p?.kind === 'unreadable')
    return {
      text: `${s.name} was changed in another app, and QuTeX can’t read it now. ⌘S saves this version over it.`,
      warn: true,
      short: 'Can’t read the file',
      detail: p.message,
    };
  if (s.path === null) return { text: 'Sample, not saved: ⌘S saves a copy', warn: false };
  if (s.reloaded && !s.dirty) return { text: `Reloaded: ${s.reloaded} was changed in another app`, warn: false };
  if (s.autosave) return { text: 'Saved automatically', warn: false };
  return { text: s.dirty ? 'Not saved: ⌘S saves' : 'Saved', warn: false };
}

// When a document in Recent was last changed: "Edited today", "Edited
// yesterday" or "Edited 2026-12-01".
export function editedLine(ms: number | null, now = new Date()): string {
  if (ms === null) return '';
  const d = new Date(ms);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days === 0) return 'Edited today';
  if (days === 1) return 'Edited yesterday';
  const two = (n: number) => String(n).padStart(2, '0');
  return `Edited ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
