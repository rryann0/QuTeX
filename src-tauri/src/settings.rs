//! The app's own settings, in `settings.json` in its folder
//! (`~/Library/Application Support/<app id>/`): whether autosave is on (File >
//! Autosave, decision of 2026-12-05), the layout each document was last
//! switched to with the toggle (Page or Three panes; docs/SPEC.md, "The main
//! window"), Settings' "Layout for documents", the documents opened last, for
//! the home screen's Recent (step 5), and whether the |ψ⟩ menu puts in a
//! state's or gate's symbol alone (v0.2 step 4), and the Python picked for
//! Bloch spheres and Qiskit code (v0.3 step 4), and which TeX compiles
//! (v0.4 step 2), and the windows open when it last quit (v0.4 step 4), and
//! where each document's PDF window was (v0.5 step 1), and whether the PDF
//! follows the cursor (v0.5 step 3), and which Python: the user's own or
//! QuTeX's own (v0.5 step 5), and for Git sync the name and email for the
//! history, the servers with a login in the Keychain and when each document
//! was last synced (v0.5 step 6).
//! Never in the `.tex`.

use crate::files;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

const FILE: &str = "settings.json";

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Settings {
    #[serde(default = "on")]
    pub autosave: bool,
    /// "page" or "panes", by the document's path.
    #[serde(default)]
    pub layouts: BTreeMap<String, String>,
    /// Settings' "Layout for documents": "document" (each opens as it was
    /// last switched), "page" or "panes".
    #[serde(default = "by_document")]
    pub layout_mode: String,
    /// The documents opened last, newest first.
    #[serde(default)]
    pub recent: Vec<Recent>,
    /// Settings' "Put in the symbol alone": the |ψ⟩ menu puts in |+⟩ or a
    /// gate's matrix instead of the definition.
    #[serde(default)]
    pub ket_symbols: bool,
    /// The Python picked in Settings for Bloch spheres and Qiskit code; none
    /// means QuTeX looks for one (python.rs).
    #[serde(default)]
    pub python: Option<String>,
    /// Settings' Python choice (v0.5 step 5): "auto" (the user's own Python
    /// with Qiskit, else QuTeX's own), "yours" or "own" (ownpython.rs,
    /// `CHOICES`).
    #[serde(default = "auto")]
    pub python_choice: String,
    /// Settings' "TeX": "auto" (the installed TeX, else Tectonic),
    /// "installed" or "tectonic" (compile.rs, `TEX_CHOICES`).
    #[serde(default = "auto")]
    pub tex: String,
    /// The windows open when QuTeX last quit, front first, opened again at
    /// its next start (windows.rs); emptied once they are.
    #[serde(default)]
    pub reopen: Vec<crate::windows::Kept>,
    /// The samples taken off the home screen with Remove from Recent; Settings'
    /// "Show the samples" brings them back.
    #[serde(default)]
    pub hidden_samples: Vec<String>,
    /// Page's PDF window's place and size, by the document's path (or
    /// `sample:<name>`), where it was when it last closed (v0.5 step 1).
    #[serde(default)]
    pub pdf_windows: BTreeMap<String, crate::windows::Rect>,
    /// The PDF header's Follow cursor, for every document (v0.5 step 3).
    #[serde(default = "on")]
    pub follow_cursor: bool,
    /// Settings' Sync pane: the name and email each sync is saved under;
    /// empty, Git's own (~/.gitconfig) are used (v0.5 step 6).
    #[serde(default)]
    pub git_name: String,
    #[serde(default)]
    pub git_email: String,
    /// The servers whose login is kept in the Keychain (keychain.rs), for
    /// Settings to list and forget.
    #[serde(default)]
    pub git_logins: Vec<String>,
    /// When QuTeX last synced each document, by its path. A document here
    /// is looked at for changes when it opens and every 5 minutes; one in a
    /// Git folder QuTeX hasn't synced goes online only when Sync is pressed.
    #[serde(default)]
    pub git_synced: BTreeMap<String, u64>,
    /// Signed in with GitHub (part c, github.rs): who, for Settings and the
    /// private email address. The token is in the Keychain.
    #[serde(default)]
    pub github: Option<crate::github::User>,
}

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
pub struct Recent {
    pub path: String,
    /// When it was last opened, in milliseconds since 1970.
    pub opened: u64,
}

