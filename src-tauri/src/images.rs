//! Image figures' files (docs/SPEC.md, "Figure").
//!
//! Reading: the image a figure names, found the way pdfLaTeX finds it: in
//! the document's folder, then in the folders `\graphicspath` names, trying
//! `.pdf`, `.png`, `.jpg` and `.jpeg` when the name has no extension, then in
//! TeX's own tree (`kpsewhich`, for `example-image` and the like).
//!
//! Copying in: a picked, dropped or pasted image goes into `figures/` beside
//! the document, under the name the page gives (tidied there, his pick of
//! 2026-12-06), with `-2`, `-3` … when another file has it, or the very same
//! file used again. HEIC, TIFF, GIF, BMP and WebP become a PNG through
//! macOS's own `sips`. A picked file already inside the document's folder is
//! used where it is.

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

use crate::files;

/// The kinds pdfLaTeX puts in a paper as they are.
const AS_IS: [&str; 4] = ["pdf", "png", "jpg", "jpeg"];
/// The extensions tried, in graphicx's order for pdfTeX, when a name has none.
const TRIED: [&str; 8] = ["pdf", "png", "jpg", "jpeg", "PDF", "PNG", "JPG", "JPEG"];
/// The kinds `sips` turns into a PNG.
const CONVERTED: [&str; 7] = ["heic", "heif", "tif", "tiff", "gif", "bmp", "webp"];
/// Larger than any figure should be; a file this big is refused, not read.
const MAX_BYTES: u64 = 64 * 1024 * 1024;
const SIPS: &str = "/usr/bin/sips";

pub const MISSING: &str = "missing";

fn ext_of(path: &Path) -> Option<String> {
    path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase())
}

fn read_limited(path: &Path) -> Result<Vec<u8>, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Couldn’t read {}: {e}.", files::name(path)))?;
    if meta.len() > MAX_BYTES {
        return Err(format!("{} is over 64 MB, too big for a figure.", files::name(path)));
    }
    fs::read(path).map_err(|e| format!("Couldn’t read {}: {e}.", files::name(path)))
}

/// The file `name` stands for in `base`: itself when it has an image's
/// extension, else the first of TRIED that is there.
fn find_in(base: &Path, name: &str) -> Option<PathBuf> {
    let p = base.join(name);
    if ext_of(&p).is_some_and(|e| AS_IS.contains(&e.as_str())) {
        return p.is_file().then_some(p);
    }
    TRIED.iter().map(|e| PathBuf::from(format!("{}.{e}", p.display()))).find(|c| c.is_file())
}

