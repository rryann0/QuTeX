//! Git sync (v0.5 step 6, part a): Git inside QuTeX through libgit2 (his
//! pick of 2026-12-15), for any Git address. What the window asks of it:
//!
//! - `clone`: Open from Git… gets a project into a new folder.
//! - `state`: whether a document is in a Git folder, the address it syncs
//!   with, and whether there are changes here or there (as last fetched).
//! - `look`: fetches without merging, to say whether there are changes there.
//! - `sync`: commits the document's files (the `.tex`, its `.bib` files and
//!   figures) and the changes to files Git already tracks, never the PDF
//!   beside the document; fetches; merges; pushes.
//! - A merge whose changes clash (part b) is left in Git's own merge state
//!   (MERGE_HEAD), as `git merge` leaves it: the changes there that don't
//!   clash are put in the folder, and each clashing file stays as it is
//!   here. `clash` gives the window every version of those files, the
//!   window settles them (block by block for a `.tex`) and writes the
//!   result with `write_file` or `take`, and a sync with `resolved` makes
//!   the merge commit and sends it. Until then a sync refuses as `Clash`.
//! - `connect`: Sync with a Git address… for a document on this Mac.
//!
//! Logins: a server that asks who it is gets the login typed in the card
//! just now, else the one kept for its host (keychain.rs); with neither, the
//! call fails as `LoginNeeded` and the window asks. SSH addresses use
//! ssh-agent's keys, then the keys in ~/.ssh with no passphrase.

use crate::keychain::Login;
use git2::build::{CheckoutBuilder, RepoBuilder};
use git2::{
    AutotagOption, BranchType, CheckoutNotificationType, Commit, Cred, CredentialType, ErrorClass, ErrorCode, FetchOptions, Oid, ProxyOptions, PushOptions,
    RemoteCallbacks, Repository, RepositoryInitOptions, RepositoryState, Signature, Tree,
};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

/// Why a call didn't do what it was asked; the window words each.
#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Problem {
    /// The server asks who it is, and there is no login for it.
    LoginNeeded { host: String },
    /// The server refused the login given.
    LoginRefused { host: String },
    /// The server couldn't be reached (no internet, a wrong name).
    Unreachable { host: String, why: String },
    /// The server has no repository at that address.
    NotFound { host: String },
    /// Changed here and there in the same lines: nothing changed on disk.
    Clash { files: Vec<String> },
    /// The other side added files that are here already but not in Git.
    InTheWay { files: Vec<String> },
    /// Sync with a Git address…: the repository there already has files.
    HasFiles { files: Vec<String> },
    /// No name or email for the history (Settings' Sync pane).
    NoName,
    /// The folder can't hold a repository, or isn't on a branch.
    NotHere { why: String },
    Stopped,
    Other { message: String },
}

impl Problem {
    fn other(e: impl std::fmt::Display) -> Problem {
        Problem::Other { message: e.to_string() }
    }
}

/// A document's place in Git, as the status bar and the Document panel show it.
#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct GitState {
    /// The repository's folder.
    pub root: String,
    /// The address the branch syncs with; none: a Git folder with no remote.
    pub url: Option<String>,
    /// The current branch; none when Git is on no branch.
    pub branch: Option<String>,
    /// Changes here the other side hasn't: files changed since the last
    /// commit, or commits not sent.
    pub changed: bool,
    /// Commits there (as last fetched) not brought in.
    pub incoming: bool,
    /// A merge waits for versions to be picked (`clash`).
    pub merging: bool,
}

/// What a sync did.
#[derive(Serialize, Debug, PartialEq, Clone, Default)]
pub struct Synced {
    /// The files the merge changed here, from the repository's folder.
    pub came: Vec<String>,
    /// The document's text before the merge, when the merge changed it.
    pub before: Option<String>,
    /// Whether this Mac's commits were sent.
    pub sent: bool,
}

/// How far a clone has come.
#[derive(Serialize, Debug, Clone, Copy, PartialEq)]
pub struct Got {
    pub objects: usize,
    pub total: usize,
    pub bytes: usize,
}

/// The name and email each commit is saved under.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Who {
    pub name: String,
    pub email: String,
}

/// How to answer a server that asks who it is, and how to stop.
pub struct Access<'a> {
    /// Typed in the login card just now: tried first.
    pub typed: Option<Login>,
    /// The login kept for a host (keychain.rs).
    pub kept: &'a dyn Fn(&str) -> Option<Login>,
    /// The home folder, for ~/.ssh.
    pub home: PathBuf,
    pub stop: &'a AtomicBool,
}

// ---- Addresses ---------------------------------------------------------------

/// The server's name in a Git address: https://host/…, ssh://user@host/…,
/// user@host:path, or file:///… (none).
pub fn host_of(url: &str) -> String {
    if let Some((scheme, rest)) = url.split_once("://") {
        if scheme == "file" {
            return String::new();
        }
        let auth = rest.split('/').next().unwrap_or("");
        let host = auth.rsplit('@').next().unwrap_or(auth);
        return host.split(':').next().unwrap_or(host).to_lowercase();
    }
    match url.split_once(':') {
        Some((before, _)) if !before.contains('/') => before.rsplit('@').next().unwrap_or(before).to_lowercase(),
        _ => String::new(),
    }
}

// ---- Logins and progress -------------------------------------------------------

// What the credentials callback decided, read once the call is over.
#[derive(Default)]
struct Said {
    plain: u32, // user name and password asked for
    ssh: u32,   // SSH keys asked for
    problem: Option<Problem>,
}

fn callbacks<'a>(access: &'a Access<'a>, said: &'a RefCell<Said>, got: Option<&'a dyn Fn(Got)>) -> RemoteCallbacks<'a> {
    let mut cb = RemoteCallbacks::new();
    cb.credentials(move |url, user, allowed| {
        let mut s = said.borrow_mut();
        let host = host_of(url);
        if allowed.contains(CredentialType::USER_PASS_PLAINTEXT) {
            s.plain += 1;
            if s.plain > 1 {
                s.problem = Some(Problem::LoginRefused { host });
                return Err(git2::Error::from_str("login refused"));
            }
            match access.typed.clone().or_else(|| (access.kept)(&host)) {
                Some(l) => Cred::userpass_plaintext(&l.user, &l.secret),
                None => {
                    s.problem = Some(Problem::LoginNeeded { host });
                    Err(git2::Error::from_str("login needed"))
                }
            }
        } else if allowed.contains(CredentialType::USERNAME) {
            Cred::username(user.unwrap_or("git"))
        } else if allowed.contains(CredentialType::SSH_KEY) {
            let user = user.unwrap_or("git");
            s.ssh += 1;
            if s.ssh == 1 {
                return Cred::ssh_key_from_agent(user);
            }
            let keys: Vec<PathBuf> =
                ["id_ed25519", "id_ecdsa", "id_rsa"].iter().map(|k| access.home.join(".ssh").join(k)).filter(|p| p.exists()).collect();
            match keys.get(s.ssh as usize - 2) {
                Some(key) => Cred::ssh_key(user, None, key, None),
                None => {
                    s.problem = Some(Problem::LoginRefused { host });
                    Err(git2::Error::from_str("no SSH key worked"))
                }
            }
        } else {
            s.problem = Some(Problem::other("The server asks for a kind of login QuTeX doesn’t have."));
            Err(git2::Error::from_str("unknown login"))
        }
    });
    cb.transfer_progress(move |p| {
        if let Some(tell) = got {
            tell(Got { objects: p.received_objects(), total: p.total_objects(), bytes: p.received_bytes() });
        }
        !access.stop.load(Ordering::SeqCst)
    });
    cb.sideband_progress(move |_| !access.stop.load(Ordering::SeqCst));
    cb
}

fn fetch_options<'a>(cb: RemoteCallbacks<'a>) -> FetchOptions<'a> {
    let mut proxy = ProxyOptions::new();
    proxy.auto();
    let mut fo = FetchOptions::new();
    fo.remote_callbacks(cb).proxy_options(proxy).download_tags(AutotagOption::None);
    fo
}

// A libgit2 failure as a Problem: what the credentials callback said, else
// its kind.
fn problem_of(e: git2::Error, said: &RefCell<Said>, access: &Access, url: &str) -> Problem {
    if let Some(p) = said.borrow_mut().problem.take() {
        return p;
    }
    if access.stop.load(Ordering::SeqCst) || e.code() == ErrorCode::User {
        return Problem::Stopped;
    }
    let host = host_of(url);
    let message = e.message().to_string();
    if message.contains("404") || (e.class() == ErrorClass::Http && message.contains("not found")) {
        return Problem::NotFound { host };
    }
    if e.code() == ErrorCode::Auth || message.contains("401") || message.contains("403") {
        return Problem::LoginRefused { host };
    }
    match e.class() {
        ErrorClass::Net | ErrorClass::Os | ErrorClass::Ssl | ErrorClass::Http | ErrorClass::Ssh | ErrorClass::Callback => Problem::Unreachable { host, why: message },
        _ => Problem::Other { message },
    }
}

/// Sets how long libgit2 waits for a server, once.
pub fn set_timeouts() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| unsafe {
        let _ = git2::opts::set_server_connect_timeout_in_milliseconds(15_000);
        let _ = git2::opts::set_server_timeout_in_milliseconds(30_000);
    });
}

// ---- Opening a project -------------------------------------------------------