/// How many documents Recent keeps.
pub const RECENT_KEPT: usize = 20;

pub const LAYOUT_MODES: [&str; 3] = ["document", "page", "panes"];

const fn on() -> bool {
    true
}

fn by_document() -> String {
    LAYOUT_MODES[0].into()
}

fn auto() -> String {
    "auto".into()
}

impl Default for Settings {
    fn default() -> Self {
        Self { autosave: on(), layouts: BTreeMap::new(), layout_mode: by_document(), recent: Vec::new(), ket_symbols: false, python: None, python_choice: auto(), tex: auto(), reopen: Vec::new(), hidden_samples: Vec::new(), pdf_windows: BTreeMap::new(), follow_cursor: on(), git_name: String::new(), git_email: String::new(), git_logins: Vec::new(), git_synced: BTreeMap::new(), github: None }
    }
}

impl Settings {
    /// Puts `path` first in Recent.
    pub fn remember(&mut self, path: &str, now: u64) {
        self.recent.retain(|r| r.path != path);
        self.recent.insert(0, Recent { path: path.into(), opened: now });
        self.recent.truncate(RECENT_KEPT);
    }

    /// Takes `path` off Recent (its layout is kept, for when it is opened
    /// again).
    pub fn forget(&mut self, path: &str) {
        self.recent.retain(|r| r.path != path);
    }

    /// The document at `from` was renamed to `to`: Recent, its layout and
    /// its PDF window's place follow it.
    pub fn moved(&mut self, from: &str, to: &str) {
        for r in self.recent.iter_mut().filter(|r| r.path == from) {
            r.path = to.into();
        }
        if let Some(layout) = self.layouts.remove(from) {
            self.layouts.insert(to.into(), layout);
        }
        if let Some(frame) = self.pdf_windows.remove(from) {
            self.pdf_windows.insert(to.into(), frame);
        }
        if let Some(at) = self.git_synced.remove(from) {
            self.git_synced.insert(to.into(), at);
        }
    }
}

/// The settings saved in `dir`, or the defaults when there are none.
pub fn load(dir: &Path) -> Settings {
    fs::read_to_string(dir.join(FILE))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save(dir: &Path, settings: &Settings) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("Couldn’t save the settings: {e}."))?;
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    files::write_tex(&dir.join(FILE), &(json + "\n")).map(|_| ())
}

