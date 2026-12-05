//! The app's own settings, in `settings.json` in its folder
//! (`~/Library/Application Support/<app id>/`): whether autosave is on (File >
//! Autosave, decision of 2026-12-05), and the layout each document was last
//! switched to with the toggle (Page or Three panes; docs/SPEC.md, "The main
//! window"). Never in the `.tex`.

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
}

const fn on() -> bool {
    true
}

impl Default for Settings {
    fn default() -> Self {
        Self { autosave: on(), layouts: BTreeMap::new() }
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

    fn dir(name: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("qutex-settings-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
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
        assert_eq!(load(&dir), Settings { autosave: false, layouts: BTreeMap::new() });
    }
}