/// Open from Git…: gets the project at `url` into `into`, a folder that
/// mustn't exist yet or must be empty, and gives the documents found in it
/// (`documents`). A clone that fails or is stopped leaves no folder behind.
pub fn clone(url: &str, into: &Path, access: &Access, got: &dyn Fn(Got)) -> Result<Vec<PathBuf>, Problem> {
    set_timeouts();
    let existed = into.exists();
    if existed && fs::read_dir(into).map(|mut d| d.next().is_some()).unwrap_or(true) {
        return Err(Problem::NotHere { why: format!("{} already has files in it. Pick another name.", into.display()) });
    }
    let said = RefCell::new(Said::default());
    let result = {
        let cb = callbacks(access, &said, Some(got));
        RepoBuilder::new().fetch_options(fetch_options(cb)).clone(url, into)
    };
    match result {
        Ok(_) => Ok(documents(into)),
        Err(e) => {
            let p = problem_of(e, &said, access, url);
            if existed {
                if let Ok(d) = fs::read_dir(into) {
                    for entry in d.flatten() {
                        let path = entry.path();
                        let _ = if path.is_dir() { fs::remove_dir_all(&path) } else { fs::remove_file(&path) };
                    }
                }
            } else {
                let _ = fs::remove_dir_all(into);
            }
            Err(p)
        }
    }
}

/// The LaTeX documents in a project: `.tex` files with a `\documentclass`,
/// in its folder and the folders under it (two deep, `.git` left out);
/// main.tex first, then those nearer the top, then by name.
pub fn documents(root: &Path) -> Vec<PathBuf> {
    fn walk(dir: &Path, depth: usize, out: &mut Vec<(usize, PathBuf)>) {
        let Ok(entries) = fs::read_dir(dir) else { return };
        for e in entries.flatten() {
            let path = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.') {
                continue;
            }
            if path.is_dir() {
                if depth < 2 {
                    walk(&path, depth + 1, out);
                }
            } else if name.ends_with(".tex") && fs::read_to_string(&path).is_ok_and(|t| t.lines().any(|l| l.trim_start().starts_with("\\documentclass"))) {
                out.push((depth, path));
            }
        }
    }
    let mut found = Vec::new();
    walk(root, 0, &mut found);
    found.sort_by_key(|(depth, path)| (path.file_name().is_none_or(|n| n != "main.tex"), *depth, path.clone()));
    found.into_iter().map(|(_, p)| p).collect()
}

// ---- A document's state --------------------------------------------------------

fn open(doc: &Path) -> Option<Repository> {
    let repo = Repository::discover(doc.parent()?).ok()?;
    if repo.is_bare() { None } else { Some(repo) }
}

fn branch_of(repo: &Repository) -> Option<String> {
    let head = repo.find_reference("HEAD").ok()?;
    let target = head.symbolic_target()?;
    target.strip_prefix("refs/heads/").map(str::to_string)
}

// The remote the branch syncs with, and the branch there.
fn remote_of(repo: &Repository, branch: &str) -> Option<(String, String)> {
    let config = repo.config().ok()?;
    let name = config.get_string(&format!("branch.{branch}.remote")).ok().or_else(|| {
        let remotes = repo.remotes().ok()?;
        let names: Vec<&str> = remotes.iter().flatten().collect();
        if names.contains(&"origin") { Some("origin".to_string()) } else if names.len() == 1 { Some(names[0].to_string()) } else { None }
    })?;
    let there = config.get_string(&format!("branch.{branch}.merge")).ok().and_then(|m| m.strip_prefix("refs/heads/").map(str::to_string)).unwrap_or_else(|| branch.to_string());
    Some((name, there))
}

fn tracking<'r>(repo: &'r Repository, remote: &str, there: &str) -> Option<Commit<'r>> {
    repo.find_reference(&format!("refs/remotes/{remote}/{there}")).ok()?.peel_to_commit().ok()
}

fn head_commit(repo: &Repository) -> Option<Commit<'_>> {
    repo.head().ok()?.peel_to_commit().ok()
}

fn workdir(repo: &Repository) -> Result<PathBuf, Problem> {
    let w = repo.workdir().ok_or_else(|| Problem::NotHere { why: "That Git folder has no files of its own.".into() })?;
    fs::canonicalize(w).map_err(Problem::other)
}

// `path` from the repository's folder, with / between folders; none when
// it isn't inside it.
fn inside(root: &Path, path: &Path) -> Option<PathBuf> {
    let full = fs::canonicalize(path).ok().or_else(|| Some(fs::canonicalize(path.parent()?).ok()?.join(path.file_name()?)))?;
    full.strip_prefix(root).ok().map(Path::to_path_buf)
}

// The PDF Compile puts beside the document: never sent.
fn pdf_beside(root: &Path, doc: &Path) -> Option<PathBuf> {
    inside(root, &doc.with_extension("pdf"))
}

/// The document's place in Git, or none when it isn't in a Git folder.
/// `files`: the document's own files (its `.tex`, `.bib` files and figures).
pub fn state(doc: &Path, files: &[PathBuf]) -> Option<GitState> {
    let repo = open(doc)?;
    let root = workdir(&repo).ok()?;
    let branch = branch_of(&repo);
    let remote = branch.as_deref().and_then(|b| remote_of(&repo, b));
    let url = remote.as_ref().and_then(|(name, _)| repo.find_remote(name).ok()?.url().map(str::to_string));
    let head = head_commit(&repo);
    let there = remote.as_ref().and_then(|(name, b)| tracking(&repo, name, b));
    let (ahead, behind) = match (&head, &there) {
        (Some(h), Some(t)) => repo.graph_ahead_behind(h.id(), t.id()).unwrap_or((0, 0)),
        (Some(_), None) => (1, 0),
        (None, Some(_)) => (0, 1),
        (None, None) => (0, 0),
    };
    let changed = ahead > 0 || changed_here(&repo, &root, doc, files);
    let merging = merge_head(&repo).is_some();
    Some(GitState { root: root.to_string_lossy().to_string(), url, branch, changed, incoming: behind > 0, merging })
}

// Files Sync would commit: tracked files changed (the PDF beside the document
// aside), and the document's own files not committed yet.
fn changed_here(repo: &Repository, root: &Path, doc: &Path, files: &[PathBuf]) -> bool {
    let pdf = pdf_beside(root, doc);
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(false).include_ignored(false);
    if let Ok(statuses) = repo.statuses(Some(&mut opts)) {
        let tracked_change = statuses.iter().any(|s| {
            let st = s.status();
            st != git2::Status::CURRENT && !st.is_ignored() && s.path().map(Path::new) != pdf.as_deref()
        });
        if tracked_change {
            return true;
        }
    }
    files.iter().filter_map(|f| inside(root, f)).any(|rel| match repo.status_file(&rel) {
        Ok(st) => st.is_wt_new() && !repo.status_should_ignore(&rel).unwrap_or(false),
        Err(_) => false,
    })
}

/// The document's text as last committed, for the commit message.
pub fn head_text(doc: &Path) -> Option<String> {
    let repo = open(doc)?;
    let root = workdir(&repo).ok()?;
    let rel = inside(&root, doc)?;
    let tree = head_commit(&repo)?.tree().ok()?;
    let blob = tree.get_path(&rel).ok()?.to_object(&repo).ok()?.peel_to_blob().ok()?;
    String::from_utf8(blob.content().to_vec()).ok()
}

/// The name and email for the history: Settings' if given there, else Git's
/// own settings (~/.gitconfig).
pub fn who_for(repo_of: &Path, given: Option<&Who>) -> Option<Who> {
    if let Some(w) = given.filter(|w| !w.name.trim().is_empty() && !w.email.trim().is_empty()) {
        return Some(w.clone());
    }
    let config = open(repo_of).and_then(|r| r.config().ok()).or_else(|| git2::Config::open_default().ok())?;
    let name = config.get_string("user.name").ok().filter(|s| !s.trim().is_empty())?;
    let email = config.get_string("user.email").ok().filter(|s| !s.trim().is_empty())?;
    Some(Who { name, email })
}

/// Git's own name and email (~/.gitconfig), for Settings to show.
pub fn default_who() -> (Option<String>, Option<String>) {
    let Ok(config) = git2::Config::open_default() else { return (None, None) };
    (config.get_string("user.name").ok(), config.get_string("user.email").ok())
}

// ---- Looking and syncing --------------------------------------------------------

fn fetch(repo: &Repository, remote: &str, there: &str, access: &Access) -> Result<(), Problem> {
    set_timeouts();
    let mut r = repo.find_remote(remote).map_err(Problem::other)?;
    let url = r.url().unwrap_or("").to_string();
    let said = RefCell::new(Said::default());
    let cb = callbacks(access, &said, None);
    let spec = format!("+refs/heads/{there}:refs/remotes/{remote}/{there}");
    r.fetch(&[spec.as_str()], Some(&mut fetch_options(cb)), None).map_err(|e| problem_of(e, &said, access, &url))
}

/// Looks for changes there without merging them.
pub fn look(doc: &Path, files: &[PathBuf], access: &Access) -> Result<Option<GitState>, Problem> {
    let Some(repo) = open(doc) else { return Ok(None) };
    if let Some(branch) = branch_of(&repo)
        && let Some((remote, there)) = remote_of(&repo, &branch)
    {
        fetch(&repo, &remote, &there, access)?;
    }
    Ok(state(doc, files))
}

