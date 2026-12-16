// Git sync in the Document panel (v0.5 step 6): where a document on this Mac
// starts to sync (Sync with a Git address…; Put on GitHub… comes with the
// GitHub sign-in, part c), and, once it does, where it syncs with, when it
// last did, Sync now and the project's page. A login asked for during a
// sync shows here too. The status bar's Sync button shows only for a
// document that syncs.

import { useState, useSyncExternalStore } from 'react';
import { ExternalLink, LogIn, RefreshCw } from 'lucide-react';
import { agoLine } from '../git/status.ts';
import type { SyncState } from '../git/status.ts';
import { GitCard, ConnectCard, HasFilesCard, LoginCard, OVERLEAF_SETTINGS } from './GitCard.tsx';
import type { CardView } from './GitCard.tsx';
import type { DocSync } from '../git/docSync.ts';
import { remoteOf } from '../git/docSync.ts';
import { git } from '../git/api.ts';
import { useNow } from './SyncStatus.tsx';

// Round 1's sample states (src/looks/git.ts).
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

// The document's own sync.
export function DocSyncSection({ sync, name, saved }: { sync: DocSync; name: string; saved: boolean }) {
  const s = useSyncExternalStore(sync.subscribe, sync.getStatus);
  const now = useNow();
  const [link, setLink] = useState('');
  const g = s.git;
  const login = s.ask && (
    <LoginCard
      key={`${s.ask.host}-${s.ask.refused ?? ''}`}
      label={s.ask.label}
      host={s.ask.host}
      overleaf={s.ask.overleaf}
      refused={s.ask.refused}
      user={s.ask.user}
      onOpenOverleaf={() => git.openPage(OVERLEAF_SETTINGS)}
      onCancel={() => sync.cancelLogin()}
      onContinue={(l) => sync.answerLogin(l)}
      className="dp-card"
    />
  );
  if (!g?.url) {
    const c = s.connect;
    return (
      <div className="field dp-field dp-sync">
        <span>Sync</span>
        <p className="dp-sync-line">
          {saved
            ? 'Not synced. QuTeX can send this document to Overleaf, GitHub or another Git server, and bring in your co-authors’ changes.'
            : 'Not synced. Once the document is saved, QuTeX can send it to Overleaf, GitHub or another Git server, and bring in your co-authors’ changes.'}
        </p>
        <div className="insp-actions dp-sync-acts">
          <button type="button" tabIndex={0} className="text-btn bordered" aria-expanded={!!c} onClick={() => (c ? sync.closeConnect() : sync.openConnect())}>
            Sync with a Git address…
          </button>
        </div>
        {login}
        {!login && c?.step === 'has-files' && (
          <HasFilesCard label={remoteOf(c.url).label} files={c.files} name={name} busy={s.syncing} onCancel={() => sync.closeConnect()} onBeside={() => void sync.connectTo(c.url, true)} className="dp-card" />
        )}
        {!login && c && c.step !== 'has-files' && (
          <ConnectCard
            link={link}
            onLink={setLink}
            name={name}
            problem={c.step === 'address' ? c.problem : null}
            busy={c.step === 'connecting'}
            onCancel={() => sync.closeConnect()}
            onConnect={() => void sync.connectTo(link.trim(), false)}
            className="dp-card"
          />
        )}
      </div>
    );
  }
  const r = remoteOf(g.url);
  const when = s.syncing ? 'Syncing now.' : g.synced !== null ? `Last synced ${agoLine(g.synced, now)}.` : '';
  const looks = g.synced !== null ? 'QuTeX looks for changes there when the document opens and every 5 minutes.' : 'Sync now sends your saved changes and brings in theirs; after that, QuTeX also looks for changes there every 5 minutes.';
  return (
    <div className="field dp-field dp-sync">
      <span>Sync</span>
      <p className="dp-sync-line">
        With {r.label}
        {g.branch ? `, branch ${g.branch}` : ''}. {when} {looks}
      </p>
      <p className="dp-sync-where" title={r.url}>
        {(r.web ?? r.url).replace(/^https:\/\//, '')}
      </p>
      {s.failed && <p className="git-note warn">Couldn’t sync: {s.failed}</p>}
      <div className="insp-actions dp-sync-acts">
        <button type="button" tabIndex={0} className="text-btn bordered" disabled={s.syncing} onClick={() => void sync.sync()}>
          <RefreshCw size={14} className={s.syncing ? 'spin' : undefined} aria-hidden /> Sync now
        </button>
        {r.web && (
          <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => git.openPage(r.web!)}>
            <ExternalLink size={14} aria-hidden /> Open on {r.label}
          </button>
        )}
      </div>
      {login}
    </div>
  );
}
