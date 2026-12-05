//! Reading and writing `.tex` files, byte for byte.
//!
//! A file is read as UTF-8 or not at all: the app opens only UTF-8 files and
//! gives other encodings a message instead of a guess (docs/SPEC.md, "Files").
//! Writing goes to a temporary file in the same folder, which then replaces
//! the document in one step, so a crash mid-save never leaves half a file.
//!
//! Reading and writing also give the file's stamp: when it was last changed,
//! its size and its file number. The app looks at the stamp every second, and
//! a stamp it didn't write means another app changed the file.

use std::fs::{self, File, Metadata};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

/// A file's text and its stamp, taken from the same open file.
#[derive(serde::Serialize)]
pub struct Opened {
    pub text: String,
    pub stamp: String,
}

/// The file's text, exactly as stored (a byte order mark stays as U+FEFF).
pub fn read_tex(path: &Path) -> Result<Opened, String> {
    let fail = |e: std::io::Error| format!("Couldn't open {}: {e}.", name(path));
    let mut f = File::open(path).map_err(fail)?;
    let stamp = stamp_of(&f.metadata().map_err(fail)?);
    let mut bytes = Vec::new();
    f.read_to_end(&mut bytes).map_err(fail)?;
    let text = String::from_utf8(bytes).map_err(|_| {
        format!(
            "{} isn't saved as UTF-8 text, so it can't be opened here. \
             Save it as UTF-8 in another editor, then open it again.",
            name(path)
        )
    })?;
    Ok(Opened { text, stamp })
}

/// Writes `contents` to `path`, replacing the file in one step and keeping
/// its permissions. Gives the stamp of the file written.
pub fn write_tex(path: &Path, contents: &str) -> Result<String, String> {
    write_bytes(path, contents.as_bytes())
}

/// The same for any file: the PDF placed next to the document, say.
pub fn write_bytes(path: &Path, contents: &[u8]) -> Result<String, String> {
    let fail = |e: std::io::Error| format!("Couldn't save {}: {e}.", name(path));
    let temp = temp_path(path);
    let result = (|| {
        let mut f = File::create(&temp)?;
        f.write_all(contents)?;
        f.sync_all()?;
        if let Ok(meta) = fs::metadata(path) {
            fs::set_permissions(&temp, meta.permissions())?;
        }
        // Renaming keeps the time and the file number, so this is the stamp
        // the saved file has.
        let stamp = stamp_of(&f.metadata()?);
        fs::rename(&temp, path)?;
        Ok(stamp)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result.map_err(fail)
}

/// The file's stamp now, or `None` when there is no file at `path`.
pub fn stamp(path: &Path) -> Result<Option<String>, String> {
    match fs::metadata(path) {
        Ok(meta) => Ok(Some(stamp_of(&meta))),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Couldn't look at {}: {e}.", name(path))),
    }
}

fn stamp_of(meta: &Metadata) -> String {
    let changed = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_nanos());
    #[cfg(unix)]
    let number = std::os::unix::fs::MetadataExt::ino(meta);
    #[cfg(not(unix))]
    let number = 0;
    format!("{changed}:{}:{number}", meta.len())
}

pub fn name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string())
}

// A hidden file next to the document, so the rename stays on one disk.
fn temp_path(path: &Path) -> PathBuf {
    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    dir.join(format!(".{}.saving-{}", name(path), std::process::id()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    // A fresh folder under the system's temporary folder for each test.
    fn scratch() -> PathBuf {
        static N: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "qutex-test-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::SeqCst)
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn reads_utf8_exactly() {
        let dir = scratch();
        let p = dir.join("a.tex");
        let bytes = "\u{feff}\\section{Schrödinger}\r\n\ttext  \n".as_bytes();
        fs::write(&p, bytes).unwrap();
        assert_eq!(read_tex(&p).unwrap().text.as_bytes(), bytes);
    }

    #[test]
    fn refuses_other_encodings() {
        let dir = scratch();
        let p = dir.join("latin1.tex");
        fs::write(&p, b"Schr\xf6dinger").unwrap(); // ö in Latin-1
        let err = read_tex(&p).err().unwrap();
        assert!(err.contains("latin1.tex isn't saved as UTF-8"), "{err}");
    }

    #[test]
    fn says_which_file_is_missing() {
        let err = read_tex(Path::new("/no/such/folder/paper.tex")).err().unwrap();
        assert!(err.starts_with("Couldn't open paper.tex"), "{err}");
    }

    #[test]
    fn writes_exact_bytes_and_replaces_the_file() {
        let dir = scratch();
        let p = dir.join("b.tex");
        fs::write(&p, "old").unwrap();
        let text = "\u{feff}a\r\nb\n\tc";
        write_tex(&p, text).unwrap();
        assert_eq!(fs::read(&p).unwrap(), text.as_bytes());
        // No temporary file is left behind.
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn keeps_the_file_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir = scratch();
        let p = dir.join("c.tex");
        fs::write(&p, "x").unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(0o640)).unwrap();
        write_tex(&p, "y").unwrap();
        assert_eq!(fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o640);
    }

    #[test]
    fn reports_a_failed_save() {
        let err = write_tex(Path::new("/no/such/folder/paper.tex"), "x").unwrap_err();
        assert!(err.starts_with("Couldn't save paper.tex"), "{err}");
    }

    #[test]
    fn a_save_gives_the_stamp_the_file_then_has() {
        let dir = scratch();
        let p = dir.join("d.tex");
        let written = write_tex(&p, "one").unwrap();
        assert_eq!(stamp(&p).unwrap().as_deref(), Some(written.as_str()));
        assert_eq!(read_tex(&p).unwrap().stamp, written);
    }

    #[test]
    fn another_save_changes_the_stamp() {
        let dir = scratch();
        let p = dir.join("e.tex");
        let first = write_tex(&p, "one").unwrap();
        // Another app saving the same length of text, as editors do: a new
        // file renamed over this one.
        let other = dir.join("other.tmp");
        fs::write(&other, "two").unwrap();
        fs::rename(&other, &p).unwrap();
        assert_ne!(stamp(&p).unwrap().unwrap(), first);
    }

    #[test]
    fn no_stamp_without_a_file() {
        assert_eq!(stamp(Path::new("/no/such/folder/paper.tex")).unwrap(), None);
    }
}
