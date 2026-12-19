//! Sign in with GitHub (v0.5 step 6, part c; his pick of 2026-12-15), the
//! person's repositories, and Put on GitHub.
//!
//! The sign-in is GitHub's device flow: QuTeX asks GitHub for a code, the
//! person types it on GitHub's page in their browser, and QuTeX asks until
//! GitHub hands over a token for the `repo` scope. The token is kept in the
//! Keychain as the login for github.com (keychain.rs), so Sync, Open from
//! Git… and the 5-minute look use it as they use any kept login. GitHub's
//! OAuth apps registered from 2027-01-05 get only tokens that last 8 hours,
//! with a refresh token for 6 months (GitHub's docs, read 2026-12-17); the
//! refresh token is kept beside it, and `kept` gets a new token when the old
//! one is about to run out. The device flow refreshes without the app's
//! secret, which QuTeX doesn't have.
//!
//! GitHub is reached through macOS's own curl, as QuTeX's own Python is
//! (ownpython.rs), its settings fed on stdin so no token shows in the list of
//! running programs.
//!
//! With `QUTEX_GITHUB` set to an address, that server stands in for both
//! github.com and api.github.com (its API under /api): the checks and the
//! trials by script use scripts/git-server.ts --github, never GitHub.

use crate::git::{self, Problem};
use crate::keychain::{self, Login};
use crate::settings;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;

/// QuTeX's OAuth app on GitHub, registered under his account (docs/DECISIONS.md,
/// 2026-12-17). The Client ID is public: it ships inside every copy. Without
/// one, the sign-in and Put on GitHub stay hidden, and GitHub syncs with a
/// token typed in the login card.
const CLIENT_ID: Option<&str> = Some("Ov23li2w3QegVULVFHlS");
/// The stand-in server's (scripts/git-server.ts --github).
const CHECK_CLIENT: &str = "qutex-check";
/// Private repositories too (his pick, 2026-12-15).
const SCOPE: &str = "repo";
/// A token this close to running out is refreshed first.
const EARLY_MS: u64 = 5 * 60_000;

struct Ends {
    web: String,
    api: String,
}

fn stand_in() -> Option<String> {
    std::env::var("QUTEX_GITHUB").ok().filter(|b| !b.is_empty()).map(|b| b.trim_end_matches('/').to_string())
}

fn ends() -> Ends {
    match stand_in() {
        Some(b) => Ends { api: format!("{b}/api"), web: b },
        None => Ends { web: "https://github.com".into(), api: "https://api.github.com".into() },
    }
}

fn client_id() -> Option<&'static str> {
    if stand_in().is_some() { Some(CHECK_CLIENT) } else { CLIENT_ID }
}

/// Whether this copy can sign in with GitHub.
pub fn available() -> bool {
    client_id().is_some()
}

/// The Git server whose login is the sign-in's token: github.com.
pub fn host() -> String {
    git::host_of(&ends().web)
}

fn refresh_key(host: &str) -> String {
    format!("{host} refresh")
}

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Who is signed in.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct User {
    pub login: String,
    pub id: u64,
}

impl User {
    /// GitHub's private address for commits, so the person's own email stays
    /// out of a project's history.
    pub fn noreply(&self) -> String {
        format!("{}+{}@users.noreply.github.com", self.id, self.login)
    }
}

/// The code to type on GitHub's page, and the page.
#[derive(Serialize, Clone, Debug)]
pub struct Code {
    pub code: String,
    pub page: String,
}

/// One of the person's repositories.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Repo {
    /// owner/name
    pub name: String,
    pub private: bool,
    /// When it last changed, as GitHub writes it (2026-12-17T09:30:00Z).
    pub updated: String,
    /// Its Git address.
    pub url: String,
}

fn repo_of(v: &Value) -> Option<Repo> {
    Some(Repo {
        name: v["full_name"].as_str()?.to_string(),
        private: v["private"].as_bool().unwrap_or(false),
        updated: v["pushed_at"].as_str().or(v["updated_at"].as_str()).unwrap_or("").to_string(),
        url: v["clone_url"].as_str()?.to_string(),
    })
}

// ---- Asking GitHub, through curl ---------------------------------------------------

