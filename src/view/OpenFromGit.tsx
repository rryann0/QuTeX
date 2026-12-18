// Open from Git… on the home screen (v0.5 step 6, his pick of 2026-12-15:
// a project is got only from here). The card takes a link (an Overleaf
// project's page, a GitHub or GitLab repository, any Git address) and a
// folder, in Documents unless another is chosen; Open gets the project,
// with how much has come and Stop, and opens its document (main.tex first,
// git.rs `documents`). A server asking who it is gets the login card, and
// the project is asked for again with the login typed there. File > Open
// from Git… opens the card too (`asked`, counted up each time). Signed in
// with GitHub (part c), the card lists the person's repositories to pick
// from; where this copy can sign in, it offers Sign in with GitHub… there.

import { useEffect, useRef, useState } from 'react';
import { FolderGit2 } from 'lucide-react';
import { asProblem, git } from '../git/api.ts';
import type { GithubRepo, Got, Login } from '../git/api.ts';
import { readLink } from '../git/remote.ts';
import { remoteOf } from '../git/docSync.ts';
import type { LoginAsk } from '../git/docSync.ts';
import { problemText } from '../git/problems.ts';
import { CodeCard, GettingCard, LoginCard, OpenCard, OVERLEAF_SETTINGS, updatedLine } from './GitCard.tsx';
import { useGithubSignIn } from './useGithubSignIn.ts';
import { useNow } from './SyncStatus.tsx';

type View = 'open' | 'getting' | 'login' | 'code';

