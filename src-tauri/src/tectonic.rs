//! Tectonic, the TeX that ships inside the app (v0.4 step 2; docs/SPEC.md,
//! "Compiling"), for Macs without TeX, or when Settings picks it.
//!
//! Tectonic 0.17.0 (MIT; `npm run tectonic` puts the pinned release in
//! `src-tauri/binaries/`, and Tauri bundles it beside the app's own program)
//! runs XeLaTeX and BibTeX itself. It fetches each TeX file from its server
//! the first time any document needs it and keeps it in its cache, here
//! `<app cache>/tectonic/`, so the app goes online only for files it hasn't
//! got (his decision of 2026-12-05, as read on 2026-12-07).
//!
//! Before each run the cache is prepared:
//! - quantikz 1.0.1's `tikzlibraryquantikz2.code.tex` (CC BY 4.0, Alastair
//!   Kay), which Tectonic's TeX files (TeX Live 2022) lack, goes into
//!   `extra/`, a folder Tectonic searches;
//! - a list of the files the templates and the usual blocks need goes where
//!   Tectonic keeps the files it has learned to fetch ahead, so the first
//!   compile fetches them 16 at a time (about 17 s for the sample against
//!   about 110 s one by one);
//! - Tectonic's weekly check of its server for newer TeX files is kept from
//!   coming due (his pick of 2026-12-07): it keeps the time of its last
//!   check in a file, and the app sets that to now.

use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const VERSION: &str = "0.17.0";

/// The file name Tauri gives a bundled program (`externalBin`), and the one
/// `npm run tectonic` writes.
const SIDECAR: &str = "tectonic";
const TARGET: &str = "aarch64-apple-darwin";

const QUANTIKZ2: &[u8] = include_bytes!("../tex/tikzlibraryquantikz2.code.tex");
const PREFETCH: &str = include_str!("../tex/prefetch.txt");

/// Tectonic's name for its bundle in its cache: its default bundle's address,
/// with `:` and `/` spelled as `,58,` and `,47,` (`app_dirs::sanitize`).
const BUNDLE: &str = "https,58,,47,,47,relay.fullyjustified.net,47,default_bundle_v33.tar";

/// The bundled program: beside the app's own (Tauri's `externalBin`), or in
/// `src-tauri/binaries/` (tests and development, debug builds only). None in
/// the copy of QuTeX built without it (`npm run apps`).
pub fn program() -> Option<PathBuf> {
    let beside = std::env::current_exe().ok().and_then(|exe| {
        exe.ancestors().skip(1).take(2).map(|dir| dir.join(SIDECAR)).find(|p| p.is_file())
    });
    beside.or_else(|| {
        let dev = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries").join(format!("{SIDECAR}-{TARGET}"));
        (cfg!(debug_assertions) && dev.is_file()).then_some(dev)
    })
}

/// Tectonic's cache under the app's (`TECTONIC_CACHE_DIR`).
pub fn root(cache: &Path) -> PathBuf {
    cache.join("tectonic")
}

/// Whether Tectonic has made its LaTeX format, which it does on its first
/// compile from the files it fetches: once it has, compiles need the
/// internet only for files no document has used yet.
pub fn ready(root: &Path) -> bool {
    fs::read_dir(root.join("formats"))
        .map(|entries| entries.flatten().any(|e| e.path().extension().is_some_and(|x| x == "fmt")))
        .unwrap_or(false)
}

