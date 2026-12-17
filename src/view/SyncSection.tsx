// Git sync in the Document panel (v0.5 step 6): where a document on this Mac
// starts to sync (Put on GitHub…, part c, signing in first if need be; Sync
// with a Git address…), and, once it does, where it syncs with, when it
// last did, Sync now and the project's page. A login asked for during a
// sync shows here too. The status bar's Sync button shows only for a
// document that syncs. A merge waiting for picks (part b) lists each pick
// here: those in the preamble and in other files with both versions and
// their buttons, those on the page with Show on the page as well.

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { ExternalLink, LogIn, RefreshCw } from 'lucide-react';
import { agoLine } from '../git/status.ts';
import type { SyncState } from '../git/status.ts';
import { CodeCard, GitCard, ConnectCard, HasFilesCard, LoginCard, OVERLEAF_SETTINGS, PutCard, repoNameFor } from './GitCard.tsx';
import { useGithubSignIn } from './useGithubSignIn.ts';
import type { CardView } from './GitCard.tsx';
import type { DocSync } from '../git/docSync.ts';
import { remoteOf } from '../git/docSync.ts';
import { git } from '../git/api.ts';
import { useNow } from './SyncStatus.tsx';
import type { Pick, Picking } from '../git/docSync.ts';
import { CHOICES } from '../git/merge.ts';
import type { Choice, PartKind } from '../git/merge.ts';
import { choiceLabel } from '../editor/gitMarks.ts';
import { same, sameWords, wordsOf } from '../git/words.ts';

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
  // GitHub: whether this copy can sign in and who is (asked when the panel
  // opens), the sign-in's card, and Put on GitHub…'s name and choice.
  const [gh, setGh] = useState<{ ready: boolean; login: string | null } | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [repoName, setRepoName] = useState(() => repoNameFor(name));
  const [isPrivate, setPrivate] = useState(true);
  useEffect(() => {
    let live = true;
    void git.settings().then(
      (v) => live && setGh({ ready: v.githubReady, login: v.github?.login ?? null }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  const signIn = useGithubSignIn((u) => {
    setGh({ ready: true, login: u.login });
    setSigningIn(false);
    sync.openPut();
  });
  const put = () => {
    if (gh?.login) return sync.openPut();
    sync.closeConnect();
    setSigningIn(true);
    void signIn.start();
  };
  const closeSignIn = () => {
    if (signIn.problem) signIn.clear();
    else signIn.cancel();
    setSigningIn(false);
  };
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
          {gh?.ready && (
            <button type="button" tabIndex={0} className="text-btn bordered" aria-expanded={signingIn || c?.step === 'put' || c?.step === 'putting'} onClick={put} disabled={c?.step === 'putting'}>
              {gh.login ? null : <LogIn size={14} aria-hidden />} Put on GitHub…
            </button>
          )}
          <button
            type="button"
            tabIndex={0}
            className="text-btn bordered"
            aria-expanded={!!c && c.step !== 'put' && c.step !== 'putting'}
            disabled={c?.step === 'putting'}
            onClick={() => {
              if (signingIn) closeSignIn();
              if (c && c.step !== 'put') sync.closeConnect();
              else sync.openConnect();
            }}
          >
            Sync with a Git address…
          </button>
        </div>
        {login}
        {!login && signingIn && (
          <CodeCard
            code={signIn.code?.code ?? null}
            problem={signIn.problem}
            onCopy={() => signIn.code && void git.copy(signIn.code.code)}
            onOpenPage={() => signIn.code && git.openPage(signIn.code.page)}
            onCancel={closeSignIn}
            className="dp-card"
          />
        )}
        {!login && gh?.login && (c?.step === 'put' || c?.step === 'putting') && (
          <PutCard
            owner={gh.login}
            name={repoName}
            onName={setRepoName}
            isPrivate={isPrivate}
            onPrivate={setPrivate}
            sends={sync.sends()}
            busy={c.step === 'putting'}
            problem={c.step === 'put' ? c.problem : null}
            onCancel={() => sync.closeConnect()}
            onPut={() => void sync.putOnGithub(repoName.trim(), isPrivate)}
            className="dp-card"
          />
        )}
        {!login && c?.step === 'has-files' && (
          <HasFilesCard label={remoteOf(c.url).label} files={c.files} name={name} busy={s.syncing} onCancel={() => sync.closeConnect()} onBeside={() => void sync.connectTo(c.url, true)} className="dp-card" />
        )}
        {!login && c && (c.step === 'address' || c.step === 'connecting') && (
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
  const left = s.picking?.items.filter((p) => !p.picked).length ?? 0;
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
        <button
          type="button"
          tabIndex={0}
          className="text-btn bordered"
          disabled={s.syncing || left > 0}
          title={left > 0 ? 'Pick a version for each change first' : undefined}
          onClick={() => void sync.sync()}
        >
          <RefreshCw size={14} className={s.syncing ? 'spin' : undefined} aria-hidden /> Sync now
        </button>
        {r.web && (
          <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => git.openPage(r.web!)}>
            <ExternalLink size={14} aria-hidden /> Open on {r.label}
          </button>
        )}
      </div>
      {login}
      {s.picking && <PickList picking={s.picking} now={now} busy={s.syncing} onPick={(id, c) => void sync.pick(id, c)} onShow={(id) => sync.showFirst(id)} />}
    </div>
  );
}

// ---- Picks (part b) ------------------------------------------------------------

const HEADS: Record<PartKind, (where: string) => string> = {
  changed: (w) => `Changed here and on ${w}`,
  added: (w) => `Added here and on ${w} at the same spot`,
  'deleted-there': (w) => `Changed here, deleted on ${w}`,
  'deleted-here': (w) => `Deleted here, changed on ${w}`,
};

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

// What a pick is: "A paragraph in “One iteration”", "The reference
// grover1996 in refs.bib", "figures/oracle.pdf".
function pickName(p: Pick): string {
  if (p.part.region === 'whole') return p.file;
  if (p.place === 'page' || p.place === 'preamble' || p.part.region === 'tail') return capital(p.part.what);
  return `${capital(p.part.what)} in ${p.file}`;
}

function pickedLine(c: Choice, where: string): string {
  return { yours: 'Kept yours.', theirs: `Kept ${where}’s.`, both: 'Kept both.', keep: 'Kept it.', delete: 'Deleted it.' }[c];
}

// `text` with the words that aren't in `other` marked, its spacing kept.
function marked(text: string, other: string): ReactNode[] {
  const words = wordsOf(text);
  const kept = sameWords(
    words.map((w) => same(w.text)),
    wordsOf(other).map((w) => same(w.text)),
  ).a;
  const out: ReactNode[] = [];
  let at = 0;
  for (let i = 0; i < words.length; i++) {
    if (kept[i]) continue;
    let j = i;
    while (j + 1 < words.length && !kept[j + 1]) j++;
    out.push(text.slice(at, words[i].from));
    out.push(
      <mark key={i} className="clash-word">
        {text.slice(words[i].from, words[j].to)}
      </mark>,
    );
    at = words[j].to;
    i = j;
  }
  out.push(text.slice(at));
  return out;
}

const shown = (t: string) => t.replace(/^\s*\n/, '').trimEnd();

function size(bytes: number | null): string {
  if (bytes === null) return 'none';
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function Versions({ p, where }: { p: Pick; where: string }) {
  const k = p.part.kind;
  if (p.picture) {
    const s = p.picture;
    return (
      <p className="dp-pick-line">
        {k === 'deleted-there' ? `Yours: ${size(s.oursSize)}. Deleted on ${where}.` : k === 'deleted-here' ? `${where}’s: ${size(s.theirsSize)}, in place. Deleted here.` : `Yours: ${size(s.oursSize)}. ${where}’s: ${size(s.theirsSize)}.`}
      </p>
    );
  }
  const yours = shown(p.part.yours);
  const theirs = shown(p.part.theirs);
  return (
    <>
      {k !== 'deleted-here' && (
        <div className="dp-pick-side">
          <span>Yours</span>
          <pre className="clash-latex">{k === 'deleted-there' ? yours : marked(yours, theirs)}</pre>
        </div>
      )}
      {k !== 'deleted-there' && (
        <div className="dp-pick-side">
          <span>{k === 'deleted-here' ? `${where}’s, in place` : `${where}’s`}</span>
          <pre className="clash-latex">{k === 'deleted-here' ? theirs : marked(theirs, yours)}</pre>
        </div>
      )}
    </>
  );
}

function PickList({ picking, now, busy, onPick, onShow }: { picking: Picking; now: number; busy: boolean; onPick: (id: string, c: Choice) => void; onShow: (id: string) => void }) {
  const where = picking.label;
  const left = picking.items.filter((p) => !p.picked).length;
  return (
    <div className="dp-picks" role="group" aria-label="Versions to pick">
      <p className="dp-sync-line">
        {left
          ? `Changed both here and on ${where}: ${left} of ${picking.items.length} left to pick. Sync sends the result once each is picked.`
          : `Every version is picked. Sync now sends the result to ${where}.`}
      </p>
      {picking.items.map((p) => (
        <div key={p.id} className={`dp-pick${p.picked ? ' done' : ''}`} data-kind={p.part.kind} data-pick={p.id}>
          <span className="dp-pick-head">{HEADS[p.part.kind](where)}</span>
          <span className="dp-pick-name">{pickName(p)}</span>
          {p.by && (
            <span className="dp-pick-by">
              By {p.by.who} there, {agoLine(p.by.when, now)}.
            </span>
          )}
          {p.picked ? (
            <p className="dp-pick-line">{pickedLine(p.picked, where)}</p>
          ) : (
            <>
              {(p.place === 'preamble' || p.place === 'card') && <Versions p={p} where={where} />}
              {p.place === 'figure' && <p className="dp-pick-line">Their picture is under the figure.</p>}
              <div className="insp-actions dp-sync-acts">
                {(p.place === 'page' || p.place === 'figure') && (
                  <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => onShow(p.id)}>
                    Show on the page
                  </button>
                )}
                {CHOICES[p.part.kind].map((c) => (
                  <button key={c} type="button" tabIndex={0} className="text-btn bordered" disabled={busy} onClick={() => onPick(p.id, c)}>
                    {choiceLabel(c, where)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
