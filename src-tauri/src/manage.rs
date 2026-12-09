//! The home screen's Recent menu (v0.4 step 4's follow-up, his picks of
//! 2026-12-08): Show in Finder, Rename…, Duplicate and Move to Trash… for a
//! document. Renaming takes the PDF Compile put beside it along; Move to
//! Trash takes it when the person says so.

use crate::files;
use std::fs;
use std::path::{Path, PathBuf};

/// The PDF Compile puts beside a document: its name, with .pdf.
pub fn pdf_beside(tex: &Path) -> PathBuf {
    tex.with_extension("pdf")
}

/// The same file under two names (a name changed only in its capitals, on
/// a Mac's disk, which doesn't tell them apart).
fn same_file(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (fs::metadata(a), fs::metadata(b)) {
        (Ok(x), Ok(y)) => x.dev() == y.dev() && x.ino() == y.ino(),
        _ => false,
    }
}

/// Where the document at `tex` goes when renamed to `name`, in its folder,
/// with .tex added when the name has none. Says why when it can't.
pub fn rename_target(tex: &Path, name: &str) -> Result<PathBuf, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("A name can’t be empty.".into());
    }
    if let Some(c) = name.chars().find(|c| *c == '/' || *c == ':') {
        return Err(format!("A name can’t have a {c} in it."));
    }
    if name.starts_with('.') {
        return Err("A name can’t start with a dot: Finder would hide the file.".into());
    }
    let name = if name.to_lowercase().ends_with(".tex") { name.to_string() } else { format!("{name}.tex") };
    let to = tex.with_file_name(&name);
    if to != tex && to.exists() && !same_file(tex, &to) {
        return Err(format!("There’s already a file called {name} in that folder. Pick another name."));
    }
    Ok(to)
}

/// Renames the document, and the PDF beside it when there is one and its new
/// name is free. Its new path.
pub fn rename(tex: &Path, name: &str) -> Result<PathBuf, String> {
    let to = rename_target(tex, name)?;
    if to == tex {
        return Ok(to);
    }
    fs::rename(tex, &to).map_err(|e| format!("Couldn’t rename {}: {e}.", files::name(tex)))?;
    let (pdf, next) = (pdf_beside(tex), pdf_beside(&to));
    if pdf.is_file() && (!next.exists() || same_file(&pdf, &next)) {
        let _ = fs::rename(pdf, next);
    }
    Ok(to)
}

/// "paper copy.tex", or "paper copy 2.tex" and on: the first name free in
/// the document's folder, as Finder names a duplicate.
pub fn copy_name(tex: &Path) -> PathBuf {
    let stem = tex.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    (1..)
        .map(|n| tex.with_file_name(if n == 1 { format!("{stem} copy.tex") } else { format!("{stem} copy {n}.tex") }))
        .find(|p| !p.exists())
        .unwrap_or_else(|| tex.to_path_buf())
}

/// A copy of the document beside it (not its PDF). The copy's path.
pub fn duplicate(tex: &Path) -> Result<PathBuf, String> {
    let to = copy_name(tex);
    fs::copy(tex, &to).map_err(|e| format!("Couldn’t duplicate {}: {e}.", files::name(tex)))?;
    Ok(to)
}

/// Moves a file to the Trash, as Finder does: it can be taken back out
/// there.
#[cfg(target_os = "macos")]
pub fn trash(path: &Path) -> Result<(), String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|e| format!("Couldn’t move {} to the Trash: {}", files::name(path), e.localizedDescription()))
}

#[cfg(not(target_os = "macos"))]
pub fn trash(path: &Path) -> Result<(), String> {
    Err(format!("Couldn’t move {} to the Trash: QuTeX does that only on a Mac so far.", files::name(path)))
}

/// Shows the file selected in a Finder window.
pub fn reveal(path: &Path) -> Result<(), String> {
    let done = std::process::Command::new("/usr/bin/open").arg("-R").arg(path).status();
    match done {
        Ok(s) if s.success() => Ok(()),
        _ => Err(format!("Finder couldn’t show {}.", files::name(path))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rename_keeps_the_folder_and_takes_the_pdf_along() {
        let dir = crate::scratch::scratch("manage-rename", true);
        let tex = dir.join("paper.tex");
        fs::write(&tex, "x").unwrap();
        fs::write(dir.join("paper.pdf"), "pdf").unwrap();
        fs::write(dir.join("taken.tex"), "y").unwrap();
        // .tex is added; the PDF follows.
        let to = rename(&tex, " notes ").unwrap();
        assert_eq!(to, dir.join("notes.tex"));
        assert!(!tex.exists() && to.is_file());
        assert_eq!(fs::read_to_string(dir.join("notes.pdf")).unwrap(), "pdf");
        // A name in use, or one Finder can't take, is refused with why.
        assert!(rename(&to, "taken.tex").unwrap_err().contains("already a file called taken.tex"));
        assert!(rename(&to, "a/b").unwrap_err().contains("can’t have a /"));
        assert!(rename(&to, "a:b").unwrap_err().contains("can’t have a :"));
        assert!(rename(&to, ".hidden").unwrap_err().contains("dot"));
        assert!(rename(&to, "  ").unwrap_err().contains("empty"));
        // Only its capitals changed: the same file, renamed.
        let upper = rename(&to, "Notes.tex").unwrap();
        assert_eq!(upper.file_name().unwrap(), "Notes.tex");
        assert!(fs::read_dir(&dir).unwrap().any(|e| e.unwrap().file_name() == "Notes.tex"));
        // Its own name: nothing to do.
        assert_eq!(rename(&upper, "Notes.tex").unwrap(), upper);
        // A PDF already at the new name is left alone, and so is the old one.
        fs::write(dir.join("other.pdf"), "other").unwrap();
        let other = rename(&upper, "other").unwrap();
        assert_eq!(fs::read_to_string(dir.join("other.pdf")).unwrap(), "other");
        assert_eq!(fs::read_to_string(dir.join("Notes.pdf")).unwrap(), "pdf");
        assert!(other.is_file());
    }

    #[test]
    fn a_duplicate_is_named_as_finder_names_one() {
        let dir = crate::scratch::scratch("manage-duplicate", true);
        let tex = dir.join("paper.tex");
        fs::write(&tex, "text").unwrap();
        fs::write(dir.join("paper.pdf"), "pdf").unwrap();
        let first = duplicate(&tex).unwrap();
        assert_eq!(first, dir.join("paper copy.tex"));
        assert_eq!(fs::read_to_string(&first).unwrap(), "text");
        assert!(!dir.join("paper copy.pdf").exists());
        assert_eq!(duplicate(&tex).unwrap(), dir.join("paper copy 2.tex"));
        assert_eq!(duplicate(&tex).unwrap(), dir.join("paper copy 3.tex"));
    }
}
