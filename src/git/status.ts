// Git sync (v0.5 step 6): a document's sync as the window shows it, and the
// status bar's words for it. Sync sends the saved changes and brings in
// others' in one go; when the document opens, and every few minutes while it
// is open, QuTeX looks for others' changes and says so without merging them
// (his pick of 2026-12-15).

import type { Remote } from './remote.ts';

export type SyncState =
  | { state: 'off' } // not synced: the status bar says nothing
  | {
      state: 'idle';
      remote: Remote;
      synced: number | null; // when the last sync ended, or null if never from here
      changed: boolean; // saved changes here that the remote hasn't
      incoming: boolean; // the last look found changes there
    }
  | { state: 'syncing'; remote: Remote }
  // Blocks changed both here and there: the sync waits until each has a
  // version picked. `kinds` names each such block ("paragraph").
  | { state: 'clash'; remote: Remote; kinds: string[] }
  // Every version picked (part b): Sync sends the result.
  | { state: 'picked'; remote: Remote }
  | { state: 'failed'; remote: Remote; problem: string };

export type Tone = 'plain' | 'news' | 'ask' | 'warn';

// "2 min ago", "just now", "3 h ago", or the day.
export function agoLine(ms: number, now: number): string {
  const min = Math.floor((now - ms) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `on ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const ONE: Record<string, string> = { LaTeX: 'piece of LaTeX' };
const MANY: Record<string, string> = { LaTeX: 'pieces of LaTeX', 'title block': 'title blocks', abstract: 'abstracts', references: 'references' };
export const counted = (kinds: string[]): string => {
  const by = new Map<string, number>();
  for (const k of kinds) by.set(k, (by.get(k) ?? 0) + 1);
  const said = [...by].map(([k, n]) => (k === 'preamble' ? 'the preamble' : n === 1 ? `1 ${ONE[k] ?? k}` : `${n} ${MANY[k] ?? `${k}s`}`));
  return said.length < 2 ? (said[0] ?? '') : `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`;
};

// What the status bar says beside Sync: `text` in full (its tooltip), and
// `short` when the bar shows fewer words.
export function syncLine(s: SyncState, now: number): { text: string; short?: string; tone: Tone } | null {
  switch (s.state) {
    case 'off':
      return null;
    case 'syncing':
      return { text: `Syncing with ${s.remote.label}…`, tone: 'plain' };
    case 'clash':
      return { text: `Changed here and on ${s.remote.label}: ${counted(s.kinds)}. Pick the version to keep.`, short: `Pick a version: ${counted(s.kinds)}`, tone: 'ask' };
    case 'picked':
      return { text: `Every version is picked. Sync sends the result to ${s.remote.label}.`, short: 'Picked: Sync sends the result', tone: 'news' };
    case 'failed':
      return { text: `Couldn’t sync with ${s.remote.label}: ${s.problem}`, short: 'Couldn’t sync', tone: 'warn' };
    case 'idle': {
      const when = s.synced === null ? null : agoLine(s.synced, now);
      if (s.incoming) return { text: `${s.remote.label} has new changes. Sync brings them in.`, short: `${s.remote.label} has new changes`, tone: 'news' };
      if (s.changed) return { text: `Your saved changes aren’t on ${s.remote.label} yet${when ? `. Last synced ${when}` : ''}.`, short: `Your changes aren’t on ${s.remote.label} yet`, tone: 'plain' };
      return { text: when ? `Synced with ${s.remote.label} ${when}` : `Synced with ${s.remote.label}`, tone: 'plain' };
    }
  }
}
