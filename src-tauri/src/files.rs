//! Reading and writing `.tex` files, byte for byte.
//!
//! A file is read as UTF-8 or not at all: the app opens only UTF-8 files and
//! gives other encodings a message instead of a guess (docs/SPEC.md, "Files").
//! Writing goes to a temporary file in the same folder, which then replaces
//! the document in one step, so a crash mid-save never leaves half a file.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// The file's text, exactly as stored (a byte order mark stays as U+FEFF).
pub fn read_tex(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("Couldn't open {}: {e}.", name(path)))?;
    String::from_utf8(bytes).map_err(|_| {
        format!(
            "{} isn't saved as UTF-8 text, so it can't be opened here. \
             Save it as UTF-8 in another editor, then open it again.",
            name(path)
        )
    })
}

/// Writes `contents` to `path`, replacing the file in one step and keeping
/// its permissions.
pub fn write_tex(path: &Path, contents: &str) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("Couldn't save {}: {e}.", name(path));
    let temp = temp_path(path);
    let result = (|| {
        let mut f = fs::File::create(&temp)?;
        f.write_all(contents.as_bytes())?;
        f.sync_all()?;
        if let Ok(meta) = fs::metadata(path) {
            fs::set_permissions(&temp, meta.permissions())?;
        }
        fs::rename(&temp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result.map_err(fail)
}

fn name(path: &Path) -> String {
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
        assert_eq!(read_tex(&p).unwrap().as_bytes(), bytes);
    }

    #[test]
    fn refuses_other_encodings() {
        let dir = scratch();
        let p = dir.join("latin1.tex");
        fs::write(&p, b"Schr\xf6dinger").unwrap(); // ö in Latin-1
        let err = read_tex(&p).unwrap_err();
        assert!(err.contains("latin1.tex isn't saved as UTF-8"), "{err}");
    }

    #[test]
    fn says_which_file_is_missing() {
        let err = read_tex(Path::new("/no/such/folder/paper.tex")).unwrap_err();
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
}
