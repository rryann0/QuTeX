// Git sync in the Document panel (v0.5 step 6): where a document on this Mac
// starts to sync (Put on GitHub…, Sync with a Git address…), and, once it
// does, where it syncs with, when it last did, Sync now and the project's
// page. The status bar's Sync button shows only for a document that syncs.

import { ExternalLink, LogIn, RefreshCw } from 'lucide-react';
import { agoLine } from '../git/status.ts';
import type { SyncState } from '../git/status.ts';
import { GitCard } from './GitCard.tsx';
import type { CardView } from './GitCard.tsx';

export function SyncSection({ status, now, github, card }: { status: SyncState; now: number; github: string | null; card: CardView | null }) {
  if (status.state === 'off')
    return (
      <div className="field dp-field dp-sync">
        <span>Sync</span>
        <p className="dp-sync-line">Not synced. QuTeX can send this document to GitHub, Overleaf or another Git server, and bring in your co-authors’ changes.</p>
        <div className="insp-actions dp-sync-acts">
          <button type="button" tabIndex={0} className="text-btn bordered">
            {github ? null : <LogIn size={14} aria-hidden />} Put on GitHub…
          </button>
          <button type="button" tabIndex={0} className="text-btn bordered">
            Sync with a Git address…
          </button>
        </div>
        {card && <GitCard card={card} className="dp-card" />}
      </div>
    );
  const r = status.remote;
  const when = status.state === 'idle' && status.synced !== null ? `Last synced ${agoLine(status.synced, now)}.` : status.state === 'syncing' ? 'Syncing now.' : '';
  return (
    <div className="field dp-field dp-sync">
      <span>Sync</span>
      <p className="dp-sync-line">
        With {r.label}, branch main. {when} QuTeX looks for changes there when the document opens and every 5 minutes.
      </p>
      <p className="dp-sync-where" title={r.url}>
        {(r.web ?? r.url).replace(/^https:\/\//, '')}
      </p>
      <div className="insp-actions dp-sync-acts">
        <button type="button" tabIndex={0} className="text-btn bordered" disabled={status.state === 'syncing'}>
          <RefreshCw size={14} aria-hidden /> Sync now
        </button>
        {r.web && (
          <button type="button" tabIndex={0} className="text-btn bordered">
            <ExternalLink size={14} aria-hidden /> Open on {r.label}
          </button>
        )}
      </div>
    </div>
  );
}