/// TeX's own copy of `name` (as `kpsewhich` finds it from the document's folder).
fn find_in_tex(folder: &Path, name: &str) -> Option<PathBuf> {
    let kpsewhich = crate::compile::find("kpsewhich")?;
    let names: Vec<String> = if Path::new(name).extension().is_some() {
        vec![name.to_string()]
    } else {
        TRIED[..4].iter().map(|e| format!("{name}.{e}")).collect()
    };
    for n in names {
        let out = Command::new(&kpsewhich).arg(&n).current_dir(folder).output().ok()?;
        let found = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if out.status.success() && !found.is_empty() {
            let p = PathBuf::from(found);
            let p = if p.is_absolute() { p } else { folder.join(p) };
            if ext_of(&p).is_some_and(|e| AS_IS.contains(&e.as_str())) && p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

/// The bytes of the image `path` (as `\includegraphics` names it) for the
/// document at `doc`, with `search` the `\graphicspath` folders. `MISSING`
/// when there is none.
pub fn read(doc: &Path, path: &str, search: &[String]) -> Result<Vec<u8>, String> {
    let folder = doc.parent().ok_or(MISSING)?;
    let mut bases = vec![folder.to_path_buf()];
    bases.extend(search.iter().map(|s| folder.join(s)));
    let found = bases.iter().find_map(|b| find_in(b, path)).or_else(|| find_in_tex(folder, path));
    match found {
        Some(p) => read_limited(&p),
        None => Err(MISSING.into()),
    }
}

/// Where an image comes from: a file on disk, or bytes (pasted, or dropped
/// in a plain browser) with the extension their kind has.
pub enum Source<'a> {
    File(&'a Path),
    Bytes(&'a [u8], &'a str),
}

/// `path` relative to `folder`, with `/`, when it is inside it.
fn inside(folder: &Path, path: &Path) -> Option<String> {
    let folder = folder.canonicalize().ok()?;
    let path = path.canonicalize().ok()?;
    let rest = path.strip_prefix(&folder).ok()?;
    let parts: Vec<String> = rest
        .components()
        .map(|c| match c {
            Component::Normal(s) => s.to_str().map(str::to_string),
            _ => None,
        })
        .collect::<Option<_>>()?;
    (!parts.is_empty()).then(|| parts.join("/"))
}

fn tidy(stem: &str) -> bool {
    !stem.is_empty() && stem.len() <= 120 && stem.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// A PNG of `input` made by `sips`, in `work`.
fn convert(input: &Path, work: &Path) -> Result<Vec<u8>, String> {
    let out = work.join(format!(".qutex-converting-{}.png", std::process::id()));
    let result = Command::new(SIPS)
        .args(["-s", "format", "png"])
        .arg(input)
        .arg("--out")
        .arg(&out)
        .output()
        .map_err(|e| format!("Couldn’t start macOS’s sips to convert the image: {e}."));
    let bytes = match result {
        Ok(r) if r.status.success() && out.is_file() => fs::read(&out).map_err(|e| e.to_string()),
        Ok(r) => Err(format!(
            "macOS couldn’t make {} into a PNG: {}",
            files::name(input),
            String::from_utf8_lossy(&r.stderr).trim().lines().last().unwrap_or("sips stopped without saying why.")
        )),
        Err(e) => Err(e),
    };
    let _ = fs::remove_file(&out);
    bytes
}

/// What putting an image in did: the path as `\includegraphics` names it,
/// and whether that file was already there (the very same image in
/// `figures/`, or a file in the document's folder used where it is), so
/// nothing was written.
#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Imported {
    pub path: String,
    pub existing: bool,
}

fn imported(path: String, existing: bool) -> Result<Imported, String> {
    Ok(Imported { path, existing })
}

/// Copies an image into `figures/` beside the document at `doc`, as
/// `figures/<stem>.<ext>` (`<stem>-1`, `-2` … when `numbered`, as a pasted
/// image is named).
pub fn import(doc: &Path, source: Source, stem: &str, ext: &str, numbered: bool) -> Result<Imported, String> {
    let folder = doc.parent().ok_or("The document has no folder.")?;
    if !tidy(stem) || !AS_IS.contains(&ext) {
        return Err(format!("Not a name for a figure’s file: {stem}.{ext}"));
    }
    let source_ext = match &source {
        Source::File(p) => ext_of(p).unwrap_or_default(),
        Source::Bytes(_, e) => e.to_ascii_lowercase(),
    };
    let converting = CONVERTED.contains(&source_ext.as_str());
    if !converting && !AS_IS.contains(&source_ext.as_str()) {
        return Err(format!("QuTeX can’t put a .{source_ext} file in a figure."));
    }
    if let Source::File(p) = &source
        && !converting
        && let Some(rel) = inside(folder, p)
    {
        return imported(rel, true);
    }
    let figures = folder.join("figures");
    fs::create_dir_all(&figures).map_err(|e| format!("Couldn’t make the figures folder: {e}."))?;
    let bytes = match (&source, converting) {
        (Source::File(p), false) => read_limited(p)?,
        (Source::File(p), true) => convert(p, &figures)?,
        (Source::Bytes(b, _), false) => b.to_vec(),
        (Source::Bytes(b, e), true) => {
            let input = figures.join(format!(".qutex-pasted-{}.{e}", std::process::id()));
            fs::write(&input, b).map_err(|e| format!("Couldn’t keep the pasted image: {e}."))?;
            let made = convert(&input, &figures);
            let _ = fs::remove_file(&input);
            made?
        }
    };
    if bytes.len() as u64 > MAX_BYTES {
        return Err("The image is over 64 MB, too big for a figure.".into());
    }
    let first = if numbered { 1 } else { 0 };
    for n in first..10_000 {
        let name = if n == 0 { format!("{stem}.{ext}") } else if n == 1 && !numbered { continue } else { format!("{stem}-{n}.{ext}") };
        let path = figures.join(&name);
        match fs::read(&path) {
            Ok(there) if there == bytes => return imported(format!("figures/{name}"), true),
            Ok(_) => continue,
            Err(_) if path.exists() => continue,
            Err(_) => {
                files::write_bytes(&path, &bytes)?;
                return imported(format!("figures/{name}"), false);
            }
        }
    }
    Err("Too many images with that name in figures/.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch() -> crate::scratch::Scratch {
        crate::scratch::scratch("images", true)
    }

    // A real PNG: TeX Live's mwe example image, when TeX is installed.
    fn png() -> Option<Vec<u8>> {
        let p = Command::new(crate::compile::find("kpsewhich")?).arg("example-image-a.png").output().ok()?;
        fs::read(String::from_utf8_lossy(&p.stdout).trim()).ok()
    }

    #[test]
    fn reads_beside_the_document_trying_extensions() {
        let dir = scratch();
        let doc = dir.join("paper.tex");
        fs::create_dir_all(dir.join("figures")).unwrap();
        fs::write(dir.join("figures/plot.png"), b"png").unwrap();
        assert_eq!(read(&doc, "figures/plot.png", &[]).unwrap(), b"png");
        assert_eq!(read(&doc, "figures/plot", &[]).unwrap(), b"png");
        fs::write(dir.join("figures/plot.pdf"), b"pdf").unwrap();
        assert_eq!(read(&doc, "figures/plot", &[]).unwrap(), b"pdf", "pdf comes first, as in pdfTeX");
        assert_eq!(read(&doc, "figures/none.png", &[]).unwrap_err(), MISSING);
    }

    #[test]
    fn reads_outside_the_folder_and_through_graphicspath() {
        let dir = scratch();
        fs::create_dir_all(dir.join("paper")).unwrap();
        fs::create_dir_all(dir.join("art/plots")).unwrap();
        fs::write(dir.join("art/plots/a.jpg"), b"jpg").unwrap();
        let doc = dir.join("paper/paper.tex");
        assert_eq!(read(&doc, "../art/plots/a.jpg", &[]).unwrap(), b"jpg");
        assert_eq!(read(&doc, "a", &["../art/plots/".into()]).unwrap(), b"jpg");
        assert_eq!(read(&doc, "a", &[]).unwrap_err(), MISSING);
    }

    #[test]
    fn reads_only_images() {
        let dir = scratch();
        let doc = dir.join("paper.tex");
        fs::write(dir.join("notes.txt"), b"text").unwrap();
        assert_eq!(read(&doc, "notes.txt", &[]).unwrap_err(), MISSING);
        assert_eq!(read(&doc, "paper.tex", &[]).unwrap_err(), MISSING);
    }

    #[test]
    fn finds_tex_own_images() {
        if crate::compile::find("kpsewhich").is_none() {
            return;
        }
        let dir = scratch();
        let bytes = read(&dir.join("paper.tex"), "example-image-a", &[]).unwrap();
        assert_eq!(&bytes[..4], b"%PDF");
    }

    #[test]
    fn copies_into_figures_and_names_it() {
        let dir = scratch();
        let doc = dir.join("paper").join("paper.tex");
        fs::create_dir_all(doc.parent().unwrap()).unwrap();
        let from = dir.join("Plot One.png");
        fs::write(&from, b"one").unwrap();
        let first = import(&doc, Source::File(&from), "plot-one", "png", false).unwrap();
        assert_eq!(first, Imported { path: "figures/plot-one.png".into(), existing: false });
        assert_eq!(fs::read(dir.join("paper/figures/plot-one.png")).unwrap(), b"one");
        // The very same image again: the same file, already there.
        let again = import(&doc, Source::File(&from), "plot-one", "png", false).unwrap();
        assert_eq!(again, Imported { path: "figures/plot-one.png".into(), existing: true });
        // Another image of that name: -2, then -3.
        fs::write(&from, b"two").unwrap();
        assert_eq!(import(&doc, Source::File(&from), "plot-one", "png", false).unwrap().path, "figures/plot-one-2.png");
        fs::write(&from, b"three").unwrap();
        assert_eq!(import(&doc, Source::File(&from), "plot-one", "png", false).unwrap().path, "figures/plot-one-3.png");
        fs::write(&from, b"two").unwrap();
        assert_eq!(import(&doc, Source::File(&from), "plot-one", "png", false).unwrap().path, "figures/plot-one-2.png");
    }

    #[test]
    fn pasted_images_are_numbered() {
        let dir = scratch();
        let doc = dir.join("paper.tex");
        assert_eq!(import(&doc, Source::Bytes(b"a", "png"), "pasted", "png", true).unwrap().path, "figures/pasted-1.png");
        assert_eq!(import(&doc, Source::Bytes(b"b", "png"), "pasted", "png", true).unwrap().path, "figures/pasted-2.png");
        assert_eq!(import(&doc, Source::Bytes(b"a", "png"), "pasted", "png", true).unwrap().path, "figures/pasted-1.png");
    }

    #[test]
    fn the_page_is_given_the_path_and_whether_it_was_there() {
        // As src/file/images.ts reads it (Imported).
        let json = serde_json::to_string(&Imported { path: "figures/a.png".into(), existing: true }).unwrap();
        assert_eq!(json, r#"{"path":"figures/a.png","existing":true}"#);
    }

    #[test]
    fn a_file_in_the_folder_is_used_where_it_is() {
        let dir = scratch();
        let doc = dir.join("paper.tex");
        fs::create_dir_all(dir.join("plots")).unwrap();
        fs::write(dir.join("plots/a.pdf"), b"%PDF").unwrap();
        let used = import(&doc, Source::File(&dir.join("plots/a.pdf")), "a", "pdf", false).unwrap();
        assert_eq!(used, Imported { path: "plots/a.pdf".into(), existing: true });
        assert!(!dir.join("figures").exists());
    }

    #[test]
    fn refuses_odd_names_and_kinds() {
        let dir = scratch();
        let doc = dir.join("paper.tex");
        assert!(import(&doc, Source::Bytes(b"x", "png"), "../up", "png", false).is_err());
        assert!(import(&doc, Source::Bytes(b"x", "png"), "a", "svg", false).is_err());
        assert!(import(&doc, Source::Bytes(b"x", "svg"), "a", "png", false).is_err());
        assert!(!dir.join("figures").exists() || fs::read_dir(dir.join("figures")).unwrap().next().is_none());
    }

    #[test]
    fn converts_photos_with_sips() {
        let (Some(png), true) = (png(), Path::new(SIPS).is_file()) else { return };
        let dir = scratch();
        let doc = dir.join("paper.tex");
        let png_path = dir.join("a.png");
        fs::write(&png_path, &png).unwrap();
        for kind in ["tiff", "heic", "gif", "bmp"] {
            let photo = dir.join(format!("photo.{kind}"));
            let made = Command::new(SIPS).args(["-s", "format", kind]).arg(&png_path).arg("--out").arg(&photo).output().unwrap();
            assert!(made.status.success(), "sips made no {kind}");
            let rel = import(&doc, Source::File(&photo), &format!("photo-{kind}"), "png", false).unwrap().path;
            assert_eq!(rel, format!("figures/photo-{kind}.png"));
            let bytes = fs::read(dir.join(&rel)).unwrap();
            assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n", "{kind} became a PNG");
            // From bytes too, as a pasted TIFF.
            let pasted = fs::read(&photo).unwrap();
            let rel = import(&doc, Source::Bytes(&pasted, kind), "pasted", "png", true).unwrap().path;
            assert!(fs::read(dir.join(&rel)).unwrap().starts_with(b"\x89PNG"));
        }
        // Nothing left behind but the figures.
        for f in fs::read_dir(dir.join("figures")).unwrap() {
            assert!(!f.unwrap().file_name().to_string_lossy().starts_with('.'));
        }
    }

    #[test]
    fn a_broken_photo_says_so() {
        if !Path::new(SIPS).is_file() {
            return;
        }
        let dir = scratch();
        let doc = dir.join("paper.tex");
        let bad = dir.join("bad.heic");
        fs::write(&bad, b"not a photo").unwrap();
        let e = import(&doc, Source::File(&bad), "bad", "png", false).unwrap_err();
        assert!(e.contains("couldn’t make bad.heic into a PNG"), "{e}");
    }
}
