// Git sync in the status bar (v0.5 step 6): a Sync button and what the sync
// is doing, beside whether the document is saved. Shown only for a document
// that syncs. Sync is also in the Document panel (SyncSection.tsx) and the
// File menu.

import { RefreshCw } from 'lucide-react';
import { syncLine } from '../git/status.ts';
import type { SyncState } from '../git/status.ts';

export function SyncStatus({ status, now, onSync }: { status: SyncState; now: number; onSync: () => void }) {
  const line = syncLine(status, now);
  if (!line) return null;
  const busy = status.state === 'syncing';
  return (
    <span className="sb-sync">
      <button
        type="button"
        tabIndex={0}
        className={`sb-btn${line.tone === 'news' ? ' news' : ''}`}
        disabled={busy || status.state === 'clash'}
        onClick={onSync}
        title={status.state === 'clash' ? 'Pick a version for each block first' : `Send your saved changes to ${status.state === 'off' ? '' : status.remote.label} and bring in theirs`}
      >
        <RefreshCw size={12} className={busy ? 'spin' : undefined} aria-hidden />
        Sync
      </button>
      <span role="status" className={`sb-sync-line ${line.tone}`} title={line.short ? line.text : undefined}>
        {line.short ?? line.text}
      </span>
    </span>
  );
}