fn write_if_changed(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if fs::read(path).is_ok_and(|now| now == bytes) {
        return Ok(());
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(path, bytes).map_err(|e| format!("Couldn’t prepare Tectonic’s files: {e}."))
}

/// Prepares the cache for a run (see the top of this file). Returns the
/// folder of the app's own TeX files, for `-Z search-path`.
pub fn prepare(root: &Path) -> Result<PathBuf, String> {
    let extra = root.join("extra");
    write_if_changed(&extra.join("tikzlibraryquantikz2.code.tex"), QUANTIKZ2)?;
    let list = root.join("bundles").join("data").join(format!("{BUNDLE}.prefetch"));
    if !list.exists() {
        write_if_changed(&list, PREFETCH.as_bytes())?;
    }
    // The weekly check (crates/bundles/src/cache.rs in Tectonic 0.17.0): it
    // asks the server for the bundle's hash when the time in this file is
    // more than seven days old. Only once a hash is kept: the first run
    // must ask.
    let hashes = root.join("bundles").join("hashes");
    if hashes.join(BUNDLE).is_file() {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        // Tectonic's own name for it: the bundle's, with `.tar` made `.lock`.
        let checked = hashes.join(BUNDLE).with_extension("lock");
        fs::write(checked, now.to_string()).map_err(|e| e.to_string())?;
    }
    Ok(extra)
}

/// What one run of Tectonic left.
pub struct Run {
    pub exit: Option<i32>,
    pub timed_out: bool,
    /// What it printed on standard output: its notes.
    pub notes: String,
    /// What it printed on standard error: TeX's errors and warnings as
    /// `error: paper.tex:4: Undefined control sequence`, and its own.
    pub diagnostics: String,
    /// How many files it fetched.
    pub fetched: usize,
}

/// The first run fetches every file at once and makes the format; a second
/// one at the same moment (a circuit's picture) would fetch them all again.
static SETUP: Mutex<()> = Mutex::new(());

/// Runs Tectonic on `tex` (in `build`), from `cwd`, looking in `search` for
/// the files it reads. `limit` counts from the last file fetched, so a slow
/// first download isn't stopped as a loop would be. `fetching` hears the
/// number of files fetched so far, each time it grows.
#[allow(clippy::too_many_arguments)]
pub fn run(
    program: &Path,
    root: &Path,
    tex: &Path,
    build: &Path,
    cwd: &Path,
    search: &[PathBuf],
    limit: Duration,
    fetching: &(dyn Fn(usize) + Sync),
) -> Result<Run, String> {
    let _setup = if ready(root) { None } else { Some(SETUP.lock().unwrap_or_else(|e| e.into_inner())) };
    let mut command = Command::new(program);
    command.args(["-X", "compile", "--synctex", "--keep-logs", "--keep-intermediates", "-Z", "continue-on-errors"]);
    for dir in search {
        command.arg("-Z").arg(format!("search-path={}", dir.display()));
    }
    command
        .arg("--outdir")
        .arg(build)
        .arg(tex)
        .current_dir(cwd)
        .env("TECTONIC_CACHE_DIR", root)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);

    let mut child: Child = command.spawn().map_err(|e| format!("Couldn’t start Tectonic: {e}."))?;
    let id = i32::try_from(child.id()).ok();
    if let Some(id) = id {
        crate::compile::track(id);
    }

    let fetched = Arc::new(AtomicUsize::new(0));
    let last = Arc::new(Mutex::new(Instant::now()));
    let out = child.stdout.take().ok_or("Tectonic gave no output.")?;
    let mut err = child.stderr.take().ok_or("Tectonic gave no output.")?;
    let (status, timed_out, notes, diagnostics) = std::thread::scope(|scope| {
        let (fetched2, last2) = (fetched.clone(), last.clone());
        let reader = scope.spawn(move || {
            let mut notes = String::new();
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                let files = if line.starts_with("note: downloading ") {
                    1
                } else if let Some(rest) = line.strip_prefix("note: prefetching ") {
                    rest.split(' ').next().and_then(|n| n.parse().ok()).unwrap_or(0)
                } else {
                    0
                };
                if files > 0 {
                    let now = fetched2.fetch_add(files, Ordering::SeqCst) + files;
                    if let Ok(mut t) = last2.lock() {
                        *t = Instant::now();
                    }
                    fetching(now);
                }
                notes.push_str(&line);
                notes.push('\n');
            }
            notes
        });
        let errors = scope.spawn(move || {
            let mut text = String::new();
            let _ = err.read_to_string(&mut text);
            text
        });
        let mut timed_out = false;
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break Some(status),
                Ok(None) if last.lock().map(|t| t.elapsed() > limit).unwrap_or(false) => {
                    timed_out = true;
                    if let Some(id) = id {
                        crate::compile::stop_group(id);
                    }
                    break child.wait().ok();
                }
                Ok(None) => std::thread::sleep(Duration::from_millis(10)),
                Err(_) => break None,
            }
        };
        let notes = reader.join().unwrap_or_default();
        let diagnostics = errors.join().unwrap_or_default();
        (status, timed_out, notes, diagnostics)
    });
    if let Some(id) = id {
        crate::compile::untrack(id);
    }
    Ok(Run {
        exit: if timed_out { None } else { status.and_then(|s| s.code()) },
        timed_out,
        notes,
        diagnostics,
        fetched: fetched.load(Ordering::SeqCst),
    })
}