/// Changes one setting, keeping the others.
pub fn change(dir: &Path, f: impl FnOnce(&mut Settings)) -> Result<(), String> {
    let mut settings = load(dir);
    f(&mut settings);
    save(dir, &settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Not made here: saving makes it. Deleted when the test ends.
    fn dir(name: &str) -> crate::scratch::Scratch {
        crate::scratch::scratch(&format!("settings-{name}"), false)
    }

    #[test]
    fn autosave_is_on_until_turned_off() {
        let dir = dir("autosave");
        assert!(load(&dir).autosave);
        change(&dir, |s| s.autosave = false).unwrap();
        assert!(!load(&dir).autosave);
        fs::write(dir.join(FILE), "{}").unwrap();
        assert!(load(&dir).autosave);
    }

    #[test]
    fn follow_cursor_is_on_until_turned_off() {
        let dir = dir("follow");
        assert!(load(&dir).follow_cursor);
        change(&dir, |s| s.follow_cursor = false).unwrap();
        assert!(!load(&dir).follow_cursor);
        assert!(load(&dir).autosave);
        // Settings saved before step 3 still load, with it on.
        fs::write(dir.join(FILE), "{\"autosave\": false}").unwrap();
        assert!(load(&dir).follow_cursor);
    }

    #[test]
    fn changing_one_setting_keeps_the_others() {
        let dir = dir("layouts");
        change(&dir, |s| {
            s.layouts.insert("/a/paper.tex".into(), "panes".into());
        })
        .unwrap();
        change(&dir, |s| s.autosave = false).unwrap();
        let s = load(&dir);
        assert!(!s.autosave);
        assert_eq!(s.layouts.get("/a/paper.tex").map(String::as_str), Some("panes"));
        // Settings saved by step 3, before layouts were kept, still load.
        fs::write(dir.join(FILE), "{\"autosave\": false}").unwrap();
        assert_eq!(load(&dir), Settings { autosave: false, ..Settings::default() });
        assert_eq!(load(&dir).layout_mode, "document");
        assert!(!load(&dir).ket_symbols);
        change(&dir, |s| s.ket_symbols = true).unwrap();
        assert!(load(&dir).ket_symbols);
        assert!(!load(&dir).autosave);
        assert_eq!(load(&dir).python, None);
        change(&dir, |s| s.python = Some("/a/env/bin/python".into())).unwrap();
        assert_eq!(load(&dir).python.as_deref(), Some("/a/env/bin/python"));
        assert!(load(&dir).ket_symbols);
    }

    #[test]
    fn the_windows_open_at_quit_are_kept() {
        use crate::windows::{Kept, Rect};
        let dir = dir("reopen");
        assert!(load(&dir).reopen.is_empty());
        let frame = Rect { x: 26.0, y: 59.0, width: 1280.0, height: 820.0 };
        let kept = vec![
            Kept { key: Some("/a/paper.tex".into()), frame, pdf: Some(Rect { x: 700.0, y: 33.0, width: 720.0, height: 840.0 }) },
            Kept { key: None, frame, pdf: None },
        ];
        change(&dir, |s| s.reopen = kept.clone()).unwrap();
        assert_eq!(load(&dir).reopen, kept);
        // A window kept without a PDF window.
        fs::write(dir.join(FILE), r#"{"reopen": [{"key": "sample:grover-sample.tex", "frame": {"x": 0, "y": 33, "width": 1280, "height": 820}}]}"#).unwrap();
        assert_eq!(load(&dir).reopen[0].pdf, None);
    }

    #[test]
    fn recent_follows_a_rename_and_forgets() {
        let mut s = Settings::default();
        s.remember("/a/one.tex", 1);
        s.remember("/a/two.tex", 2);
        s.layouts.insert("/a/one.tex".into(), "panes".into());
        s.moved("/a/one.tex", "/a/first.tex");
        assert_eq!(s.recent.iter().map(|r| r.path.as_str()).collect::<Vec<_>>(), ["/a/two.tex", "/a/first.tex"]);
        assert_eq!(s.layouts.get("/a/first.tex").map(String::as_str), Some("panes"));
        assert!(!s.layouts.contains_key("/a/one.tex"));
        s.forget("/a/two.tex");
        assert_eq!(s.recent.len(), 1);
    }

    // v0.5 step 1: each document's PDF window keeps its place, follows a
    // rename, and settings from before it still load.
    #[test]
    fn a_pdf_windows_place_is_kept_by_document() {
        use crate::windows::Rect;
        let dir = dir("pdf-windows");
        let frame = Rect { x: 760.0, y: 40.0, width: 640.0, height: 860.0 };
        change(&dir, |s| {
            s.pdf_windows.insert("/a/paper.tex".into(), frame);
        })
        .unwrap();
        assert_eq!(load(&dir).pdf_windows.get("/a/paper.tex"), Some(&frame));
        let mut s = load(&dir);
        s.moved("/a/paper.tex", "/a/final.tex");
        assert_eq!(s.pdf_windows.get("/a/final.tex"), Some(&frame));
        assert!(!s.pdf_windows.contains_key("/a/paper.tex"));
        fs::write(dir.join(FILE), "{\"autosave\": true}").unwrap();
        assert!(load(&dir).pdf_windows.is_empty());
    }

    #[test]
    fn recent_keeps_the_newest_first_once_each() {
        let mut s = Settings::default();
        for i in 0..25 {
            s.remember(&format!("/a/{i}.tex"), i);
        }
        assert_eq!(s.recent.len(), RECENT_KEPT);
        assert_eq!(s.recent[0].path, "/a/24.tex");
        s.remember("/a/10.tex", 99);
        assert_eq!(s.recent[0], Recent { path: "/a/10.tex".into(), opened: 99 });
        assert_eq!(s.recent.iter().filter(|r| r.path == "/a/10.tex").count(), 1);
        assert_eq!(s.recent.len(), RECENT_KEPT);
    }
}
