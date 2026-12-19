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
    let fail = |e: std::io::Error| format!("Couldn’t open {}: {e}.", name(path));
    let mut f = File::open(path).map_err(fail)?;
    let stamp = stamp_of(&f.metadata().map_err(fail)?);
    let mut bytes = Vec::new();
    f.read_to_end(&mut bytes).map_err(fail)?;
    let text = String::from_utf8(bytes).map_err(|_| {
        format!(
            "{} isn’t saved as UTF-8 text, so it can’t be opened here. \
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
    let fail = |e: std::io::Error| format!("Couldn’t save {}: {e}.", name(path));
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
        Err(e) => Err(format!("Couldn’t look at {}: {e}.", name(path))),
    }
}

/// Makes a new, empty `.tex` file, with the folders it is in. Refused when
/// there is a file already, so none is written over.
pub fn make_tex(path: &Path) -> Result<(), String> {
    let fail = |e: std::io::Error| {
        if e.kind() == ErrorKind::AlreadyExists {
            return format!("{} is there already.", name(path));
        }
        format!("Couldn’t make {}: {e}.", name(path))
    };
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(fail)?;
    }
    let mut f = File::options().write(true).create_new(true).open(path).map_err(fail)?;
    f.write_all(b"\n").map_err(fail)
}

/// A document near a chapter: one of them may bring it in.
#[derive(serde::Serialize)]
pub struct Near {
    pub path: String,
    pub text: String,
}

const NEAR_FILES: usize = 200; // .tex files looked at in a folder
const NEAR_BYTES: u64 = 4_000_000; // a longer one isn't a paper's main file

/// The whole documents (`.tex` files with a `\begin{document}`) in the folder
/// of the file at `path` and the two above it, the nearest first. Not in the
/// home folder or one above it, unless the file is right there, nor above a
/// Git project's own folder.
pub fn documents_near(path: &Path, home: Option<&Path>) -> Vec<Near> {
    let mut found = Vec::new();
    for (up, folder) in path.ancestors().skip(1).take(3).enumerate() {
        if up > 0 && (folder.parent().is_none() || home.is_some_and(|h| h.starts_with(folder))) {
            break;
        }
        let mut files: Vec<PathBuf> = fs::read_dir(folder)
            .into_iter()
            .flatten()
            .filter_map(|e| Some(e.ok()?.path()))
            .filter(|p| p != path && p.extension().is_some_and(|x| x == "tex"))
            .take(NEAR_FILES)
            .collect();
        files.sort();
        for p in files {
            if !fs::metadata(&p).is_ok_and(|m| m.is_file() && m.len() < NEAR_BYTES) {
                continue;
            }
            let Ok(text) = fs::read_to_string(&p) else { continue };
            if text.contains("\\begin{document}") {
                found.push(Near { path: p.display().to_string(), text });
            }
        }
        if folder.join(".git").exists() {
            break;
        }
    }
    found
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

    // A fresh folder for each test, deleted when it ends.
    fn scratch() -> crate::scratch::Scratch {
        crate::scratch::scratch("test", true)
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
        assert!(err.contains("latin1.tex isn’t saved as UTF-8"), "{err}");
    }

    #[test]
    fn makes_a_new_file_and_its_folder_but_never_over_one() {
        let dir = scratch();
        let p = dir.join("sections/new.tex");
        make_tex(&p).unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"\n");
        fs::write(&p, "words").unwrap();
        assert_eq!(make_tex(&p).unwrap_err(), "new.tex is there already.");
        assert_eq!(fs::read(&p).unwrap(), b"words");
    }

    #[test]
    fn finds_the_documents_near_a_chapter() {
        let dir = scratch();
        let whole = "\\documentclass{book}\n\\begin{document}\n\\end{document}\n";
        fs::create_dir_all(dir.join("book/parts/one")).unwrap();
        for (p, text) in [("main.tex", whole), ("book/book.tex", whole), ("book/notes.tex", "words"), ("book/parts/one/a.tex", "words"), ("book/parts/one/b.tex", whole)] {
            fs::write(dir.join(p), text).unwrap();
        }
        let names = |home: Option<&Path>| -> Vec<String> {
            documents_near(&dir.join("book/parts/one/a.tex"), home)
                .iter()
                .map(|n| name(Path::new(&n.path)))
                .collect()
        };
        assert_eq!(names(None), ["b.tex", "book.tex"]);
        // Not in the home folder, nor above a Git project's folder.
        assert_eq!(names(Some(&dir.join("book"))), ["b.tex"]);
        fs::create_dir(dir.join("book/parts/.git")).unwrap();
        assert_eq!(names(None), ["b.tex"]);
    }

    #[test]
    fn says_which_file_is_missing() {
        let err = read_tex(Path::new("/no/such/folder/paper.tex")).err().unwrap();
        assert!(err.starts_with("Couldn’t open paper.tex"), "{err}");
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
        assert!(err.starts_with("Couldn’t save paper.tex"), "{err}");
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