// Stages the document's files and changes to tracked files, and commits
// them if anything changed. `message` describes the document's changes;
// the other files changed are named after it. In a merge waiting for picks,
// only with `resolved` (every version picked, the files written): then the
// clashing files are staged as they are now and the merge commit made.
fn commit_here(repo: &Repository, root: &Path, doc: &Path, files: &[PathBuf], message: &str, who: &Who, resolved: bool) -> Result<bool, Problem> {
    let pdf = pdf_beside(root, doc);
    let doc_rel = inside(root, doc);
    let mut index = repo.index().map_err(Problem::other)?;
    let merging = merge_head(repo);
    if let Some(theirs) = merging {
        if !resolved {
            let mut files = conflicted(&index);
            if files.is_empty() {
                files.push(String::new()); // a merge from Git on the command line, its clashes settled there
            }
            return Err(Problem::Clash { files });
        }
        for rel in conflicted(&index) {
            let rel = PathBuf::from(rel);
            if root.join(&rel).exists() { index.add_path(&rel) } else { index.remove_path(&rel) }.map_err(Problem::other)?;
        }
        return commit_merge(repo, root, doc, files, &mut index, theirs, message, who);
    }
    let mut skip = |path: &Path, _: &[u8]| -> i32 { if Some(path) == pdf.as_deref() { 1 } else { 0 } };
    index.update_all(["*"].iter(), Some(&mut skip)).map_err(Problem::other)?;
    for f in files {
        let Some(rel) = inside(root, f) else { continue };
        if !root.join(&rel).is_file() || Some(&rel) == pdf.as_ref() {
            continue;
        }
        if index.get_path(&rel, 0).is_none() && repo.status_should_ignore(&rel).unwrap_or(false) {
            continue;
        }
        index.add_path(&rel).map_err(Problem::other)?;
    }
    index.write().map_err(Problem::other)?;
    let tree_id = index.write_tree().map_err(Problem::other)?;
    let parent = head_commit(repo);
    let old_tree = parent.as_ref().and_then(|p| p.tree().ok());
    if old_tree.as_ref().map(|t| t.id()) == Some(tree_id) || (parent.is_none() && index.is_empty()) {
        return Ok(false);
    }
    let tree = repo.find_tree(tree_id).map_err(Problem::other)?;
    // The other files changed, named after the document's changes.
    let mut added = Vec::new();
    let mut changed = Vec::new();
    let mut removed = Vec::new();
    let diff = repo.diff_tree_to_tree(old_tree.as_ref(), Some(&tree), None).map_err(Problem::other)?;
    for d in diff.deltas() {
        let path = d.new_file().path().or(d.old_file().path()).map(Path::to_path_buf).unwrap_or_default();
        if Some(&path) == doc_rel.as_ref() {
            continue;
        }
        let shown = path.to_string_lossy().to_string();
        match d.status() {
            git2::Delta::Added => added.push(shown),
            git2::Delta::Deleted => removed.push(shown),
            _ => changed.push(shown),
        }
    }
    let mut parts: Vec<String> = Vec::new();
    if !message.trim().is_empty() {
        parts.push(message.trim().to_string());
    }
    for (verb, list) in [("added", added), ("changed", changed), ("removed", removed)] {
        if !list.is_empty() {
            parts.push(format!("{verb} {}", list.join(", ")));
        }
    }
    let mut text = parts.join("; ");
    if text.is_empty() {
        text = format!("Changed {}", doc.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default());
    }
    let mut chars = text.chars();
    let text = chars.next().map(|c| c.to_uppercase().collect::<String>() + chars.as_str()).unwrap_or_default();
    let sig = Signature::now(&who.name, &who.email).map_err(|_| Problem::NoName)?;
    let parents: Vec<&Commit> = parent.iter().collect();
    repo.commit(Some("HEAD"), &sig, &sig, &text, &tree, &parents).map_err(Problem::other)?;
    Ok(true)
}

// The merge commit, once every version is picked: the clashing files as
// they are now, the document's files and the changes to tracked files, with
// HEAD and the commit there as parents. Git's merge state goes after it.
#[allow(clippy::too_many_arguments)]
fn commit_merge(repo: &Repository, root: &Path, doc: &Path, files: &[PathBuf], index: &mut git2::Index, theirs: Oid, message: &str, who: &Who) -> Result<bool, Problem> {
    let pdf = pdf_beside(root, doc);
    let mut skip = |path: &Path, _: &[u8]| -> i32 { if Some(path) == pdf.as_deref() { 1 } else { 0 } };
    index.update_all(["*"].iter(), Some(&mut skip)).map_err(Problem::other)?;
    for f in files {
        let Some(rel) = inside(root, f) else { continue };
        if root.join(&rel).is_file() && Some(&rel) != pdf.as_ref() && !(index.get_path(&rel, 0).is_none() && repo.status_should_ignore(&rel).unwrap_or(false)) {
            index.add_path(&rel).map_err(Problem::other)?;
        }
    }
    if index.has_conflicts() {
        return Err(Problem::Clash { files: conflicted(index) });
    }
    index.write().map_err(Problem::other)?;
    let tree = index.write_tree().and_then(|id| repo.find_tree(id)).map_err(Problem::other)?;
    let ours = head_commit(repo).ok_or_else(|| Problem::other("The merge has no commit here."))?;
    let theirs = repo.find_commit(theirs).map_err(Problem::other)?;
    let sig = Signature::now(&who.name, &who.email).map_err(|_| Problem::NoName)?;
    repo.commit(Some("HEAD"), &sig, &sig, message.trim(), &tree, &[&ours, &theirs]).map_err(Problem::other)?;
    repo.cleanup_state().map_err(Problem::other)?;
    let _ = fs::remove_file(repo.path().join(PICKS));
    let _ = fs::remove_dir_all(repo.path().join(SHOWN));
    Ok(true)
}

fn empty_tree(repo: &Repository) -> Result<Tree<'_>, Problem> {
    let id = repo.treebuilder(None).and_then(|b| b.write()).map_err(Problem::other)?;
    repo.find_tree(id).map_err(Problem::other)
}

// Brings in `theirs`: a fast-forward, or a merge commit when both sides
// have commits. Clashing changes, or files here in the way, leave the
// folder and the branch as they were. Gives the files that changed here.
fn bring_in(repo: &Repository, branch: &str, theirs: &Commit, label: &str, who: &Who) -> Result<Vec<String>, Problem> {
    let ours = head_commit(repo);
    let target: Oid = match &ours {
        Some(o) if o.id() == theirs.id() || repo.graph_descendant_of(o.id(), theirs.id()).unwrap_or(false) => return Ok(vec![]),
        Some(o) if repo.graph_descendant_of(theirs.id(), o.id()).unwrap_or(false) => theirs.id(),
        None => theirs.id(),
        Some(o) => {
            let base = match repo.merge_base(o.id(), theirs.id()) {
                Ok(b) => repo.find_commit(b).and_then(|c| c.tree()).map_err(Problem::other)?,
                Err(_) => empty_tree(repo)?, // histories with nothing in common
            };
            let our_tree = o.tree().map_err(Problem::other)?;
            let their_tree = theirs.tree().map_err(Problem::other)?;
            let mut index = repo.merge_trees(&base, &our_tree, &their_tree, None).map_err(Problem::other)?;
            if index.has_conflicts() {
                start_merge(repo, theirs)?;
                return Err(Problem::Clash { files: conflicted(&index) });
            }
            let tree_id = index.write_tree_to(repo).map_err(Problem::other)?;
            let tree = repo.find_tree(tree_id).map_err(Problem::other)?;
            let sig = Signature::now(&who.name, &who.email).map_err(|_| Problem::NoName)?;
            repo.commit(None, &sig, &sig, &format!("Merged the changes from {label}"), &tree, &[o, theirs]).map_err(Problem::other)?
        }
    };
    let new_tree = repo.find_commit(target).and_then(|c| c.tree()).map_err(Problem::other)?;
    let old_tree = ours.as_ref().and_then(|o| o.tree().ok());
    // The files in the way of a checkout, by name.
    let in_way = RefCell::new(Vec::<String>::new());
    {
        let mut co = CheckoutBuilder::new();
        co.safe().notify_on(CheckoutNotificationType::CONFLICT).notify(|_, path, _, _, _| {
            if let Some(p) = path {
                in_way.borrow_mut().push(p.to_string_lossy().to_string());
            }
            true
        });
        if let Err(e) = repo.checkout_tree(new_tree.as_object(), Some(&mut co)) {
            let files = in_way.borrow().clone();
            return Err(if e.code() == ErrorCode::Conflict || !files.is_empty() { Problem::InTheWay { files } } else { Problem::other(e) });
        }
    }
    repo.reference(&format!("refs/heads/{branch}"), target, true, &format!("QuTeX: synced with {label}")).map_err(Problem::other)?;
    if ours.is_none() {
        repo.set_head(&format!("refs/heads/{branch}")).map_err(Problem::other)?;
    }
    let diff = repo.diff_tree_to_tree(old_tree.as_ref(), Some(&new_tree), None).map_err(Problem::other)?;
    Ok(diff.deltas().filter_map(|d| d.new_file().path().or(d.old_file().path()).map(|p| p.to_string_lossy().to_string())).collect())
}

