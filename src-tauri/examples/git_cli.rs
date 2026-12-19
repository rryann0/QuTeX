//! Git sync for the dev server (scripts/dev-git.ts): the app's own calls
//! (src/gitapp.rs), one per run, so the checks in a browser run the same Git
//! code the app does. Examples aren't bundled with the app.
//!
//! The first line on stdin is the call, as JSON: {"call": "sync", ...}; a
//! later line "stop" stops a clone. Each line out is JSON: {"got": …} while a
//! clone comes in, then {"ok": …} or {"problem": …}. The settings, home and
//! scratch folders come from QUTEX_GIT_SETTINGS, QUTEX_GIT_HOME and
//! QUTEX_GIT_SCRATCH; QUTEX_KEYCHAIN names the keychain file for logins, and
//! QUTEX_GITHUB the server that stands in for GitHub.

use qutex_lib::gitapp::{self, Place};
use qutex_lib::keychain::Login;
use serde_json::{Value, json};
use std::io::{BufRead, Write};
use std::path::PathBuf;

fn say(v: Value) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{v}");
    let _ = out.flush();
}

fn done<T: serde::Serialize, P: serde::Serialize>(r: Result<T, P>) {
    match r {
        Ok(v) => say(json!({ "ok": v })),
        Err(p) => say(json!({ "problem": p })),
    }
}

fn main() {
    let env = |name: &str| PathBuf::from(std::env::var_os(name).unwrap_or_else(|| panic!("{name} isn't set")));
    let place = Place { settings: env("QUTEX_GIT_SETTINGS"), home: env("QUTEX_GIT_HOME"), scratch: env("QUTEX_GIT_SCRATCH") };
    let mut first = String::new();
    std::io::stdin().read_line(&mut first).expect("the call, on stdin");
    let req: Value = serde_json::from_str(&first).expect("the call, as JSON");
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            if line.trim() == "stop" {
                gitapp::stop();
            }
        }
    });
    let s = |k: &str| req[k].as_str().unwrap_or("").to_string();
    let files: Vec<String> = req["files"].as_array().map(|a| a.iter().filter_map(|f| f.as_str().map(str::to_string)).collect()).unwrap_or_default();
    let login: Option<Login> = serde_json::from_value(req["login"].clone()).ok();
    match req["call"].as_str().unwrap_or("") {
        "state" => done::<_, ()>(Ok(gitapp::state(&place, &s("path"), &files))),
        "look" => done(gitapp::look(&place, &s("path"), &files)),
        "head-text" => done::<_, ()>(Ok(qutex_lib::git::head_text(std::path::Path::new(&s("path"))))),
        "sync" => done(gitapp::sync(&place, &s("path"), &files, &s("message"), &s("label"), req["resolved"].as_bool().unwrap_or(false), login)),
        "clash" => done::<_, ()>(Ok(gitapp::clash(&s("path")))),
        "write-file" => done(gitapp::write_file(&s("path"), &s("rel"), req["text"].as_str())),
        "take" => done(gitapp::take(&s("path"), &s("rel"), &s("side"))),
        "keep-picks" => done(gitapp::keep_picks(&s("path"), &s("picks"))),
        "connect" => done(gitapp::connect(&place, &s("path"), &s("url"), &files, &s("message"), &s("label"), req["beside"].as_bool().unwrap_or(false), login)),
        "clone" => done(gitapp::clone(&place, &s("url"), &s("into"), login, &|g| say(json!({ "got": g })))),
        "settings" => done::<_, ()>(Ok(gitapp::who_and_logins(&place))),
        "set-who" => done(gitapp::set_who(&place, &s("name"), &s("email"))),
        "forget" => done(gitapp::forget(&place, &s("host"))),
        "documents-folder" => done::<_, ()>(Ok(gitapp::documents_folder(&place))),
        // GitHub (part c), against the stand-in QUTEX_GITHUB names. The code
        // to type comes out as a "got" line, as a clone's progress does.
        "github-sign-in" => done(gitapp::github_sign_in(&place, &|c| say(json!({ "got": c })))),
        "github-sign-out" => done(gitapp::github_sign_out(&place)),
        "github-repos" => done(gitapp::github_repos()),
        "github-put" => done(gitapp::put_on_github(&place, &s("path"), &s("name"), req["private"].as_bool().unwrap_or(true), &files, &s("message"), &s("label"), login)),
        other => say(json!({ "problem": { "kind": "other", "message": format!("No such call: {other}") } })),
    }
}
