// Git sync in the status bar (v0.5 step 6): a Sync button and what the sync
// is doing, beside whether the document is saved. Shown only for a document
// that syncs. Sync is also in the Document panel (SyncSection.tsx) and the
// File menu.

import { useEffect, useState, useSyncExternalStore } from 'react';
import { RefreshCw } from 'lucide-react';
import { syncLine } from '../git/status.ts';
import type { SyncState } from '../git/status.ts';
import type { DocSync } from '../git/docSync.ts';

// The time now, again every 30 seconds, for "Synced 2 min ago".
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function SyncStatus({ status, now, onSync, onShow }: { status: SyncState; now: number; onSync: () => void; onShow?: () => void }) {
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
        title={
          status.state === 'clash'
            ? 'Pick a version for each change first'
            : status.state === 'picked'
              ? `Send the versions you picked to ${status.remote.label}`
              : `Send your saved changes to ${status.state === 'off' ? '' : status.remote.label} and bring in theirs`
        }
      >
        <RefreshCw size={12} className={busy ? 'spin' : undefined} aria-hidden />
        Sync
      </button>
      <span role="status" className={`sb-sync-line ${line.tone}`} title={line.short ? line.text : undefined}>
        {/* Versions to pick: the line brings the next one into view. */}
        {status.state === 'clash' && onShow ? (
          <button type="button" tabIndex={0} className="sb-line-btn" title="Show the next change to pick" onClick={onShow}>
            {line.short ?? line.text}
          </button>
        ) : (
          (line.short ?? line.text)
        )}
      </span>
    </span>
  );
}

// The document's own.
export function DocSyncStatus({ sync }: { sync: DocSync }) {
  useSyncExternalStore(sync.subscribe, sync.getStatus);
  const now = useNow();
  return <SyncStatus status={sync.syncState()} now={now} onSync={() => void sync.sync()} onShow={() => sync.showNextOne()} />;
}