fn push(repo: &Repository, remote: &str, branch: &str, there: &str, access: &Access) -> Result<(), Problem> {
    let mut r = repo.find_remote(remote).map_err(Problem::other)?;
    let url = r.url().unwrap_or("").to_string();
    let said = RefCell::new(Said::default());
    let refused = RefCell::new(None::<String>);
    let result = {
        let mut cb = callbacks(access, &said, None);
        cb.push_update_reference(|_, status| {
            if let Some(s) = status {
                *refused.borrow_mut() = Some(s.to_string());
            }
            Ok(())
        });
        let mut po = PushOptions::new();
        let mut proxy = ProxyOptions::new();
        proxy.auto();
        po.remote_callbacks(cb).proxy_options(proxy);
        r.push(&[format!("refs/heads/{branch}:refs/heads/{there}")], Some(&mut po))
    };
    match result {
        Err(e) if e.code() == ErrorCode::NotFastForward => Err(Problem::other("not-fast-forward")),
        Err(e) => Err(problem_of(e, &said, access, &url)),
        Ok(()) => match refused.into_inner() {
            Some(s) => Err(Problem::other(format!("{} refused the changes: {s}", host_of(&url)))),
            None => Ok(()),
        },
    }
}

/// Sync: commits here, brings in the changes there, and sends the result.
/// `files`: the document's own files; `message`: its changes in words;
/// `label`: the other side's name for the merge commit ("Overleaf").
/// `resolved`: a merge waiting for picks has every version picked (part b).
#[allow(clippy::too_many_arguments)]
pub fn sync(doc: &Path, files: &[PathBuf], message: &str, who: &Who, label: &str, resolved: bool, access: &Access) -> Result<Synced, Problem> {
    let repo = open(doc).ok_or_else(|| Problem::NotHere { why: "The document isn’t in a Git folder.".into() })?;
    let root = workdir(&repo)?;
    let branch = branch_of(&repo).ok_or_else(|| Problem::NotHere { why: "Git is on no branch in this folder.".into() })?;
    let (remote, there) = remote_of(&repo, &branch).ok_or_else(|| Problem::NotHere { why: "This Git folder syncs with no address.".into() })?;
    let doc_rel = inside(&root, doc);
    let before_text = fs::read_to_string(doc).ok();
    commit_here(&repo, &root, doc, files, message, who, resolved)?;
    let mut came = Vec::new();
    // A push refused because the other side moved on since the fetch is
    // tried again, twice.
    for attempt in 0..3 {
        fetch(&repo, &remote, &there, access)?;
        if let Some(theirs) = tracking(&repo, &remote, &there) {
            for f in bring_in(&repo, &branch, &theirs, label, who)? {
                if !came.contains(&f) {
                    came.push(f);
                }
            }
        }
        let head = head_commit(&repo);
        let tip = tracking(&repo, &remote, &there).map(|c| c.id());
        let sent = match head {
            Some(h) if Some(h.id()) != tip => match push(&repo, &remote, &branch, &there, access) {
                Ok(()) => {
                    // What was sent is what is there now.
                    let _ = repo.reference(&format!("refs/remotes/{remote}/{there}"), h.id(), true, "QuTeX: sent");
                    true
                }
                Err(Problem::Other { message }) if message == "not-fast-forward" && attempt < 2 => continue,
                Err(p) => return Err(p),
            },
            _ => false,
        };
        set_upstream(&repo, &branch, &remote, &there);
        let before = match (&doc_rel, &before_text) {
            (Some(rel), Some(text)) if came.iter().any(|c| Path::new(c) == rel) => Some(text.clone()),
            _ => None,
        };
        return Ok(Synced { came, before, sent });
    }
    Err(Problem::other("The other side kept changing. Sync again."))
}

// ---- Clashes (part b) ----------------------------------------------------------

// In the repository's Git folder: the window's record of the versions picked
// so far ("<the commit there>\n<JSON>"), and their versions of files that
// aren't text, written where the window can show them.
const PICKS: &str = "QUTEX_PICKS";
const SHOWN: &str = "qutex-theirs";
// A file bigger than this is shown as a file, not as text.
const TEXT_MAX: usize = 4 << 20;

/// One version of a clashing file: its text, or none when it isn't text (an
/// image); its size in bytes.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Side {
    pub text: Option<String>,
    pub size: u64,
}

/// A commit there that changed a clashing file: who, when (in ms), and the
/// file's text after it (none when it isn't text or was deleted).
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Touch {
    pub who: String,
    pub when: i64,
    pub text: Option<String>,
}

/// A file changed here and there in the same places.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct ClashFile {
    /// From the repository's folder, with / between folders.
    pub path: String,
    /// Where the two sides parted, here, and there; none where the file isn't.
    pub base: Option<Side>,
    pub ours: Option<Side>,
    pub theirs: Option<Side>,
    /// The file in the folder now: the window may have written picks into it.
    pub now: Option<Side>,
    /// The commits there that changed it since the sides parted, newest first.
    pub history: Vec<Touch>,
    /// For a file that isn't text: their version, written where the window can show it.
    pub shown: Option<String>,
}

/// A merge waiting for versions to be picked.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Clash {
    /// The repository's folder.
    pub root: String,
    /// The commit there being merged (Git's MERGE_HEAD).
    pub theirs: String,
    pub files: Vec<ClashFile>,
    /// The other files the merge changed here: their changes that didn't clash.
    pub came: Vec<String>,
    /// The window's record of what was picked so far in this merge.
    pub picks: Option<String>,
}

fn conflicted(index: &git2::Index) -> Vec<String> {
    let mut files: Vec<String> = index
        .conflicts()
        .map(|c| c.flatten().filter_map(|c| c.our.or(c.their).or(c.ancestor)).map(|e| String::from_utf8_lossy(&e.path).to_string()).collect())
        .unwrap_or_default();
    files.dedup();
    files
}

// The commit a merge waiting for picks brings in (Git's MERGE_HEAD).
fn merge_head(repo: &Repository) -> Option<Oid> {
    if repo.state() != RepositoryState::Merge {
        return None;
    }
    let text = fs::read_to_string(repo.path().join("MERGE_HEAD")).ok()?;
    Oid::from_str(text.lines().next()?.trim()).ok()
}

// Starts a merge that waits for picks, as `git merge` does on a clash: Git's
// merge state, the changes there that don't clash put in the folder, each
// clashing file left as it is here. A file here in the way stops it, with
// the folder and the branch as they were.
fn start_merge(repo: &Repository, theirs: &Commit) -> Result<(), Problem> {
    let annotated = repo.find_annotated_commit(theirs.id()).map_err(Problem::other)?;
    let in_way = RefCell::new(Vec::<String>::new());
    let result = {
        let mut co = CheckoutBuilder::new();
        co.safe().use_ours(true).notify_on(CheckoutNotificationType::CONFLICT).notify(|_, path, _, _, _| {
            if let Some(p) = path {
                in_way.borrow_mut().push(p.to_string_lossy().to_string());
            }
            true
        });
        repo.merge(&[&annotated], None, Some(&mut co))
    };
    if let Err(e) = result {
        let _ = repo.cleanup_state();
        let files = in_way.into_inner();
        return Err(if e.code() == ErrorCode::Conflict || e.class() == ErrorClass::Merge || !files.is_empty() { Problem::InTheWay { files } } else { Problem::other(e) });
    }
    let _ = fs::remove_file(repo.path().join(PICKS));
    let _ = fs::remove_dir_all(repo.path().join(SHOWN));
    Ok(())
}

fn as_text(bytes: &[u8]) -> Option<String> {
    if bytes.len() > TEXT_MAX || bytes.contains(&0) {
        return None;
    }
    String::from_utf8(bytes.to_vec()).ok()
}

fn side_of(repo: &Repository, id: Oid) -> Option<Side> {
    let blob = repo.find_blob(id).ok()?;
    Some(Side { text: as_text(blob.content()), size: blob.content().len() as u64 })
}

fn blob_at(tree: &Tree, rel: &Path) -> Option<Oid> {
    tree.get_path(rel).ok().filter(|e| e.kind() == Some(git2::ObjectType::Blob)).map(|e| e.id())
}

// The commits there that changed `rel` since the sides parted, newest
// first, at most 30, for the window to say who changed a block and when.
fn history(repo: &Repository, theirs: Oid, ours: Oid, rel: &Path) -> Vec<Touch> {
    let mut out = Vec::new();
    let Ok(mut walk) = repo.revwalk() else { return out };
    let _ = walk.set_sorting(git2::Sort::TOPOLOGICAL | git2::Sort::TIME);
    if walk.push(theirs).is_err() || walk.hide(ours).is_err() {
        return out;
    }
    for id in walk.flatten().take(500) {
        let Ok(c) = repo.find_commit(id) else { continue };
        let here = c.tree().ok().and_then(|t| blob_at(&t, rel));
        let before = c.parent(0).ok().and_then(|p| p.tree().ok()).and_then(|t| blob_at(&t, rel));
        if here == before {
            continue;
        }
        let text = here.and_then(|h| repo.find_blob(h).ok()).and_then(|b| as_text(b.content()));
        out.push(Touch { who: c.author().name().unwrap_or("").to_string(), when: c.author().when().seconds() * 1000, text });
        if out.len() == 30 {
            break;
        }
    }
    out
}

