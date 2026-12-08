//! The app's own settings, in `settings.json` in its folder
//! (`~/Library/Application Support/<app id>/`): whether autosave is on (File >
//! Autosave, decision of 2026-12-05), the layout each document was last
//! switched to with the toggle (Page or Three panes; docs/SPEC.md, "The main
//! window"), Settings' "Layout for documents", the documents opened last, for
//! the home screen's Recent (step 5), and whether the |ψ⟩ menu puts in a
//! state's or gate's symbol alone (v0.2 step 4), and the Python picked for
//! Bloch spheres and Qiskit code (v0.3 step 4), and which TeX compiles
//! (v0.4 step 2). Never in the `.tex`.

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
    /// Settings' "TeX": "auto" (the installed TeX, else Tectonic),
    /// "installed" or "tectonic" (compile.rs, `TEX_CHOICES`).
    #[serde(default = "auto")]
    pub tex: String,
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
        Self { autosave: on(), layouts: BTreeMap::new(), layout_mode: by_document(), recent: Vec::new(), ket_symbols: false, python: None, tex: auto() }
    }
}

impl Settings {
    /// Puts `path` first in Recent.
    pub fn remember(&mut self, path: &str, now: u64) {
        self.recent.retain(|r| r.path != path);
        self.recent.insert(0, Recent { path: path.into(), opened: now });
        self.recent.truncate(RECENT_KEPT);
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
    fs::create_dir_all(dir).map_err(|e| format!("Couldn't save the settings: {e}."))?;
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
