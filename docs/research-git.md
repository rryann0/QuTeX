# Git sync: what it can sync with, and what it costs

Research for v0.5 step 6 (2026-12-15). His picks of that day are in `docs/DECISIONS.md`: any Git address, a Sign in with GitHub button, a Sync button plus a look for others' changes, and Git inside QuTeX.

## Overleaf

Overleaf's Git is the way a QuTeX document syncs with co-authors who write on Overleaf.

- It is a paid feature, and the plan that counts is the project owner's: "For Overleaf Cloud, Git integration is a premium feature, so it will only be available if the project owner has a paid subscription" ([Overleaf, Git integration](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration)). The free plan doesn't include it. As read on 2026-12-15, Student is $98 a year or $13 a month, Standard $199 a year or $25 a month, Pro $399 a year or $45 a month ([Overleaf plans](https://www.overleaf.com/user/subscription/plans)).
- A project at `https://www.overleaf.com/project/<id>` clones from `https://git.overleaf.com/<id>` (same page).
- The login is the user name `git` and a token made in Overleaf's Account settings; a token lasts a year, works for all the person's projects, and a person can have 10 ([Overleaf, Git integration authentication tokens](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration/git-integration-authentication-tokens)).
- One branch, hard-coded as `main` (older clones have `master`); no tags; a symlink pushed becomes a plain file; no submodules or Git LFS ([Git integration](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration); [Advanced Git operations](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration/advanced-git-operations)).
- Overleaf's own GitHub synchronization is also paid, runs only when its button is pressed, and can't link an existing project to an existing repository ([Overleaf, GitHub synchronization](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/github-synchronization)). QuTeX doesn't need it: it talks to Overleaf's Git directly.

Not tried: QuTeX's Git against Overleaf's server. That needs an Overleaf project whose owner pays.

## GitHub's sign-in

- GitHub's device flow needs no client secret, must be turned on in the app's settings, and has the person type a code at `https://github.com/login/device` ([GitHub, Authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)). So QuTeX ships only the app's client ID.
- An OAuth app is registered "under your personal account or under any organization you have administrative access to"; the form asks for a name, a homepage URL, a callback URL and has an Enable Device Flow box ([GitHub, Creating an OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)).
- To push to private repositories it needs the `repo` scope, which "grants full access to public and private repositories"; `public_repo` covers public ones only ([GitHub, Scopes for OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)). GitHub's other kind of app, a GitHub App, has finer permissions instead of scopes (same page).

Without the sign-in, a GitHub repository syncs like any Git address: with the Mac's own Git login if it has one, or a token the person makes on github.com and pastes once.

## Which Git

Measured on this Mac (M4, Rust 1.100) with a small program that fetches and merges through the `git2` crate 0.20.4 (libgit2 1.9.7, with HTTPS and SSH, OpenSSL 3.6.3 and libssh2 built in), against the same program without it:

| | Program | Compressed (gzip -9) |
|---|---|---|
| Without Git | 0.34 MB | 0.15 MB |
| With `git2` | 5.00 MB | 2.51 MB |
| Added | 4.66 MB | 2.35 MB |

The Mac's own `/usr/bin/git` comes with Apple's Command Line Tools: 1.3 GB in `/Library/Developer/CommandLineTools` on this Mac. A Mac without them shows Apple's offer to install them the first time `git` runs.

Licenses: `git2`, `libgit2-sys`, `libssh2-sys` and `libz-sys` are MIT or Apache-2.0; `openssl-src` MIT or Apache-2.0 around OpenSSL 3 (Apache-2.0); libgit2 itself is GPL 2 with a linking exception, which allows it inside a program under another license (its `COPYING`).

## Round 1's pictures

`screens/v0.5-step-6-round-1/index.html` (22, `node scripts/shoot.ts v0.5-step-6-round-1 git`): the screens in sample states, set by a development look (`?git=<scene>`, `src/looks/git.ts`). Nothing in round 1 goes online or runs Git.
