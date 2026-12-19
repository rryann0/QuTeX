//! Git sync's calls as the window makes them (v0.5 step 6), around git.rs:
//! a login typed in the card is kept in the Keychain once a server takes it,
//! each document's last sync is recorded in the settings, and the name for
//! the history comes from Settings' Sync pane or else Git's own settings.
//! Used by the app's commands (lib.rs) and by the dev server's helper
//! (examples/git_cli.rs), so both run the same code.

use crate::git::{self, Access, Clash, GitState, Got, Problem, Synced, Who};
use crate::github::{self, Code, Repo, User};
use crate::keychain::{self, Login};
use crate::settings;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};

/// Where things are: the settings folder, the home folder (for ~/.ssh and
/// the folders a repository is never made in), and a folder for scratch work.
pub struct Place {
    pub settings: PathBuf,
    pub home: PathBuf,
    pub scratch: PathBuf,
}

/// A document's place in Git, and when QuTeX last synced it.
#[derive(Serialize, Debug, Clone)]
pub struct DocGit {
    #[serde(flatten)]
    pub state: GitState,
    pub synced: Option<u64>,
}

/// Settings' Sync pane.
#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WhoAndLogins {
    /// As typed in Settings; empty: Git's own are used.
    pub name: String,
    pub email: String,
    /// Git's own (~/.gitconfig), shown in the fields when nothing is typed.
    pub git_name: Option<String>,
    pub git_email: Option<String>,
    pub logins: Vec<KeptLogin>,
    /// Signed in with GitHub (part c), and whether this copy can.
    pub github: Option<GithubShown>,
    pub github_ready: bool,
}

#[derive(Serialize, Debug, Clone)]
pub struct GithubShown {
    pub login: String,
    pub noreply: String,
}

#[derive(Serialize, Debug, Clone)]
pub struct KeptLogin {
    pub host: String,
    pub user: String,
}

static STOP: AtomicBool = AtomicBool::new(false);

// One Git call on a document at a time: otherwise the look every 5 minutes,
// a Sync and the state after a save could fetch into the same repository,
// or write its index, at once.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner())
}

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn paths(files: &[String]) -> Vec<PathBuf> {
    files.iter().map(PathBuf::from).collect()
}

// The sign-in's token is refreshed here when it's about to run out.
fn kept(host: &str) -> Option<Login> {
    github::kept(host)
}

fn access(p: &Place, typed: Option<Login>) -> Access<'static> {
    Access { typed, kept: &kept, home: p.home.clone(), stop: &STOP }
}

// A login typed in the card that the server took is kept for its host.
fn keep_if_taken<T>(p: &Place, url: &str, typed: Option<Login>, result: &Result<T, Problem>) {
    let Some(login) = typed else { return };
    if !matches!(result, Ok(_) | Err(Problem::Clash { .. } | Problem::InTheWay { .. } | Problem::HasFiles { .. })) {
        return;
    }
    let host = git::host_of(url);
    if host.is_empty() || keychain::keep(&host, &login).is_err() {
        return;
    }
    let _ = settings::change(&p.settings, |s| {
        if !s.git_logins.contains(&host) {
            s.git_logins.push(host.clone());
        }
    });
}

fn synced_now(p: &Place, path: &str) {
    let at = now();
    let _ = settings::change(&p.settings, |s| {
        s.git_synced.insert(path.to_string(), at);
    });
}

// Signed in with GitHub, the email is GitHub's private address (round 1's
// Settings, his pick), and the name, when none is typed or set in Git, the
// GitHub login.
fn who(p: &Place, doc: &Path) -> Result<Who, Problem> {
    let s = settings::load(&p.settings);
    if let Some(u) = &s.github {
        let name = Some(s.git_name.trim().to_string()).filter(|n| !n.is_empty()).or_else(|| git::who_for(doc, None).map(|w| w.name)).unwrap_or_else(|| u.login.clone());
        return Ok(Who { name, email: u.noreply() });
    }
    git::who_for(doc, Some(&Who { name: s.git_name, email: s.git_email })).ok_or(Problem::NoName)
}

pub fn state(p: &Place, path: &str, files: &[String]) -> Option<DocGit> {
    let _one = one_at_a_time();
    let state = git::state(Path::new(path), &paths(files))?;
    Some(DocGit { state, synced: settings::load(&p.settings).git_synced.get(path).copied() })
}

/// Looks for changes there with the logins kept; never asks for one.
pub fn look(p: &Place, path: &str, files: &[String]) -> Result<Option<DocGit>, Problem> {
    let _one = one_at_a_time();
    let state = git::look(Path::new(path), &paths(files), &access(p, None))?;
    Ok(state.map(|state| DocGit { state, synced: settings::load(&p.settings).git_synced.get(path).copied() }))
}

/// `resolved`: a merge waiting for picks has every version picked.
#[allow(clippy::too_many_arguments)]
pub fn sync(p: &Place, path: &str, files: &[String], message: &str, label: &str, resolved: bool, login: Option<Login>) -> Result<Synced, Problem> {
    let _one = one_at_a_time();
    let doc = Path::new(path);
    let url = git::state(doc, &[]).and_then(|s| s.url).unwrap_or_default();
    let who = who(p, doc)?;
    let result = git::sync(doc, &paths(files), message, &who, label, resolved, &access(p, login.clone()));
    keep_if_taken(p, &url, login, &result);
    if result.is_ok() {
        synced_now(p, path);
    }
    result
}

