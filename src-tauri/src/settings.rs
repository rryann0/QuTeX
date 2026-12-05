//! The app's own settings, in `settings.json` in its folder
//! (`~/Library/Application Support/<app id>/`). For now, whether autosave is
//! on (File > Autosave, decision of 2026-12-05).

use crate::files;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

const FILE: &str = "settings.json";

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Settings {
    #[serde(default = "on")]
    pub autosave: bool,
}

const fn on() -> bool {
    true
}

impl Default for Settings {
    fn default() -> Self {
        Self { autosave: on() }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn autosave_is_on_until_turned_off() {
        let dir = std::env::temp_dir().join(format!("qutex-settings-test-{}", std::process::id()));
        assert!(load(&dir).autosave);
        save(&dir, &Settings { autosave: false }).unwrap();
        assert!(!load(&dir).autosave);
        fs::write(dir.join(FILE), "{}").unwrap();
        assert!(load(&dir).autosave);
    }
}