// `rel` as a path inside the repository's folder, never in its Git folder.
fn safe_rel(rel: &str) -> Result<PathBuf, Problem> {
    let p = Path::new(rel);
    let ok = !rel.is_empty() && p.components().all(|c| matches!(c, std::path::Component::Normal(_))) && p.components().next().is_some_and(|c| c.as_os_str() != ".git");
    if ok { Ok(p.to_path_buf()) } else { Err(Problem::other(format!("Not a file in the project: {rel}"))) }
}

/// The merge waiting for picks in the document's repository, with every
/// version of each clashing file; none when no merge waits.
pub fn clash(doc: &Path) -> Option<Clash> {
    let repo = open(doc)?;
    let theirs = merge_head(&repo)?;
    let root = workdir(&repo).ok()?;
    let ours = head_commit(&repo)?;
    let index = repo.index().ok()?;
    let mut files = Vec::new();
    for c in index.conflicts().ok()?.flatten() {
        let Some(entry) = c.our.as_ref().or(c.their.as_ref()).or(c.ancestor.as_ref()) else { continue };
        let path = String::from_utf8_lossy(&entry.path).to_string();
        let side = |e: &Option<git2::IndexEntry>| e.as_ref().and_then(|e| side_of(&repo, e.id));
        let their_side = side(&c.their);
        let shown = match (&their_side, &c.their) {
            (Some(Side { text: None, .. }), Some(e)) => repo.find_blob(e.id).ok().and_then(|b| {
                let to = repo.path().join(SHOWN).join(&path);
                fs::create_dir_all(to.parent()?).ok()?;
                fs::write(&to, b.content()).ok()?;
                Some(to.to_string_lossy().to_string())
            }),
            _ => None,
        };
        let now = fs::read(root.join(&path)).ok().map(|b| Side { text: as_text(&b), size: b.len() as u64 });
        files.push(ClashFile { history: history(&repo, theirs, ours.id(), Path::new(&path)), path, base: side(&c.ancestor), ours: side(&c.our), theirs: their_side, now, shown });
    }
    let clashing: Vec<String> = files.iter().map(|f| f.path.clone()).collect();
    let came = ours
        .tree()
        .ok()
        .and_then(|t| repo.diff_tree_to_index(Some(&t), Some(&index), None).ok())
        .map(|d| {
            d.deltas()
                .filter_map(|d| d.new_file().path().or(d.old_file().path()).map(|p| p.to_string_lossy().to_string()))
                .filter(|p| !clashing.contains(p))
                .collect()
        })
        .unwrap_or_default();
    let picks = fs::read_to_string(repo.path().join(PICKS)).ok().and_then(|t| {
        let (id, json) = t.split_once('\n')?;
        (id.trim() == theirs.to_string()).then(|| json.to_string())
    });
    Some(Clash { root: root.to_string_lossy().to_string(), theirs: theirs.to_string(), files, came, picks })
}

/// Writes a picked version of a clashing text file (`rel` from the
/// repository's folder); none deletes it.
pub fn write_file(doc: &Path, rel: &str, text: Option<&str>) -> Result<(), Problem> {
    let repo = open(doc).ok_or_else(|| Problem::other("The document isn’t in a Git folder."))?;
    let to = workdir(&repo)?.join(safe_rel(rel)?);
    match text {
        Some(t) => {
            if let Some(dir) = to.parent() {
                fs::create_dir_all(dir).map_err(Problem::other)?;
            }
            fs::write(&to, t).map_err(Problem::other)
        }
        None => match fs::remove_file(&to) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(Problem::other(e)),
            _ => Ok(()),
        },
    }
}

/// Puts this side's version ("ours") or the other's ("theirs") of a
/// clashing file in the folder, whole; deletes it when that side has none.
pub fn take(doc: &Path, rel: &str, side: &str) -> Result<(), Problem> {
    let repo = open(doc).ok_or_else(|| Problem::other("The document isn’t in a Git folder."))?;
    let rel_path = safe_rel(rel)?;
    let commit = if side == "theirs" {
        let id = merge_head(&repo).ok_or_else(|| Problem::other("No merge waits for a pick."))?;
        repo.find_commit(id).map_err(Problem::other)?
    } else {
        head_commit(&repo).ok_or_else(|| Problem::other("No commit here."))?
    };
    let tree = commit.tree().map_err(Problem::other)?;
    let to = workdir(&repo)?.join(&rel_path);
    match blob_at(&tree, &rel_path).and_then(|id| repo.find_blob(id).ok()) {
        Some(b) => {
            if let Some(dir) = to.parent() {
                fs::create_dir_all(dir).map_err(Problem::other)?;
            }
            fs::write(&to, b.content()).map_err(Problem::other)
        }
        None => match fs::remove_file(&to) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(Problem::other(e)),
            _ => Ok(()),
        },
    }
}

/// Keeps the window's record of the versions picked so far, for the merge
/// waiting (read back by `clash`).
pub fn keep_picks(doc: &Path, picks: &str) -> Result<(), Problem> {
    let repo = open(doc).ok_or_else(|| Problem::other("The document isn’t in a Git folder."))?;
    let theirs = merge_head(&repo).ok_or_else(|| Problem::other("No merge waits for a pick."))?;
    fs::write(repo.path().join(PICKS), format!("{theirs}\n{picks}")).map_err(Problem::other)
}

fn set_upstream(repo: &Repository, branch: &str, remote: &str, there: &str) {
    if let Ok(mut config) = repo.config() {
        if config.get_string(&format!("branch.{branch}.remote")).is_err() {
            let _ = config.set_str(&format!("branch.{branch}.remote"), remote);
        }
        if config.get_string(&format!("branch.{branch}.merge")).is_err() {
            let _ = config.set_str(&format!("branch.{branch}.merge"), &format!("refs/heads/{there}"));
        }
    }
}

// Folders that hold more than one project: a repository is never made in
// them (the home folder, Documents, Desktop, Downloads, and /).
fn too_wide(folder: &Path, home: &Path) -> bool {
    let canon = |p: &Path| fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let f = canon(folder);
    let h = canon(home);
    f.parent().is_none() || f == h || ["Documents", "Desktop", "Downloads"].iter().any(|d| f == h.join(d))
}

// The files on the default branch at `url`, top two levels, read through a
// bare repository in `scratch`, deleted after; none when it has no commits.
fn files_there(url: &str, scratch: &Path, access: &Access) -> Result<Vec<String>, Problem> {
    let _ = fs::remove_dir_all(scratch);
    let repo = Repository::init_bare(scratch).map_err(Problem::other)?;
    let result = (|| {
        let said = RefCell::new(Said::default());
        let mut remote = repo.remote_anonymous(url).map_err(Problem::other)?;
        let cb = callbacks(access, &said, None);
        let mut fo = fetch_options(cb);
        remote.fetch(&["+refs/heads/*:refs/remotes/there/*"], Some(&mut fo), None).map_err(|e| problem_of(e, &said, access, url))?;
        let heads: Vec<String> = repo.branches(Some(BranchType::Remote)).map_err(Problem::other)?.flatten().filter_map(|(b, _)| b.name().ok().flatten().map(str::to_string)).collect();
        let Some(head) = heads.iter().find(|h| h.ends_with("/main") || h.ends_with("/master")).or(heads.first()) else { return Ok(vec![]) };
        let tree = repo.find_branch(head, BranchType::Remote).and_then(|b| b.get().peel_to_tree()).map_err(Problem::other)?;
        let mut files = Vec::new();
        tree.walk(git2::TreeWalkMode::PreOrder, |dir, entry| {
            if dir.matches('/').count() >= 2 {
                return git2::TreeWalkResult::Skip;
            }
            if entry.kind() == Some(git2::ObjectType::Blob) {
                files.push(format!("{dir}{}", entry.name().unwrap_or("")));
            }
            git2::TreeWalkResult::Ok
        })
        .map_err(Problem::other)?;
        Ok(files)
    })();
    drop(repo);
    let _ = fs::remove_dir_all(scratch);
    result
}

/// Whether a document can start to sync from where it is: its Git folder
/// has no address yet, and a new one wouldn't take in a whole home,
/// Documents or Desktop folder. Put on GitHub asks before it makes the
/// repository there (github.rs).
pub fn can_connect(doc: &Path, home: &Path) -> Result<(), Problem> {
    let folder = doc.parent().ok_or_else(|| Problem::other("The document has no folder."))?;
    let existing = open(doc);
    if let Some(repo) = &existing
        && let Some(b) = branch_of(repo)
        && remote_of(repo, &b).is_some()
    {
        return Err(Problem::NotHere { why: "This Git folder already syncs with an address.".into() });
    }
    if existing.is_none() && too_wide(folder, home) {
        let shown = folder.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| folder.display().to_string());
        return Err(Problem::NotHere { why: format!("{shown} holds other files too. Move the document into a folder of its own first: Git syncs a whole folder.") });
    }
    Ok(())
}