/// Whether TeX reported errors: Tectonic carries on past them
/// (`continue-on-errors`, so all are listed) and exits 0 all the same.
pub fn tex_errors(diagnostics: &str) -> bool {
    diagnostics.lines().any(|l| l.starts_with("warning: errors were issued by the TeX engine") || l.starts_with("error: ") && tex_error(l))
}

/// An `error:` line that is TeX's, `error: paper.tex:4: …` (not Tectonic's
/// own, such as "error: something bad happened inside XeTeX").
fn tex_error(line: &str) -> bool {
    let rest = line.trim_start_matches("error: ");
    rest.split_once(':').is_some_and(|(_, after)| after.split(':').next().is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit())))
}

/// The TeX files Tectonic couldn't fetch, when it couldn't: none fetched at
/// all (`Some([])`, no internet on the first run) or the files named.
pub fn not_fetched(diagnostics: &str) -> Option<Vec<String>> {
    if diagnostics.contains("couldn't get it from the internet") || diagnostics.contains("this bundle isn't cached") {
        return Some(Vec::new());
    }
    let mut names: Vec<String> = Vec::new();
    for line in diagnostics.lines() {
        // warning: failure fetching "siunitx.sty" from network (3/3)
        if let Some(rest) = line.strip_prefix("warning: failure fetching \"")
            && let Some((name, _)) = rest.split_once('"')
            && !names.iter().any(|n| n == name)
        {
            names.push(name.to_string());
        }
    }
    (!names.is_empty()).then_some(names)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_tectonic_printed() {
        let errs = "error: errors.tex:19: Undefined control sequence\nwarning: errors were issued by the TeX engine, but were ignored; use --print and/or --keep-logs for details.\n";
        assert!(tex_errors(errs));
        assert!(!tex_errors("warning: errors.tex:38: Overfull \\hbox (6.6pt too wide)\nwarning: warnings were issued by the TeX engine; use --print and/or --keep-logs for details.\n"));
        assert!(!tex_errors("error: something bad happened inside XeTeX; its output follows:\n"));
        assert!(tex_errors("error: paper.tex:4: ! LaTeX Error: File `part.tex' not found.\n"));
        assert_eq!(not_fetched(errs), None);
        let offline = "warning: failure fetching \"siunitx.sty\" from network (1/3)\ncaused by: error sending request\nwarning: failure fetching \"siunitx.sty\" from network (2/3)\nwarning: failure fetching \"pgf.sty\" from network (3/3)\n";
        assert_eq!(not_fetched(offline), Some(vec!["siunitx.sty".to_string(), "pgf.sty".to_string()]));
        let cold = "thread 'main' panicked at src/config.rs:154:18:\ncalled `Result::unwrap()` on an `Err` value: this bundle isn't cached, and we couldn't get it from the internet. Error: …\n";
        assert_eq!(not_fetched(cold), Some(Vec::new()));
    }

    #[test]
    fn prepares_its_cache() {
        let dir = crate::scratch::scratch("tectonic-prepare", true);
        let root = root(&dir);
        assert!(!ready(&root));
        let extra = prepare(&root).unwrap();
        assert_eq!(fs::read(extra.join("tikzlibraryquantikz2.code.tex")).unwrap(), QUANTIKZ2);
        let list = root.join("bundles/data").join(format!("{BUNDLE}.prefetch"));
        assert_eq!(fs::read_to_string(&list).unwrap(), PREFETCH);
        // The list Tectonic has learned since is left as it is.
        fs::write(&list, "article.cls\n").unwrap();
        prepare(&root).unwrap();
        assert_eq!(fs::read_to_string(&list).unwrap(), "article.cls\n");
        // No hash kept: the first run asks the server, so no check time.
        let lock = root.join("bundles/hashes").join("https,58,,47,,47,relay.fullyjustified.net,47,default_bundle_v33.lock");
        assert!(!lock.exists());
        // Once a hash is kept, the last check is always now.
        fs::create_dir_all(root.join("bundles/hashes")).unwrap();
        fs::write(root.join("bundles/hashes").join(BUNDLE), "abc\n").unwrap();
        fs::write(&lock, "0").unwrap();
        prepare(&root).unwrap();
        let then: u64 = fs::read_to_string(&lock).unwrap().parse().unwrap();
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
        assert!(now - then < 5);
        fs::create_dir_all(root.join("formats")).unwrap();
        fs::write(root.join("formats/x-latex-33.fmt"), "").unwrap();
        assert!(ready(&root));
    }
}
