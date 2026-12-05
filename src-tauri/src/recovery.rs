//! Recovery copies (docs/SPEC.md, "Files"). With autosave off, or when a save
//! fails, the app keeps the unsaved text of a document in its own folder
//! (`~/Library/Application Support/<app id>/recovery/`) and offers it back the
//! next time the app starts or the file is opened. One JSON file per
//! document, named after it.

use crate::files;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Recovery {
    /// The document's path.
    pub path: String,
    /// When the copy was made, in milliseconds since 1970.
    pub saved: u64,
    /// A hash of the file's text the unsaved changes were made on, so the
    /// app can tell whether the file has changed since.
    pub base: String,
    /// The document's unsaved text.
    pub text: String,
}

// The copy's file: the document's name and a hash of its whole path, so two
// paper.tex files in different folders keep apart.
fn file_for(dir: &Path, path: &str) -> PathBuf {
    let stem = Path::new(path)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    // FNV-1a, which gives the same hash in every Rust version (std's doesn't).
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in path.bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    dir.join(format!("{stem}-{h:016x}.json"))
}

/// Keeps `text` as the unsaved text of the document at `path`, replacing any
/// copy kept before.
pub fn keep(dir: &Path, path: &str, base: &str, text: &str) -> Result<(), String> {
    let fail = |e: String| format!("Couldn't keep a recovery copy: {e}");
    fs::create_dir_all(dir).map_err(|e| fail(e.to_string()))?;
    let saved = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX));
    let copy = Recovery { path: path.into(), saved, base: base.into(), text: text.into() };
    let json = serde_json::to_string(&copy).map_err(|e| fail(e.to_string()))?;
    files::write_tex(&file_for(dir, path), &json).map(|_| ())
}

/// Removes the copy kept for `path`, if there is one.
pub fn discard(dir: &Path, path: &str) -> Result<(), String> {
    match fs::remove_file(file_for(dir, path)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Couldn't remove a recovery copy: {e}.")),
    }
}

/// Every copy kept, newest first. A copy that can't be read is left out.
pub fn list(dir: &Path) -> Vec<Recovery> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut all: Vec<Recovery> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .filter_map(|p| fs::read_to_string(p).ok())
        .filter_map(|s| serde_json::from_str(&s).ok())
        .collect();
    all.sort_by_key(|r| std::cmp::Reverse(r.saved));
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn scratch() -> PathBuf {
        static N: AtomicUsize = AtomicUsize::new(0);
        std::env::temp_dir().join(format!(
            "qutex-recovery-test-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::SeqCst)
        ))
    }

    #[test]
    fn keeps_lists_and_discards() {
        let dir = scratch(); // made by keep()
        keep(&dir, "/a/paper.tex", "h1", "one").unwrap();
        keep(&dir, "/b/paper.tex", "h2", "two").unwrap();
        keep(&dir, "/a/paper.tex", "h1", "one, later").unwrap(); // replaces the first
        let all = list(&dir);
        assert_eq!(all.len(), 2);
        let a = all.iter().find(|r| r.path == "/a/paper.tex").unwrap();
        assert_eq!((a.base.as_str(), a.text.as_str()), ("h1", "one, later"));
        discard(&dir, "/a/paper.tex").unwrap();
        discard(&dir, "/a/paper.tex").unwrap(); // already gone: no error
        let left: Vec<String> = list(&dir).into_iter().map(|r| r.path).collect();
        assert_eq!(left, vec!["/b/paper.tex".to_string()]);
    }

    #[test]
    fn newest_first_and_skips_what_it_cant_read() {
        let dir = scratch();
        keep(&dir, "/x.tex", "", "x").unwrap();
        fs::write(dir.join("broken.json"), "{ not json").unwrap();
        let mut newer = list(&dir).remove(0);
        newer.path = "/y.tex".into();
        newer.saved += 1000;
        fs::write(file_for(&dir, "/y.tex"), serde_json::to_string(&newer).unwrap()).unwrap();
        let paths: Vec<String> = list(&dir).into_iter().map(|r| r.path).collect();
        assert_eq!(paths, vec!["/y.tex".to_string(), "/x.tex".to_string()]);
    }

    #[test]
    fn nothing_kept_yet() {
        assert!(list(&scratch()).is_empty());
    }
}