/// Sync with a Git address…: makes the document's folder a repository if it
/// isn't one (never a folder that holds other projects), sets `url` as where
/// it syncs, and syncs. An address whose repository already has files fails
/// as `HasFiles` with their names, changing nothing here, unless `beside`:
/// then the document's files are put beside them.
#[allow(clippy::too_many_arguments)]
pub fn connect(doc: &Path, url: &str, files: &[PathBuf], message: &str, who: &Who, label: &str, beside: bool, scratch: &Path, access: &Access) -> Result<Synced, Problem> {
    can_connect(doc, &access.home)?;
    let folder = doc.parent().ok_or_else(|| Problem::other("The document has no folder."))?;
    let existing = open(doc);
    if !beside {
        let there = files_there(url, scratch, access)?;
        if !there.is_empty() {
            return Err(Problem::HasFiles { files: there });
        }
    }
    let made = existing.is_none();
    let repo = match existing {
        Some(r) => r,
        None => {
            let mut opts = RepositoryInitOptions::new();
            opts.initial_head("main");
            Repository::init_opts(folder, &opts).map_err(Problem::other)?
        }
    };
    let name = if repo.find_remote("origin").is_ok() { "qutex" } else { "origin" };
    repo.remote(name, url).map_err(Problem::other)?;
    let branch = branch_of(&repo).unwrap_or_else(|| "main".into());
    // The branch there: the one its HEAD names, else the same name.
    let there = if beside { default_branch(&repo, name, access).unwrap_or_else(|| branch.clone()) } else { branch.clone() };
    if let Ok(mut config) = repo.config() {
        let _ = config.set_str(&format!("branch.{branch}.remote"), name);
        let _ = config.set_str(&format!("branch.{branch}.merge"), &format!("refs/heads/{there}"));
    }
    let result = sync(doc, files, message, who, label, false, access);
    // Linked: the address answered, and a clash or a file in the way is
    // settled with Sync from now on. Otherwise the folder is left as it was
    // (the repository taken away if this call made it), so Sync with a Git
    // address… can be tried again.
    if !matches!(result, Ok(_) | Err(Problem::Clash { .. } | Problem::InTheWay { .. })) {
        let _ = repo.remote_delete(name);
        if let Ok(mut config) = repo.config() {
            let _ = config.remove(&format!("branch.{branch}.remote"));
            let _ = config.remove(&format!("branch.{branch}.merge"));
        }
        drop(repo);
        if made {
            let _ = fs::remove_dir_all(folder.join(".git"));
        }
    }
    result
}