export function OpenFromGit({ onOpenPath, asked = 0 }: { onOpenPath: (path: string) => void; asked?: number }) {
  const [view, setView] = useState<View | null>(null);
  const [link, setLink] = useState('');
  const [name, setName] = useState('');
  const [named, setNamed] = useState(false); // the folder's name typed by hand
  const [documents, setDocuments] = useState<string | null>(null); // ~/Documents, in full
  const [folder, setFolder] = useState<string | null>(null); // another, chosen
  const [problem, setProblem] = useState<string | null>(null);
  const [got, setGot] = useState<Got | null>(null);
  const [ask, setAsk] = useState<LoginAsk | null>(null);
  // GitHub: whether this copy can sign in and who is (null until asked),
  // the repositories (null while they come) and the one picked.
  const [gh, setGh] = useState<{ ready: boolean; login: string | null } | null>(null);
  const [repos, setRepos] = useState<GithubRepo[] | null>(null);
  const [reposProblem, setReposProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const now = useNow();
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const where = folder ?? documents ?? '';
  const home = documents?.replace(/\/Documents$/, '') ?? null;
  const shown = home && where.startsWith(home + '/') ? `~${where.slice(home.length)}` : where;
  const url = (() => {
    const repo = picked && repos?.find((r) => r.name === picked);
    if (repo) return repo.url;
    const read = readLink(link);
    return read && !('problem' in read) ? read.url : '';
  })();
  const loadRepos = () => {
    setRepos(null);
    setReposProblem(null);
    git.repos().then(
      (r) => live.current && setRepos(r),
      (e) => live.current && setReposProblem(problemText(asProblem(e), 'GitHub')),
    );
  };
  const signIn = useGithubSignIn((u) => {
    setGh({ ready: true, login: u.login });
    setView('open');
    loadRepos();
  });
  const startSignIn = () => {
    setView('code');
    void signIn.start();
  };

  // Counted up each time the card opens: GitHub's state is asked afresh
  // (Settings may have signed in or out), and an answer for an earlier
  // opening is dropped.
  const [opened, setOpened] = useState(0);
  const open = () => {
    setView('open');
    setProblem(null);
    setOpened((n) => n + 1);
    setGh(null);
    setDocuments(null);
  };
  // File > Open from Git…: the card, unless it is already up. An ask made
  // before this home screen showed (`asked` as it mounts) doesn't open it.
  const [seenAsk, setSeenAsk] = useState(asked);
  if (asked !== seenAsk) {
    setSeenAsk(asked);
    if (view === null) open();
  }
  // Each time it opens: where projects go unless another folder is chosen,
  // and whether GitHub is signed in, then the repositories.
  useEffect(() => {
    if (!opened) return;
    let current = true;
    void git.documentsFolder().then((d) => current && live.current && setDocuments(d));
    void git.settings().then((s) => {
      if (!current || !live.current) return;
      setGh({ ready: s.githubReady, login: s.github?.login ?? null });
      if (s.github) loadRepos();
    });
    return () => {
      current = false;
    };
  }, [opened]);
  const close = () => {
    if (view === 'code') signIn.cancel();
    setView(null);
    setAsk(null);
    button.current?.focus();
  };
  const onLink = (l: string) => {
    setLink(l);
    setPicked(null);
    setProblem(null);
    const read = readLink(l);
    if (!named) setName(read && !('problem' in read) ? read.folder : '');
  };
  const onPick = (repo: string) => {
    setPicked(repo);
    setLink('');
    setProblem(null);
    if (!named) setName(repo.split('/')[1] ?? '');
  };
  const choose = async () => {
    const picked = await git.pickFolder(where);
    if (picked && live.current) setFolder(picked);
  };

  const get = async (login: Login | null) => {
    const into = `${where.replace(/\/$/, '')}/${name.trim()}`;
    const label = remoteOf(url).label;
    setView('getting');
    setGot(null);
    setProblem(null);
    try {
      const docs = await git.clone(url, into, login, (g) => live.current && setGot(g));
      if (!live.current) return;
      if (docs.length) return onOpenPath(docs[0]);
      setProblem(`The project is in ${shown}/${name.trim()}, but it has no LaTeX document: no .tex file there starts one with \\documentclass.`);
      setView('open');
    } catch (e) {
      if (!live.current) return;
      const p = asProblem(e);
      if (p.kind === 'login-needed' || p.kind === 'login-refused') {
        const overleaf = p.host === 'git.overleaf.com';
        setAsk({
          host: p.host,
          label,
          overleaf,
          refused: p.kind === 'login-refused' ? (overleaf ? 'Overleaf refused that token. Tokens last a year: an older one may have run out, or been deleted in Overleaf.' : `${p.host} refused that login.`) : null,
          user: login && !overleaf ? login.user : undefined,
        });
        setView('login');
        return;
      }
      // The folder as the card shows it (~/Documents/…), not its full path.
      setProblem(p.kind === 'stopped' ? null : problemText(p, label).split(into).join(`${shown}/${name.trim()}`));
      setView('open');
    }
  };

  return (
    <span className="home-git" onBlur={(e) => view === 'open' && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setView(null)} onKeyDown={(e) => e.key === 'Escape' && view !== 'getting' && (e.preventDefault(), view === 'code' ? (signIn.cancel(), signIn.clear(), setView('open')) : close())}>
      <button ref={button} type="button" tabIndex={0} className="text-btn bordered" aria-expanded={view !== null} onClick={() => (view ? close() : open())}>
        <FolderGit2 size={15} aria-hidden /> Open from Git…
      </button>
      {view === 'open' && (
        <OpenCard
          link={link}
          onLink={onLink}
          folder={shown}
          name={name}
          onName={(n) => {
            setName(n);
            setNamed(true);
          }}
          onChoose={() => void choose()}
          problem={problem}
          github={gh?.login ? { login: gh.login, repos: repos?.map((r) => ({ name: r.name, private: r.private, updated: updatedLine(r.updated, now) })) ?? null, picked, problem: reposProblem } : null}
          onPick={onPick}
          signIn={!!gh?.ready}
          onSignIn={startSignIn}
          onCancel={close}
          onOpen={() => void get(null)}
          className="home-git-card"
        />
      )}
      {view === 'code' && (
        <CodeCard
          code={signIn.code?.code ?? null}
          problem={signIn.problem}
          onCopy={() => signIn.code && void git.copy(signIn.code.code)}
          onOpenPage={() => signIn.code && git.openPage(signIn.code.page)}
          onCancel={() => {
            if (signIn.problem) signIn.clear();
            else signIn.cancel();
            setView('open');
          }}
          className="home-git-card"
        />
      )}
      {view === 'getting' && <GettingCard what="the project" from={remoteOf(url).label} got={got} onStop={() => void git.stop()} className="home-git-card" />}
      {view === 'login' && ask && (
        <LoginCard
          key={`${ask.host}-${ask.refused ?? ''}`}
          label={ask.label}
          host={ask.host}
          overleaf={ask.overleaf}
          refused={ask.refused}
          user={ask.user}
          onOpenOverleaf={() => git.openPage(OVERLEAF_SETTINGS)}
          onCancel={() => setView('open')}
          onContinue={(l) => void get(l)}
          className="home-git-card"
        />
      )}
    </span>
  );
}