#[allow(clippy::too_many_arguments)]
pub fn connect(p: &Place, path: &str, url: &str, files: &[String], message: &str, label: &str, beside: bool, login: Option<Login>) -> Result<Synced, Problem> {
    let _one = one_at_a_time();
    let doc = Path::new(path);
    let who = who(p, doc)?;
    let scratch = p.scratch.join(format!("git-look-{}", std::process::id()));
    let result = git::connect(doc, url, &paths(files), message, &who, label, beside, &scratch, &access(p, login.clone()));
    keep_if_taken(p, url, login, &result);
    if result.is_ok() {
        synced_now(p, path);
    }
    result
}

/// The merge waiting for picks in the document's repository (part b).
pub fn clash(path: &str) -> Option<Clash> {
    let _one = one_at_a_time();
    git::clash(Path::new(path))
}

/// A picked version of a clashing text file; none deletes it.
pub fn write_file(path: &str, rel: &str, text: Option<&str>) -> Result<(), Problem> {
    let _one = one_at_a_time();
    git::write_file(Path::new(path), rel, text)
}

/// A clashing file taken whole from one side ("ours" or "theirs").
pub fn take(path: &str, rel: &str, side: &str) -> Result<(), Problem> {
    let _one = one_at_a_time();
    git::take(Path::new(path), rel, side)
}

/// The window's record of the versions picked so far.
pub fn keep_picks(path: &str, picks: &str) -> Result<(), Problem> {
    let _one = one_at_a_time();
    git::keep_picks(Path::new(path), picks)
}

/// Open from Git…: the documents found, each recorded as synced now.
pub fn clone(p: &Place, url: &str, into: &str, login: Option<Login>, got: &dyn Fn(Got)) -> Result<Vec<String>, Problem> {
    STOP.store(false, Ordering::SeqCst);
    let result = git::clone(url, Path::new(into), &access(p, login.clone()), got);
    keep_if_taken(p, url, login, &result);
    let docs: Vec<String> = result?.iter().map(|d| d.to_string_lossy().to_string()).collect();
    for d in &docs {
        synced_now(p, d);
    }
    Ok(docs)
}

/// Stop, while a project comes in.
pub fn stop() {
    STOP.store(true, Ordering::SeqCst);
}

pub fn who_and_logins(p: &Place) -> WhoAndLogins {
    let s = settings::load(&p.settings);
    let (git_name, git_email) = git::default_who();
    let logins = s.git_logins.iter().filter_map(|host| keychain::get(host).map(|l| KeptLogin { host: host.clone(), user: l.user })).collect();
    let github = s.github.as_ref().map(|u| GithubShown { login: u.login.clone(), noreply: u.noreply() });
    WhoAndLogins { name: s.git_name, email: s.git_email, git_name, git_email, logins, github, github_ready: github::available() }
}

// ---- GitHub (part c) ---------------------------------------------------------------

/// Sign in with GitHub: `show` gets the code to type on GitHub's page;
/// stop() ends the wait, and so does a newer sign-in (one cancelled and
/// started again before the first saw the stop).
pub fn github_sign_in(p: &Place, show: &dyn Fn(Code)) -> Result<User, Problem> {
    static NEWEST: AtomicU64 = AtomicU64::new(0);
    let mine = NEWEST.fetch_add(1, Ordering::SeqCst) + 1;
    STOP.store(false, Ordering::SeqCst);
    github::sign_in(&p.settings, &|| STOP.load(Ordering::SeqCst) || NEWEST.load(Ordering::SeqCst) != mine, show)
}

pub fn github_sign_out(p: &Place) -> Result<(), String> {
    github::sign_out(&p.settings)
}

pub fn github_repos() -> Result<Vec<Repo>, Problem> {
    github::repos()
}

/// Put on GitHub…: a new repository of the person's, then Sync with its
/// address. What would stop the sync before it sends (the folder, no name
/// for the history) is asked first, so nothing is made on GitHub for it.
#[allow(clippy::too_many_arguments)]
pub fn put_on_github(p: &Place, path: &str, name: &str, private: bool, files: &[String], message: &str, label: &str, typed: Option<Login>) -> Result<Synced, Problem> {
    let doc = Path::new(path);
    {
        let _one = one_at_a_time();
        git::can_connect(doc, &p.home)?;
        who(p, doc)?;
    }
    let login = settings::load(&p.settings).github.map(|u| u.login).ok_or_else(|| Problem::Other { message: "QuTeX isn’t signed in to GitHub.".into() })?;
    let repo = github::create(&login, name, private)?;
    connect(p, path, &repo.url, files, message, label, false, typed)
}

pub fn set_who(p: &Place, name: &str, email: &str) -> Result<(), String> {
    settings::change(&p.settings, |s| {
        s.git_name = name.trim().to_string();
        s.git_email = email.trim().to_string();
    })
}

pub fn forget(p: &Place, host: &str) -> Result<(), String> {
    keychain::forget(host)?;
    settings::change(&p.settings, |s| s.git_logins.retain(|h| h != host))
}

/// Where Open from Git… puts a project unless another folder is chosen.
pub fn documents_folder(p: &Place) -> String {
    p.home.join("Documents").to_string_lossy().to_string()
}