fn default_branch(repo: &Repository, remote: &str, access: &Access) -> Option<String> {
    let mut r = repo.find_remote(remote).ok()?;
    let said = RefCell::new(Said::default());
    let cb = callbacks(access, &said, None);
    let conn = r.connect_auth(git2::Direction::Fetch, Some(cb), None).ok()?;
    let name = conn.default_branch().ok()?;
    name.as_str()?.strip_prefix("refs/heads/").map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::scratch;
    use std::process::{Child, Command, Stdio};

    const DOC: &str = "\\documentclass{article}\n\\begin{document}\nFirst paragraph.\n\nSecond paragraph.\n\nThird paragraph.\n\\end{document}\n";

    fn who() -> Who {
        Who { name: "A. Student".into(), email: "student@example.org".into() }
    }

    fn none(_: &str) -> Option<Login> {
        None
    }

    fn access<'a>(stop: &'a AtomicBool, home: &Path) -> Access<'a> {
        Access { typed: None, kept: &none, home: home.to_path_buf(), stop }
    }

    // A bare repository with one commit holding `files`, made through a
    // clone in `work`; gives its file:// address.
    fn server(dir: &Path, files: &[(&str, &str)]) -> String {
        let bare = dir.join("server.git");
        let repo = Repository::init_opts(&bare, RepositoryInitOptions::new().bare(true).initial_head("main")).unwrap();
        let url = format!("file://{}", bare.display());
        if !files.is_empty() {
            let mut index = repo.index().unwrap();
            for (name, text) in files {
                let oid = repo.blob(text.as_bytes()).unwrap();
                let entry = git2::IndexEntry {
                    ctime: git2::IndexTime::new(0, 0),
                    mtime: git2::IndexTime::new(0, 0),
                    dev: 0,
                    ino: 0,
                    mode: 0o100644,
                    uid: 0,
                    gid: 0,
                    file_size: text.len() as u32,
                    id: oid,
                    flags: 0,
                    flags_extended: 0,
                    path: name.as_bytes().to_vec(),
                };
                index.add(&entry).unwrap();
            }
            let tree = repo.find_tree(index.write_tree_to(&repo).unwrap()).unwrap();
            let sig = Signature::now("Co Author", "co@example.org").unwrap();
            repo.commit(Some("refs/heads/main"), &sig, &sig, "Started", &tree, &[]).unwrap();
        }
        url
    }

    // Another person's copy: cloned, changed, committed and pushed by
    // libgit2 directly.
    fn their_change(url: &str, dir: &Path, name: &str, change: impl Fn(&str) -> String) {
        let _ = fs::remove_dir_all(dir);
        let repo = Repository::clone(url, dir).unwrap();
        let path = dir.join(name);
        let old = fs::read_to_string(&path).unwrap_or_default();
        if let Some(p) = path.parent() {
            fs::create_dir_all(p).unwrap();
        }
        fs::write(&path, change(&old)).unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new(name)).unwrap();
        index.write().unwrap();
        let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
        let sig = Signature::now("Co Author", "co@example.org").unwrap();
        let parent = repo.head().unwrap().peel_to_commit().unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "Their change", &tree, &[&parent]).unwrap();
        let mut remote = repo.find_remote("origin").unwrap();
        remote.push(&["refs/heads/main:refs/heads/main"], None).unwrap();
    }

    fn server_text(url: &str, dir: &Path, name: &str) -> (String, String) {
        let _ = fs::remove_dir_all(dir);
        let repo = Repository::clone(url, dir).unwrap();
        let head = repo.head().unwrap().peel_to_commit().unwrap();
        (fs::read_to_string(dir.join(name)).unwrap_or_default(), head.message().unwrap_or("").to_string())
    }

    fn files_of(doc: &Path) -> Vec<PathBuf> {
        vec![doc.to_path_buf()]
    }

    #[test]
    fn addresses_name_their_server() {
        assert_eq!(host_of("https://git.overleaf.com/6571a2c4e9f1b0a3d2c8e4f7"), "git.overleaf.com");
        assert_eq!(host_of("https://someone@GitHub.com/a/b.git"), "github.com");
        assert_eq!(host_of("http://127.0.0.1:8123/repo.git"), "127.0.0.1");
        assert_eq!(host_of("git@github.com:a/b.git"), "github.com");
        assert_eq!(host_of("ssh://git@gitlab.example.org:2222/a/b.git"), "gitlab.example.org");
        assert_eq!(host_of("file:///tmp/x.git"), "");
        assert_eq!(host_of("/tmp/x.git"), "");
    }

    #[test]
    fn a_clone_finds_its_documents_main_tex_first() {
        let dir = scratch("git-clone", true);
        let url = server(&dir, &[("a.tex", DOC), ("main.tex", DOC), ("part.tex", "Just a part.\n"), ("sub/paper.tex", DOC), ("refs.bib", "@misc{a,}\n")]);
        let stop = AtomicBool::new(false);
        let seen = RefCell::new(0);
        let docs = clone(&url, &dir.join("got"), &access(&stop, &dir), &|_| *seen.borrow_mut() += 1).unwrap();
        let names: Vec<String> = docs.iter().map(|p| p.strip_prefix(dir.join("got")).unwrap().to_string_lossy().to_string()).collect();
        assert_eq!(names, ["main.tex", "a.tex", "sub/paper.tex"]);
        let st = state(&docs[0], &files_of(&docs[0])).unwrap();
        assert_eq!(st.branch.as_deref(), Some("main"));
        assert_eq!(st.url.as_deref(), Some(url.as_str()));
        assert!(!st.changed && !st.incoming);
    }

    #[test]
    fn a_clone_into_a_folder_with_files_is_refused_and_a_stopped_one_leaves_nothing() {
        let dir = scratch("git-clone-no", true);
        let url = server(&dir, &[("main.tex", DOC)]);
        fs::create_dir_all(dir.join("full")).unwrap();
        fs::write(dir.join("full/x.txt"), "x").unwrap();
        let stop = AtomicBool::new(false);
        assert!(matches!(clone(&url, &dir.join("full"), &access(&stop, &dir), &|_| {}), Err(Problem::NotHere { .. })));
        assert!(dir.join("full/x.txt").exists());
        let stopped = AtomicBool::new(true);
        // The local transport may finish before it looks at the flag, so
        // a stop here is either seen or the clone is whole.
        match clone(&url, &dir.join("stopped"), &access(&stopped, &dir), &|_| {}) {
            Err(Problem::Stopped) => assert!(!dir.join("stopped").exists()),
            Ok(_) => assert!(dir.join("stopped/main.tex").exists()),
            Err(p) => panic!("{p:?}"),
        }
        assert!(clone(&format!("file://{}", dir.join("nothing.git").display()), &dir.join("none"), &access(&stop, &dir), &|_| {}).is_err());
        assert!(!dir.join("none").exists());
    }

    #[test]
    fn sync_sends_the_documents_files_and_tracked_changes_but_not_the_pdf_or_others() {
        let dir = scratch("git-send", true);
        let url = server(&dir, &[("main.tex", DOC), ("notes.txt", "old notes\n"), ("main.pdf", "%PDF old"), (".gitignore", "*.log\nignored/\n")]);
        let stop = AtomicBool::new(false);
        let a = access(&stop, &dir);
        let docs = clone(&url, &dir.join("here"), &a, &|_| {}).unwrap();
        let doc = &docs[0];
        let here = dir.join("here");
        fs::write(doc, DOC.replace("Second paragraph.", "Second paragraph, changed here.")).unwrap();
        fs::write(here.join("notes.txt"), "new notes\n").unwrap();
        fs::write(here.join("main.pdf"), "%PDF new").unwrap();
        fs::write(here.join("refs.bib"), "@misc{a,}\n").unwrap();
        fs::write(here.join("stray.tex"), "not the document's\n").unwrap();
        fs::write(here.join("run.log"), "log").unwrap();
        fs::create_dir_all(here.join("figures")).unwrap();
        fs::write(here.join("figures/bloch-1.pdf"), "%PDF sphere").unwrap();
        fs::create_dir_all(here.join("ignored")).unwrap();
        fs::write(here.join("ignored/fig.pdf"), "%PDF ignored").unwrap();
        let files = vec![doc.clone(), here.join("refs.bib"), here.join("figures/bloch-1.pdf"), here.join("ignored/fig.pdf")];
        assert!(state(doc, &files).unwrap().changed);
        let done = sync(doc, &files, "Changed a paragraph", &who(), "the server", false, &a).unwrap();
        assert!(done.sent && done.came.is_empty() && done.before.is_none());
        let st = state(doc, &files).unwrap();
        assert!(!st.changed && !st.incoming, "{st:?}");
        let (text, message) = server_text(&url, &dir.join("check"), "main.tex");
        assert!(text.contains("changed here"));
        assert_eq!(message, "Changed a paragraph; added figures/bloch-1.pdf, refs.bib; changed notes.txt");
        let check = dir.join("check");
        assert_eq!(fs::read_to_string(check.join("main.pdf")).unwrap(), "%PDF old");
        assert!(!check.join("stray.tex").exists() && !check.join("run.log").exists() && !check.join("ignored").exists());
        // Nothing to send: no commit, nothing pushed.
        let again = sync(doc, &files, "", &who(), "the server", false, &a).unwrap();
        assert!(!again.sent);
    }

    #[test]
    fn sync_brings_in_their_changes_by_fast_forward_and_by_merge() {
        let dir = scratch("git-bring", true);
        let url = server(&dir, &[("main.tex", DOC)]);
        let stop = AtomicBool::new(false);
        let a = access(&stop, &dir);
        let docs = clone(&url, &dir.join("here"), &a, &|_| {}).unwrap();
        let doc = &docs[0];
        // Theirs alone: a fast-forward.
        their_change(&url, &dir.join("them"), "main.tex", |t| t.replace("Third paragraph.", "Third paragraph, theirs."));
        assert!(!state(doc, &files_of(doc)).unwrap().incoming);
        let looked = look(doc, &files_of(doc), &a).unwrap().unwrap();
        assert!(looked.incoming && !looked.changed);
        assert!(!fs::read_to_string(doc).unwrap().contains("theirs"), "a look merges nothing");
        let done = sync(doc, &files_of(doc), "", &who(), "the server", false, &a).unwrap();
        assert_eq!(done.came, ["main.tex"]);
        assert_eq!(done.before.as_deref(), Some(DOC));
        assert!(!done.sent);
        assert!(fs::read_to_string(doc).unwrap().contains("Third paragraph, theirs."));
        // Both: a merge commit, sent.
        their_change(&url, &dir.join("them"), "main.tex", |t| t.replace("First paragraph.", "First paragraph, theirs."));
        their_change(&url, &dir.join("them"), "figures/new.pdf", |_| "%PDF".into());
        fs::write(doc, fs::read_to_string(doc).unwrap().replace("Second paragraph.", "Second paragraph, mine.")).unwrap();
        let done = sync(doc, &files_of(doc), "Changed a paragraph", &who(), "the server", false, &a).unwrap();
        assert!(done.sent);
        assert_eq!(done.came, ["figures/new.pdf", "main.tex"]);
        let text = fs::read_to_string(doc).unwrap();
        assert!(text.contains("First paragraph, theirs.") && text.contains("Second paragraph, mine.") && text.contains("Third paragraph, theirs."));
        let (there, message) = server_text(&url, &dir.join("check"), "main.tex");
        assert_eq!(there, text);
        assert_eq!(message, "Merged the changes from the server");
        let st = state(doc, &files_of(doc)).unwrap();
        assert!(!st.changed && !st.incoming);
    }

    #[test]
    fn a_clash_waits_for_picks_and_a_file_in_the_way_changes_nothing() {
        let dir = scratch("git-clash", true);
        let url = server(&dir, &[("main.tex", DOC)]);
        let stop = AtomicBool::new(false);
        let a = access(&stop, &dir);
        let docs = clone(&url, &dir.join("here"), &a, &|_| {}).unwrap();
        let doc = &docs[0];
        their_change(&url, &dir.join("them"), "figures/new.txt", |_| "new there\n".into());
        let theirs = DOC.replace("Second paragraph.", "Second paragraph, theirs.");
        their_change(&url, &dir.join("them"), "main.tex", |_| theirs.clone());
        let mine = DOC.replace("Second paragraph.", "Second paragraph, mine.");
        fs::write(doc, &mine).unwrap();
        assert_eq!(sync(doc, &files_of(doc), "", &who(), "the server", false, &a), Err(Problem::Clash { files: vec!["main.tex".into()] }));
        // Git's merge state: the change that doesn't clash is here, the
        // clashing file as it was.
        assert_eq!(fs::read_to_string(doc).unwrap(), mine);
        assert_eq!(fs::read_to_string(dir.join("here/figures/new.txt")).unwrap(), "new there\n");
        assert!(state(doc, &files_of(doc)).unwrap().merging);
        let c = clash(doc).unwrap();
        let tip = Repository::open(dir.join("server.git")).unwrap().find_reference("refs/heads/main").unwrap().peel_to_commit().unwrap().id();
        assert_eq!(c.theirs, tip.to_string());
        assert_eq!(c.came, ["figures/new.txt"]);
        assert_eq!(c.picks, None);
        let f = &c.files[0];
        assert_eq!(f.path, "main.tex");
        let text = |s: &Option<Side>| s.as_ref().and_then(|s| s.text.clone());
        assert_eq!((text(&f.base), text(&f.ours), text(&f.theirs), text(&f.now)), (Some(DOC.into()), Some(mine.clone()), Some(theirs.clone()), Some(mine.clone())));
        assert_eq!(f.history.len(), 1);
        assert_eq!((f.history[0].who.as_str(), f.history[0].text.clone()), ("Co Author", Some(theirs.clone())));
        assert_eq!(f.shown, None);
        // Sync waits until every version is picked.
        assert!(matches!(sync(doc, &files_of(doc), "", &who(), "the server", false, &a), Err(Problem::Clash { .. })));
        keep_picks(doc, "{\"a\":\"theirs\"}").unwrap();
        assert_eq!(clash(doc).unwrap().picks.as_deref(), Some("{\"a\":\"theirs\"}"));
        assert!(write_file(doc, "../outside.tex", Some("x")).is_err());
        assert!(write_file(doc, ".git/config", Some("x")).is_err());
        let picked = DOC.replace("Second paragraph.", "Second paragraph, theirs and mine.");
        write_file(doc, "main.tex", Some(&picked)).unwrap();
        let done = sync(doc, &files_of(doc), "Merged the changes from the server", &who(), "the server", true, &a).unwrap();
        assert!(done.sent);
        let repo = Repository::open(dir.join("here")).unwrap();
        let head = repo.head().unwrap().peel_to_commit().unwrap();
        assert_eq!(head.parent_count(), 2);
        assert_eq!(head.parent_id(1).unwrap(), tip);
        assert_eq!(server_text(&url, &dir.join("check"), "main.tex"), (picked.clone(), "Merged the changes from the server".into()));
        assert_eq!(fs::read_to_string(dir.join("check/figures/new.txt")).unwrap(), "new there\n");
        assert_eq!(repo.state(), RepositoryState::Clean);
        assert!(!repo.path().join(PICKS).exists());
        assert!(clash(doc).is_none());
        let st = state(doc, &files_of(doc)).unwrap();
        assert!(!st.merging && !st.changed && !st.incoming);
        // A file of theirs that is here but not in Git.
        let dir2 = scratch("git-in-way", true);
        let url2 = server(&dir2, &[("main.tex", DOC)]);
        let docs2 = clone(&url2, &dir2.join("here"), &a, &|_| {}).unwrap();
        their_change(&url2, &dir2.join("them"), "figures/x.pdf", |_| "%PDF theirs".into());
        fs::create_dir_all(dir2.join("here/figures")).unwrap();
        fs::write(dir2.join("here/figures/x.pdf"), "%PDF mine").unwrap();
        assert_eq!(sync(&docs2[0], &files_of(&docs2[0]), "", &who(), "the server", false, &a), Err(Problem::InTheWay { files: vec!["figures/x.pdf".into()] }));
        assert_eq!(fs::read_to_string(dir2.join("here/figures/x.pdf")).unwrap(), "%PDF mine");
        // A clash beside a file in the way: no merge left waiting.
        their_change(&url2, &dir2.join("them"), "main.tex", |t| t.replace("First paragraph.", "First, theirs."));
        fs::write(&docs2[0], DOC.replace("First paragraph.", "First, mine.")).unwrap();
        assert!(matches!(sync(&docs2[0], &files_of(&docs2[0]), "", &who(), "the server", false, &a), Err(Problem::InTheWay { .. })));
        assert_eq!(Repository::open(dir2.join("here")).unwrap().state(), RepositoryState::Clean);
        assert!(clash(&docs2[0]).is_none());
    }

    #[test]
    fn a_picture_changed_on_both_sides_is_taken_whole() {
        let dir = scratch("git-clash-image", true);
        let url = server(&dir, &[("main.tex", DOC), ("figures/plot.png", "PNG\0base")]);
        let stop = AtomicBool::new(false);
        let a = access(&stop, &dir);
        let docs = clone(&url, &dir.join("here"), &a, &|_| {}).unwrap();
        let doc = &docs[0];
        their_change(&url, &dir.join("them"), "figures/plot.png", |_| "PNG\0theirs".into());
        fs::write(dir.join("here/figures/plot.png"), "PNG\0mine").unwrap();
        let files = vec![doc.clone(), dir.join("here/figures/plot.png")];
        assert!(matches!(sync(doc, &files, "", &who(), "the server", false, &a), Err(Problem::Clash { .. })));
        let c = clash(doc).unwrap();
        let f = &c.files[0];
        assert_eq!(f.path, "figures/plot.png");
        assert_eq!(f.theirs, Some(Side { text: None, size: 10 }));
        assert_eq!(fs::read(f.shown.as_ref().unwrap()).unwrap(), b"PNG\0theirs");
        assert_eq!(f.history[0].text, None);
        assert_eq!(fs::read(dir.join("here/figures/plot.png")).unwrap(), b"PNG\0mine");
        take(doc, "figures/plot.png", "theirs").unwrap();
        assert_eq!(fs::read(dir.join("here/figures/plot.png")).unwrap(), b"PNG\0theirs");
        take(doc, "figures/plot.png", "ours").unwrap();
        assert_eq!(fs::read(dir.join("here/figures/plot.png")).unwrap(), b"PNG\0mine");
        take(doc, "figures/plot.png", "theirs").unwrap();
        assert!(sync(doc, &files, "Merged the changes from the server", &who(), "the server", true, &a).unwrap().sent);
        let repo = Repository::open(dir.join("here")).unwrap();
        assert!(!repo.path().join(SHOWN).exists());
        let _ = fs::remove_dir_all(dir.join("check"));
        let check = Repository::clone(&url, dir.join("check")).unwrap();
        assert_eq!(fs::read(dir.join("check/figures/plot.png")).unwrap(), b"PNG\0theirs");
        assert_eq!(check.head().unwrap().peel_to_commit().unwrap().parent_count(), 2);
    }

    #[test]
    fn connect_sends_to_an_empty_repository_and_asks_before_one_with_files() {
        let dir = scratch("git-connect", true);
        let stop = AtomicBool::new(false);
        let home = dir.join("home");
        fs::create_dir_all(home.join("Documents/paper")).unwrap();
        let a = Access { typed: None, kept: &none, home: home.clone(), stop: &stop };
        let doc = home.join("Documents/paper/paper.tex");
        fs::write(&doc, DOC).unwrap();
        // Not in Documents itself.
        let loose = home.join("Documents/loose.tex");
        fs::write(&loose, DOC).unwrap();
        let empty = server(&dir.join("e"), &[]);
        assert!(matches!(connect(&loose, &empty, &files_of(&loose), "", &who(), "x", false, &dir.join("s"), &a), Err(Problem::NotHere { .. })));
        assert!(!home.join("Documents/.git").exists());
        // An empty repository gets the document.
        let done = connect(&doc, &empty, &files_of(&doc), "Started paper.tex", &who(), "x", false, &dir.join("s"), &a).unwrap();
        assert!(done.sent);
        let (text, message) = server_text(&empty, &dir.join("check"), "paper.tex");
        assert_eq!(text, DOC);
        assert_eq!(message, "Started paper.tex");
        let st = state(&doc, &files_of(&doc)).unwrap();
        assert_eq!(st.url.as_deref(), Some(empty.as_str()));
        assert!(!st.changed);
        // One with files: their names, and nothing made here.
        fs::create_dir_all(home.join("Documents/other")).unwrap();
        let doc2 = home.join("Documents/other/paper.tex");
        fs::write(&doc2, DOC).unwrap();
        let full = server(&dir.join("f"), &[("main.tex", DOC), ("refs.bib", "@misc{a,}\n")]);
        assert_eq!(connect(&doc2, &full, &files_of(&doc2), "", &who(), "x", false, &dir.join("s"), &a), Err(Problem::HasFiles { files: vec!["main.tex".into(), "refs.bib".into()] }));
        assert!(!home.join("Documents/other/.git").exists());
        assert!(!dir.join("s").exists());
        // Put beside them.
        let done = connect(&doc2, &full, &files_of(&doc2), "Added paper.tex", &who(), "x", true, &dir.join("s"), &a).unwrap();
        assert!(done.sent);
        assert!(home.join("Documents/other/main.tex").exists());
        let check = dir.join("check2");
        let (text, _) = server_text(&full, &check, "paper.tex");
        assert_eq!(text, DOC);
        assert!(check.join("main.tex").exists());
        // Unreachable: the folder is left as it was.
        fs::create_dir_all(home.join("Documents/third")).unwrap();
        let doc3 = home.join("Documents/third/paper.tex");
        fs::write(&doc3, DOC).unwrap();
        let gone = format!("file://{}", dir.join("missing.git").display());
        assert!(connect(&doc3, &gone, &files_of(&doc3), "", &who(), "x", true, &dir.join("s"), &a).is_err());
        assert!(!home.join("Documents/third/.git").exists());
    }

    #[test]
    fn head_text_and_who() {
        let dir = scratch("git-head", true);
        let url = server(&dir, &[("main.tex", DOC)]);
        let stop = AtomicBool::new(false);
        let docs = clone(&url, &dir.join("here"), &access(&stop, &dir), &|_| {}).unwrap();
        fs::write(&docs[0], "changed").unwrap();
        assert_eq!(head_text(&docs[0]).as_deref(), Some(DOC));
        assert_eq!(head_text(&dir.join("elsewhere.tex")), None);
        assert_eq!(who_for(&docs[0], Some(&who())), Some(who()));
    }

    // A Git server with a login on this Mac (scripts/git-server.ts, through
    // `git http-backend`), when Node and Git are here.
    struct Served {
        child: Child,
        url: String,
    }
    impl Drop for Served {
        fn drop(&mut self) {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
    fn http_server(root: &Path) -> Option<Served> {
        let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/git-server.ts");
        let mut child = Command::new("node").arg(&script).arg(root).arg("0").arg("student:right").stdout(Stdio::piped()).stderr(Stdio::inherit()).spawn().ok()?;
        let mut line = String::new();
        use std::io::BufRead;
        std::io::BufReader::new(child.stdout.take()?).read_line(&mut line).ok()?;
        let port = line.trim().strip_prefix("ready ")?.to_string();
        Some(Served { child, url: format!("http://127.0.0.1:{port}") })
    }

    #[test]
    fn a_server_with_a_login_asks_refuses_and_takes_the_right_one() {
        let dir = scratch("git-http", true);
        if Command::new("git").arg("--version").output().is_err() {
            eprintln!("skipped: no git for git http-backend");
            return;
        }
        let root = dir.join("served");
        fs::create_dir_all(&root).unwrap();
        server(&root, &[("main.tex", DOC)]);
        let Some(served) = http_server(&root) else {
            eprintln!("skipped: node couldn't start scripts/git-server.ts");
            return;
        };
        let url = format!("{}/server.git", served.url);
        let stop = AtomicBool::new(false);
        let a = access(&stop, &dir);
        assert_eq!(clone(&url, &dir.join("a"), &a, &|_| {}), Err(Problem::LoginNeeded { host: "127.0.0.1".into() }));
        assert!(!dir.join("a").exists());
        let wrong = Access { typed: Some(Login { user: "student".into(), secret: "wrong".into() }), ..access(&stop, &dir) };
        assert_eq!(clone(&url, &dir.join("a"), &wrong, &|_| {}), Err(Problem::LoginRefused { host: "127.0.0.1".into() }));
        let right = Access { typed: Some(Login { user: "student".into(), secret: "right".into() }), ..access(&stop, &dir) };
        let got = RefCell::new(None);
        let docs = clone(&url, &dir.join("a"), &right, &|g| *got.borrow_mut() = Some(g)).unwrap();
        assert!(got.borrow().is_some_and(|g| g.objects > 0 && g.objects <= g.total));
        // The kept login is used from then on: a change sent and looked for.
        let kept = |host: &str| (host == "127.0.0.1").then(|| Login { user: "student".into(), secret: "right".into() });
        let k = Access { typed: None, kept: &kept, home: dir.to_path_buf(), stop: &stop };
        fs::write(&docs[0], DOC.replace("First", "1st")).unwrap();
        assert!(sync(&docs[0], &files_of(&docs[0]), "Changed a paragraph", &who(), "the server", false, &k).unwrap().sent);
        let (text, _) = server_text(&format!("file://{}", root.join("server.git").display()), &dir.join("check"), "main.tex");
        assert!(text.contains("1st paragraph"));
        // A look without a login fails, and says why.
        assert_eq!(look(&docs[0], &files_of(&docs[0]), &a), Err(Problem::LoginNeeded { host: "127.0.0.1".into() }));
        // A server that isn't there.
        drop(served);
        assert!(matches!(look(&docs[0], &files_of(&docs[0]), &k), Err(Problem::Unreachable { .. })));
    }
}