/// A string as curl's config file quotes it.
fn quoted(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Form fields, as an HTML form sends them.
fn form(fields: &[(&str, &str)]) -> String {
    let enc = |s: &str| {
        s.bytes()
            .map(|b| match b {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
                b' ' => "+".into(),
                b => format!("%{b:02X}"),
            })
            .collect::<String>()
    };
    fields.iter().map(|(k, v)| format!("{}={}", enc(k), enc(v))).collect::<Vec<_>>().join("&")
}

enum Body<'a> {
    None,
    Form(&'a [(&'a str, &'a str)]),
    Json(&'a Value),
}

struct Answer {
    status: u16,
    body: Value,
}

/// curl's settings for one request: GitHub's sign-in pages answer JSON when
/// asked to, and its API wants a User-Agent and a version.
fn config(method: &str, url: &str, token: Option<&str>, body: &Body) -> String {
    let mut c = vec![format!("url = {}", quoted(url)), format!("request = {method}")];
    let api = url.starts_with(&ends().api);
    c.push(format!("header = {}", quoted(if api { "Accept: application/vnd.github+json" } else { "Accept: application/json" })));
    c.push(format!("header = {}", quoted("User-Agent: QuTeX")));
    if api {
        c.push(format!("header = {}", quoted("X-GitHub-Api-Version: 2022-11-28")));
    }
    if let Some(t) = token {
        c.push(format!("header = {}", quoted(&format!("Authorization: Bearer {t}"))));
    }
    match body {
        Body::None => {}
        Body::Form(f) => c.push(format!("data = {}", quoted(&form(f)))),
        Body::Json(v) => {
            c.push(format!("header = {}", quoted("Content-Type: application/json")));
            c.push(format!("data-binary = {}", quoted(&v.to_string())));
        }
    }
    c.push("connect-timeout = 15".into());
    c.push("max-time = 30".into());
    c.push(format!("write-out = {}", quoted("\n%{http_code}")));
    c.join("\n") + "\n"
}

fn ask(method: &str, url: &str, token: Option<&str>, body: Body) -> Result<Answer, Problem> {
    let host = git::host_of(url);
    let mut child = Command::new("/usr/bin/curl")
        .args(["--silent", "--show-error", "--config", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| Problem::Other { message: format!("curl couldn’t start: {e}") })?;
    child.stdin.take().map(|mut i| i.write_all(config(method, url, token, &body).as_bytes())).transpose().map_err(|e| Problem::Other { message: e.to_string() })?;
    let out = child.wait_with_output().map_err(|e| Problem::Other { message: e.to_string() })?;
    match out.status.code() {
        Some(0) => {}
        Some(6) | Some(7) | Some(28) | Some(35) => {
            let why = if out.status.code() == Some(28) { "it didn’t answer in time" } else { "there is no internet connection, or it couldn’t be reached" };
            return Err(Problem::Unreachable { host, why: why.into() });
        }
        code => return Err(Problem::Other { message: format!("GitHub couldn’t be asked: {}", String::from_utf8_lossy(&out.stderr).trim().trim_start_matches("curl: ").to_string() + &code.map(|c| format!(" (curl {c})")).unwrap_or_default()) }),
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let (body, status) = text.rsplit_once('\n').unwrap_or(("", &text));
    Ok(Answer { status: status.trim().parse().unwrap_or(0), body: serde_json::from_str(body).unwrap_or(Value::Null) })
}

// What GitHub said was wrong, for a refusal with no better words.
fn said(a: &Answer) -> String {
    a.body["error_description"].as_str().or(a.body["message"].as_str()).map(str::to_string).unwrap_or_else(|| format!("HTTP {}", a.status))
}

// ---- Tokens ------------------------------------------------------------------------------

#[derive(Debug, PartialEq)]
struct Tokens {
    access: String,
    refresh: Option<String>,
    /// When the access token runs out, in ms since 1970; none: it doesn't.
    until: Option<u64>,
}

fn tokens_of(v: &Value, at: u64) -> Option<Tokens> {
    Some(Tokens {
        access: v["access_token"].as_str().filter(|t| !t.is_empty())?.to_string(),
        refresh: v["refresh_token"].as_str().filter(|t| !t.is_empty()).map(str::to_string),
        until: v["expires_in"].as_u64().map(|s| at + s * 1000),
    })
}

fn keep(login: &str, t: &Tokens) -> Result<(), Problem> {
    let host = host();
    keychain::keep(&host, &Login { user: login.into(), secret: t.access.clone() }).map_err(|message| Problem::Other { message })?;
    match (&t.refresh, t.until) {
        (Some(r), Some(until)) => keychain::keep(&refresh_key(&host), &Login { user: until.to_string(), secret: r.clone() }).map_err(|message| Problem::Other { message }),
        _ => keychain::forget(&refresh_key(&host)).map_err(|message| Problem::Other { message }),
    }
}

/// The login kept for `host`, its token refreshed first when it is the
/// sign-in's and about to run out. Git's logins (gitapp.rs) come from here.
pub fn kept(host: &str) -> Option<Login> {
    let login = keychain::get(host)?;
    if host != self::host() {
        return Some(login);
    }
    let Some(r) = keychain::get(&refresh_key(host)) else { return Some(login) };
    if now() + EARLY_MS < r.user.parse::<u64>().unwrap_or(0) {
        return Some(login);
    }
    let Some(id) = client_id() else { return Some(login) };
    let at = now();
    let fresh = ask("POST", &format!("{}/login/oauth/access_token", ends().web), None, Body::Form(&[("client_id", id), ("grant_type", "refresh_token"), ("refresh_token", &r.secret)]))
        .ok()
        .and_then(|a| tokens_of(&a.body, at));
    match fresh {
        Some(t) if keep(&login.user, &t).is_ok() => Some(Login { user: login.user, secret: t.access }),
        // Refused (6 months unused), or another window refreshed it first:
        // whatever is kept now.
        _ => keychain::get(host),
    }
}

fn token() -> Result<String, Problem> {
    kept(&host()).map(|l| l.secret).ok_or_else(|| Problem::Other { message: "QuTeX isn’t signed in to GitHub. Sign in again from Settings’ Sync pane.".into() })
}

// An API call's answer, or what went wrong in words.
fn api(method: &str, path: &str, body: Body) -> Result<Answer, Problem> {
    let a = ask(method, &format!("{}{path}", ends().api), Some(&token()?), body)?;
    if a.status == 401 {
        return Err(Problem::Other { message: "GitHub no longer takes QuTeX’s sign-in. Sign in again from Settings’ Sync pane.".into() });
    }
    Ok(a)
}

// ---- Signing in and out ------------------------------------------------------------------

fn wait(seconds: u64, stop: &dyn Fn() -> bool) -> Result<(), Problem> {
    for _ in 0..seconds * 10 {
        if stop() {
            return Err(Problem::Stopped);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Ok(())
}

/// Signs in by the device flow: `show` gets the code to type on GitHub's
/// page; then GitHub is asked, as often as it allows, until the person has
/// typed it and said yes, or said no, or the code ran out (15 minutes), or
/// `stop` says so. The token is kept, and who signed in is recorded.
pub fn sign_in(settings_dir: &Path, stop: &dyn Fn() -> bool, show: &dyn Fn(Code)) -> Result<User, Problem> {
    let id = client_id().ok_or_else(|| Problem::Other { message: "This copy of QuTeX can’t sign in with GitHub yet.".into() })?;
    let e = ends();
    let a = ask("POST", &format!("{}/login/device/code", e.web), None, Body::Form(&[("client_id", id), ("scope", SCOPE)]))?;
    let (Some(device), Some(code), Some(page)) = (a.body["device_code"].as_str(), a.body["user_code"].as_str(), a.body["verification_uri"].as_str()) else {
        return Err(Problem::Other { message: format!("GitHub didn’t start the sign-in: {}.", said(&a)) });
    };
    let mut every = a.body["interval"].as_u64().unwrap_or(5).max(1);
    let until = now() + a.body["expires_in"].as_u64().unwrap_or(900) * 1000;
    show(Code { code: code.into(), page: page.into() });
    let tokens = loop {
        wait(every, stop)?;
        if now() > until {
            return Err(Problem::Other { message: "The code ran out before it was typed on GitHub. Sign in again for a new one.".into() });
        }
        let at = now();
        let a = ask("POST", &format!("{}/login/oauth/access_token", e.web), None, Body::Form(&[("client_id", id), ("device_code", device), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code")]))?;
        match a.body["error"].as_str() {
            None => break tokens_of(&a.body, at).ok_or_else(|| Problem::Other { message: format!("GitHub’s answer had no token: {}.", said(&a)) })?,
            Some("authorization_pending") => {}
            // GitHub asks for 5 seconds more between asks, and says the new wait.
            Some("slow_down") => every = a.body["interval"].as_u64().unwrap_or(every + 5),
            Some("expired_token") => return Err(Problem::Other { message: "The code ran out before it was typed on GitHub. Sign in again for a new one.".into() }),
            Some("access_denied") => return Err(Problem::Other { message: "GitHub’s page was told not to let QuTeX in, so QuTeX isn’t signed in.".into() }),
            Some("device_flow_disabled") => return Err(Problem::Other { message: "QuTeX’s sign-in is switched off at GitHub (its OAuth app’s device flow).".into() }),
            Some(_) => return Err(Problem::Other { message: format!("GitHub didn’t sign QuTeX in: {}.", said(&a)) }),
        }
    };
    let me = ask("GET", &format!("{}/user", e.api), Some(&tokens.access), Body::None)?;
    let (Some(login), Some(uid)) = (me.body["login"].as_str(), me.body["id"].as_u64()) else {
        return Err(Problem::Other { message: format!("GitHub didn’t say who signed in: {}.", said(&me)) });
    };
    let user = User { login: login.into(), id: uid };
    keep(&user.login, &tokens)?;
    let host = host();
    settings::change(settings_dir, |s| {
        s.github = Some(user.clone());
        // The sign-in is github.com's login now, shown in its own place.
        s.git_logins.retain(|h| h != &host);
    })
    .map_err(|message| Problem::Other { message })?;
    Ok(user)
}

/// Forgets the sign-in on this Mac. (GitHub lists QuTeX under the person's
/// Applications until they revoke it there: that needs the app's secret.)
pub fn sign_out(settings_dir: &Path) -> Result<(), String> {
    let host = host();
    keychain::forget(&host)?;
    keychain::forget(&refresh_key(&host))?;
    settings::change(settings_dir, |s| s.github = None)
}

// ---- Repositories ------------------------------------------------------------------------

/// The person's repositories, the most recently changed first: their own,
/// those they work on, and their organizations'. GitHub gives a hundred at a
/// time.
pub fn repos() -> Result<Vec<Repo>, Problem> {
    let mut found: Vec<Repo> = Vec::new();
    for page in 1.. {
        let a = api("GET", &format!("/user/repos?per_page=100&sort=pushed&page={page}"), Body::None)?;
        if a.status != 200 {
            return Err(Problem::Other { message: format!("GitHub didn’t list the repositories: {}.", said(&a)) });
        }
        let all = a.body.as_array().map(Vec::as_slice).unwrap_or_default();
        // One pushed to meanwhile moves the rest along, so it can come twice.
        for r in all.iter().filter_map(repo_of) {
            if !found.iter().any(|f| f.url == r.url) {
                found.push(r);
            }
        }
        if all.len() < 100 {
            break;
        }
    }
    Ok(found)
}

/// A new repository of the person's, with nothing in it. One of that name
/// already there and still empty (a Put on GitHub that made it, then
/// couldn't send) is used as it is.
pub fn create(login: &str, name: &str, private: bool) -> Result<Repo, Problem> {
    let a = api("POST", "/user/repos", Body::Json(&json!({ "name": name, "private": private, "auto_init": false })))?;
    if a.status == 201 {
        return repo_of(&a.body).ok_or_else(|| Problem::Other { message: "GitHub made the repository but didn’t say its address.".into() });
    }
    if a.status == 422 {
        let there = api("GET", &format!("/repos/{login}/{name}"), Body::None)?;
        if there.status == 200 {
            if there.body["size"].as_u64() == Some(0)
                && let Some(r) = repo_of(&there.body)
            {
                return Ok(r);
            }
            return Err(Problem::Other { message: format!("{login}/{name} is already on GitHub. Pick another name.") });
        }
    }
    Err(Problem::Other { message: format!("GitHub didn’t make the repository: {}.", said(&a)) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn curl_settings_quote_what_they_carry() {
        assert_eq!(quoted(r#"a "b" \c"#), r#""a \"b\" \\c""#);
        assert_eq!(quoted("one\ntwo"), "\"one\\ntwo\"");
        assert_eq!(form(&[("client_id", "Ov23li.x"), ("scope", "repo user"), ("t", "a&b=c/é")]), "client_id=Ov23li.x&scope=repo+user&t=a%26b%3Dc%2F%C3%A9");
        let c = config("POST", "https://api.github.com/user/repos", Some("tok\"en"), &Body::Json(&json!({ "name": "a\"b" })));
        assert!(c.contains("header = \"Authorization: Bearer tok\\\"en\""));
        assert!(c.contains("header = \"X-GitHub-Api-Version: 2022-11-28\""));
        assert!(c.contains(r#"data-binary = "{\"name\":\"a\\\"b\"}""#));
        assert!(config("POST", "https://github.com/login/device/code", None, &Body::None).contains("Accept: application/json\""));
    }

    #[test]
    fn tokens_that_run_out_and_tokens_that_dont() {
        let t = tokens_of(&json!({ "access_token": "a", "refresh_token": "r", "expires_in": 28800, "refresh_token_expires_in": 15897600 }), 1000).unwrap();
        assert_eq!(t, Tokens { access: "a".into(), refresh: Some("r".into()), until: Some(1000 + 28_800_000) });
        assert_eq!(tokens_of(&json!({ "access_token": "a", "scope": "repo" }), 0).unwrap(), Tokens { access: "a".into(), refresh: None, until: None });
        assert_eq!(tokens_of(&json!({ "error": "authorization_pending" }), 0), None);
    }

    #[test]
    fn a_repository_as_github_lists_it() {
        let r = repo_of(&json!({ "full_name": "a-student/thesis", "private": true, "pushed_at": "2026-12-16T10:00:00Z", "updated_at": "2026-12-01T10:00:00Z", "clone_url": "https://github.com/a-student/thesis.git" })).unwrap();
        assert_eq!(r, Repo { name: "a-student/thesis".into(), private: true, updated: "2026-12-16T10:00:00Z".into(), url: "https://github.com/a-student/thesis.git".into() });
        assert_eq!(User { login: "a-student".into(), id: 12345678 }.noreply(), "12345678+a-student@users.noreply.github.com");
    }
}
