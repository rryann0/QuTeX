//! Compiling (docs/SPEC.md, "Compiling"), with the TeX installed on the Mac
//! or, since v0.4 step 2, with the Tectonic inside the app (tectonic.rs):
//! the installed TeX when there is one, else Tectonic, unless Settings picks
//! one (his pick of 2026-12-07).
//!
//! The document's text, as the window shows it, is written into a build
//! folder in the app's cache, and latexmk runs pdfLaTeX on it there. TeX
//! works in the document's own folder, so `\input{…}` and images next to the
//! document are found, but its build files (.aux, .log) stay in the build
//! folder. latexmk starts with -norc: a latexmkrc in the document's folder is
//! Perl code, and opening a folder must not run it.
//!
//! What the log says is read by the front end, which puts each error on its
//! block (src/compile/).

use crate::{files, tectonic};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Folders TeX is looked for in besides the PATH. A Mac app doesn't get the
/// terminal's PATH; MacTeX puts its programs in /Library/TeX/texbin, and
/// Homebrew's TeX Live in Homebrew's own folder.
const TEX_DIRS: &[&str] = &["/Library/TeX/texbin", "/opt/homebrew/bin", "/usr/local/bin", "/usr/texbin"];

/// A compile still running after this is stopped (TeX caught in a loop).
pub const TIME_LIMIT: Duration = Duration::from_secs(120);

/// The page where MacTeX is downloaded, offered when there is no TeX.
pub const MACTEX_PAGE: &str = "https://www.tug.org/mactex/";

/// The PDF the window shows, in each build folder: the last one made
/// without errors.
const SHOWN: &str = "view.pdf";

/// SyncTeX's record of where each piece of the shown PDF came from (v0.5
/// step 3), kept beside it: TeX writes `<name>.synctex.gz` on every run, so
/// a run with errors would leave one that no longer matches the PDF shown.
const SHOWN_SYNCTEX: &str = "view.synctex.gz";

fn search_path() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    for d in TEX_DIRS {
        let d = PathBuf::from(d);
        if !dirs.contains(&d) {
            dirs.push(d);
        }
    }
    dirs
}

pub(crate) fn find(program: &str) -> Option<PathBuf> {
    search_path().into_iter().map(|d| d.join(program)).find(|p| p.is_file())
}

/// Settings' "TeX" choice: the installed TeX when there is one, else
/// Tectonic ("auto"); always the installed one; or always Tectonic.
pub const TEX_CHOICES: [&str; 3] = ["auto", "installed", "tectonic"];

/// What compiles: latexmk with pdfLaTeX, or Tectonic with its cache.
pub enum Engine {
    Installed,
    Tectonic { program: PathBuf, root: PathBuf },
}

impl Engine {
    pub fn name(&self) -> &'static str {
        match self {
            Engine::Installed => "pdflatex",
            Engine::Tectonic { .. } => "tectonic",
        }
    }
}

fn installed() -> bool {
    find("pdflatex").is_some() && find("latexmk").is_some()
}

/// The engine for Settings' `choice`, or None when it isn't there.
pub fn engine(choice: &str, cache: &Path) -> Option<Engine> {
    pick(choice, installed(), tectonic::program(), cache)
}

/// The TeX for Settings' choice, given whether TeX is installed and the
/// bundled Tectonic, if this copy of QuTeX has it. In the copy without it, a
/// choice of QuTeX's own TeX (a settings file from the larger copy) uses the
/// installed TeX.
fn pick(choice: &str, installed: bool, own: Option<PathBuf>, cache: &Path) -> Option<Engine> {
    let own = own.map(|program| Engine::Tectonic { program, root: tectonic::root(cache) });
    match choice {
        "installed" => installed.then_some(Engine::Installed),
        "tectonic" if own.is_some() => own,
        _ => if installed { Some(Engine::Installed) } else { own },
    }
}

#[derive(Serialize, Debug)]
pub struct TexInfo {
    /// There is a TeX to compile with: latexmk and pdflatex, or Tectonic.
    pub found: bool,
    /// The TeX that compiles: "TeX Live 2026", as pdflatex names it, or
    /// "Tectonic 0.17.0".
    pub distribution: Option<String>,
    /// "pdflatex" or "tectonic", when found.
    pub engine: Option<&'static str>,
    /// Tectonic has its TeX files (always true for the installed TeX).
    pub ready: bool,
    /// The installed TeX, for Settings, whichever compiles: "TeX Live 2026",
    /// or "TeX" when pdflatex doesn't say. None when there is none.
    pub installed: Option<String>,
    /// Settings' choice.
    pub choice: String,
    /// This copy of QuTeX has its own TeX, Tectonic (the smaller download
    /// doesn't).
    pub own: bool,
}

pub fn info(choice: &str, cache: &Path) -> TexInfo {
    let pdflatex = find("pdflatex");
    let named = pdflatex.as_ref().and_then(|p| {
        let out = Command::new(p).arg("--version").stdin(Stdio::null()).output().ok()?;
        distribution(&String::from_utf8_lossy(&out.stdout))
    });
    let installed = installed().then(|| named.clone().unwrap_or_else(|| "TeX".into()));
    let choice = if TEX_CHOICES.contains(&choice) { choice } else { TEX_CHOICES[0] };
    let engine = engine(choice, cache);
    let (distribution, ready) = match &engine {
        Some(Engine::Installed) => (named, true),
        Some(Engine::Tectonic { root, .. }) => (Some(format!("Tectonic {}", tectonic::VERSION)), tectonic::ready(root)),
        None => (None, false),
    };
    let own = tectonic::program().is_some();
    TexInfo { found: engine.is_some(), distribution, engine: engine.as_ref().map(Engine::name), ready, installed, choice: choice.into(), own }
}

/// "pdfTeX 3.141592653-2.6-1.40.29 (TeX Live 2026)" gives "TeX Live 2026".
fn distribution(version: &str) -> Option<String> {
    let first = version.lines().next()?;
    let open = first.rfind('(')?;
    let close = open + first[open..].find(')')?;
    let name = first[open + 1..close].trim();
    (!name.is_empty()).then(|| name.to_string())
}

/// FNV-1a, so a folder's name stays the same from one version of Rust to the
/// next.
fn fnv(text: &str) -> u64 {
    text.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3))
}

/// The build folder for a document: one per file (`key` is its path), named
/// so a person looking in the cache can tell which is which.
pub fn build_dir(cache: &Path, key: &str, name: &str) -> PathBuf {
    let hash = fnv(key);
    let stem = name.strip_suffix(".tex").unwrap_or(name);
    let stem: String = stem.chars().map(|c| if c.is_alphanumeric() || c == '-' { c } else { '_' }).take(40).collect();
    cache.join("builds").join(format!("{stem}-{hash:016x}"))
}

#[derive(Serialize, Debug)]
pub struct Compiled {
    /// latexmk's exit code: 0 when the PDF was made without errors, 12 when
    /// TeX reported errors. None when it was stopped.
    pub exit: Option<i32>,
    pub timed_out: bool,
    /// TeX's log of the last pass ('' when there is none).
    pub log: String,
    /// The end of what latexmk printed, for when there is no log to read.
    pub output: String,
    /// The PDF to show, when this compile made one without errors.
    pub pdf: Option<String>,
    /// The build copy's path, as TeX names the main file in its errors.
    pub source: String,
    pub seconds: f64,
    /// What BibTeX wrote for a document with a .bib (its .bbl), for the
    /// numbers the cites print. None when there is none.
    pub bbl: Option<String>,
    /// "pdflatex" or "tectonic": how to read the log.
    pub engine: &'static str,
    /// Tectonic's `error:` and `warning:` lines, which name the file and
    /// line its log doesn't ('' for pdfLaTeX).
    pub diagnostics: String,
    /// Tectonic couldn't fetch TeX files: the ones it named, or none named
    /// when it got none at all (no internet on its first run).
    pub not_fetched: Option<Vec<String>>,
    /// How many TeX files Tectonic fetched.
    pub fetched: usize,
}

/// Process groups of the compiles running now, stopped if the app quits.
static RUNNING: Mutex<Vec<i32>> = Mutex::new(Vec::new());

/// Build folders in use. Two compiles in one folder would write over each
/// other's files (a document opened again while its compile still runs), so
/// the second waits for the first.
static BUSY: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

struct Claim(PathBuf);

impl Claim {
    fn take(build: &Path) -> Self {
        loop {
            if let Ok(mut busy) = BUSY.lock()
                && !busy.iter().any(|b| b == build)
            {
                busy.push(build.to_path_buf());
                return Self(build.to_path_buf());
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

impl Drop for Claim {
    fn drop(&mut self) {
        if let Ok(mut busy) = BUSY.lock() {
            busy.retain(|b| *b != self.0);
        }
    }
}

pub(crate) fn stop_group(group: i32) {
    #[cfg(unix)]
    // SAFETY: killpg only sends a signal; the group is one this app started.
    unsafe {
        libc::killpg(group, libc::SIGKILL);
    }
    #[cfg(not(unix))]
    let _ = group;
}

pub(crate) fn track(group: i32) {
    if let Ok(mut running) = RUNNING.lock() {
        running.push(group);
    }
}

pub(crate) fn untrack(group: i32) {
    if let Ok(mut running) = RUNNING.lock() {
        running.retain(|&g| g != group);
    }
}

/// Stops every compile still running (the app is quitting).
pub fn stop_all() {
    for group in RUNNING.lock().map(|g| g.clone()).unwrap_or_default() {
        stop_group(group);
    }
}

/// A file the document brings in with \input, as the window has it, so what
/// isn't saved yet is in the PDF too. `path` is from the document's folder.
#[derive(Deserialize, Debug)]
pub struct InputFile {
    pub path: String,
    pub text: String,
}

/// The names of the input files written into a build folder, one per line.
const WRITTEN: &str = "qutex-files.txt";

/// A .tex by a plain path below the folder it is joined to.
fn is_below(path: &str) -> bool {
    path.ends_with(".tex") && !path.contains('\n') && Path::new(path).components().all(|c| matches!(c, Component::Normal(_)))
}

/// Writes the files the document brings in into the build folder, where TeX
/// looks before the document's own folder. The last compile's are taken away
/// first, or TeX would read an old copy of one the window no longer sends.
fn write_files(build: &Path, name: &str, files: &[InputFile]) -> Result<(), String> {
    let list = build.join(WRITTEN);
    let files: Vec<&InputFile> = files.iter().filter(|f| is_below(&f.path) && f.path != name).collect();
    for old in fs::read_to_string(&list).unwrap_or_default().lines() {
        if is_below(old) && old != name && !files.iter().any(|f| f.path == old) {
            let _ = fs::remove_file(build.join(old));
        }
    }
    if files.is_empty() {
        let _ = fs::remove_file(&list);
        return Ok(());
    }
    let names: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
    fs::write(&list, names.join("\n")).map_err(|e| format!("Couldn’t write the build copy: {e}."))?;
    for f in files {
        let to = build.join(&f.path);
        if let Some(folder) = to.parent() {
            fs::create_dir_all(folder).map_err(|e| format!("Couldn’t make the build folder: {e}."))?;
        }
        fs::write(&to, &f.text).map_err(|e| format!("Couldn’t write the build copy of {}: {e}.", f.path))?;
    }
    Ok(())
}

/// Compiles `text` as the file `name` in `build`, in the folder `folder`
/// (the document's; the build folder itself for a document not saved yet),
/// with `files` as the files it brings in.
/// `fetching` hears how many files Tectonic has fetched, as it fetches.
#[allow(clippy::too_many_arguments)]
pub fn compile(
    engine: &Engine,
    build: &Path,
    name: &str,
    folder: Option<&Path>,
    text: &str,
    files: &[InputFile],
    limit: Duration,
    fetching: &(dyn Fn(usize) + Sync),
) -> Result<Compiled, String> {
    match engine {
        Engine::Installed => compile_latexmk(build, name, folder, text, files, limit),
        Engine::Tectonic { program, root } => compile_tectonic(program, root, build, name, folder, text, files, limit, fetching),
    }
}

fn compile_latexmk(build: &Path, name: &str, folder: Option<&Path>, text: &str, files: &[InputFile], limit: Duration) -> Result<Compiled, String> {
    let latexmk = find("latexmk").ok_or("TeX isn’t installed.")?;
    let _claim = Claim::take(build);
    fs::create_dir_all(build).map_err(|e| format!("Couldn’t make the build folder: {e}."))?;
    let tex = build.join(name);
    fs::write(&tex, text).map_err(|e| format!("Couldn’t write the build copy: {e}."))?;
    write_files(build, name, files)?;
    let stem = name.strip_suffix(".tex").unwrap_or(name);
    let printed = build.join("latexmk-output.txt");
    let out = fs::File::create(&printed).map_err(|e| e.to_string())?;
    let err = out.try_clone().map_err(|e| e.to_string())?;
    let path = std::env::join_paths(search_path()).map_err(|e| e.to_string())?;

    let mut command = Command::new(latexmk);
    command.args(["-norc", "-pdf", "-synctex=1", "-interaction=nonstopmode", "-file-line-error"]);
    // A build folder from before SyncTeX was turned on (v0.5 step 3) has
    // a PDF latexmk thinks up to date, so it wouldn't run TeX for the record.
    if !build.join(format!("{stem}.synctex.gz")).exists() {
        command.arg("-g");
    }
    command
        .arg(format!("-outdir={}", build.display()))
        .arg(&tex)
        .current_dir(folder.filter(|f| f.is_dir()).unwrap_or(build))
        .env("PATH", path)
        // Log lines in one piece, however long the file's path.
        .env("max_print_line", "10000")
        .env("error_line", "254")
        .env("half_error_line", "238")
        .stdin(Stdio::null())
        .stdout(out)
        .stderr(err);
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);

    let start = Instant::now();
    let mut child = command.spawn().map_err(|e| format!("Couldn’t start latexmk: {e}."))?;
    let group = i32::try_from(child.id()).unwrap_or(0);
    track(group);
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if start.elapsed() > limit => {
                timed_out = true;
                stop_group(group);
                break child.wait().ok();
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            Err(_) => break None,
        }
    };
    let seconds = start.elapsed().as_secs_f64();
    untrack(group);

    let exit = if timed_out { None } else { status.and_then(|s| s.code()) };
    let log = fs::read(build.join(format!("{stem}.log"))).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
    let output = fs::read(&printed).map(|b| tail(&String::from_utf8_lossy(&b), 4000)).unwrap_or_default();
    let mut pdf = None;
    if exit == Some(0) {
        pdf = show(build, stem)?;
    }
    let source = tex.to_string_lossy().into_owned();
    let bbl = fs::read(build.join(format!("{stem}.bbl"))).ok().map(|b| String::from_utf8_lossy(&b).into_owned());
    Ok(Compiled { exit, timed_out, log, output, pdf, source, seconds, bbl, engine: "pdflatex", diagnostics: String::new(), not_fetched: None, fetched: 0 })
}

/// Tectonic's diagnostics kept for the page: its `error:` and `warning:`
/// lines, up to this many bytes (a missing package can bring hundreds).
const DIAGNOSTICS_KEPT: usize = 60_000;

#[allow(clippy::too_many_arguments)]
fn compile_tectonic(
    program: &Path,
    root: &Path,
    build: &Path,
    name: &str,
    folder: Option<&Path>,
    text: &str,
    files: &[InputFile],
    limit: Duration,
    fetching: &(dyn Fn(usize) + Sync),
) -> Result<Compiled, String> {
    let _claim = Claim::take(build);
    fs::create_dir_all(build).map_err(|e| format!("Couldn’t make the build folder: {e}."))?;
    let tex = build.join(name);
    fs::write(&tex, text).map_err(|e| format!("Couldn’t write the build copy: {e}."))?;
    write_files(build, name, files)?;
    let stem = name.strip_suffix(".tex").unwrap_or(name);
    // What the last run left mustn't pass for this one's.
    for ext in ["log", "pdf", "bbl", "synctex.gz"] {
        let _ = fs::remove_file(build.join(format!("{stem}.{ext}")));
    }
    let extra = tectonic::prepare(root)?;
    let folder = folder.filter(|f| f.is_dir());
    // The document's folder first, as TeX looks beside the document before
    // its own files.
    let search: Vec<PathBuf> = folder.map(Path::to_path_buf).into_iter().chain([extra]).collect();
    let start = Instant::now();
    let run = tectonic::run(program, root, &tex, build, folder.unwrap_or(build), &search, limit, fetching)?;
    let seconds = start.elapsed().as_secs_f64();

    let not_fetched = tectonic::not_fetched(&run.diagnostics);
    let exit = if run.timed_out {
        None
    } else if not_fetched.is_some() {
        Some(1)
    } else if tectonic::tex_errors(&run.diagnostics) {
        Some(12)
    } else {
        run.exit
    };
    let log = fs::read(build.join(format!("{stem}.log"))).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
    let pdf = if exit == Some(0) { show(build, stem)? } else { None };
    let mut diagnostics = String::new();
    for line in run.diagnostics.lines().filter(|l| l.starts_with("error: ") || l.starts_with("warning: ")) {
        if diagnostics.len() + line.len() > DIAGNOSTICS_KEPT {
            break;
        }
        diagnostics.push_str(line);
        diagnostics.push('\n');
    }
    let output = tail(&format!("{}{}", run.notes, run.diagnostics), 4000);
    let bbl = fs::read(build.join(format!("{stem}.bbl"))).ok().map(|b| String::from_utf8_lossy(&b).into_owned());
    let source = tex.to_string_lossy().into_owned();
    Ok(Compiled { exit, timed_out: run.timed_out, log, output, pdf, source, seconds, bbl, engine: "tectonic", diagnostics, not_fetched, fetched: run.fetched })
}

/// Makes the PDF a run made without errors the one shown, with its SyncTeX
/// record beside it (none when TeX wrote none). Returns the shown PDF's path,
/// or None when the run made no PDF.
fn show(build: &Path, stem: &str) -> Result<Option<String>, String> {
    let Ok(bytes) = fs::read(build.join(format!("{stem}.pdf"))) else { return Ok(None) };
    let shown = build.join(SHOWN);
    files::write_bytes(&shown, &bytes)?;
    let synctex = build.join(SHOWN_SYNCTEX);
    match fs::read(build.join(format!("{stem}.synctex.gz"))) {
        Ok(record) => drop(files::write_bytes(&synctex, &record)?),
        Err(_) => drop(fs::remove_file(&synctex)),
    }
    Ok(Some(shown.to_string_lossy().into_owned()))
}

/// The SyncTeX record of a PDF the app shows (`pdf`, checked by the caller
/// with is_shown_pdf), gzipped as TeX wrote it.
pub fn synctex_of(pdf: &Path) -> Result<Vec<u8>, String> {
    fs::read(pdf.with_file_name(SHOWN_SYNCTEX)).map_err(|_| "This PDF has no SyncTeX record.".to_string())
}

fn tail(text: &str, max: usize) -> String {
    let mut start = text.len().saturating_sub(max);
    while !text.is_char_boundary(start) {
        start += 1;
    }
    text[start..].to_string()
}

/// Circuit pictures kept in the cache; the ones least recently made go first.
const PICTURES_KEPT: usize = 200;

/// A circuit's picture in its block (docs/SPEC.md, "Circuit"): `text`, the
/// circuit on a page of its own, compiled in a folder of its own under
/// `circuits/` and kept there, so a circuit already drawn isn't compiled
/// again, even after the app restarts. Err says why TeX couldn't draw it.
pub fn circuit_picture(engine: &Engine, cache: &Path, text: &str, limit: Duration) -> Result<Vec<u8>, String> {
    let folder = cache.join("circuits");
    // Tectonic's pictures are its own, so switching TeX in Settings draws
    // them again (pdfLaTeX's keep the names they had before v0.4 step 2).
    let key = match engine {
        Engine::Installed => fnv(text),
        Engine::Tectonic { .. } => fnv(&format!("tectonic\n{text}")),
    };
    let build = folder.join(format!("{key:016x}"));
    let name = "circuit.tex";
    // The text is compared too: two circuits whose names happened to match
    // mustn't share a picture.
    if fs::read_to_string(build.join(name)).is_ok_and(|t| t == text)
        && let Ok(bytes) = fs::read(build.join(SHOWN))
    {
        return Ok(bytes);
    }
    let done = compile(engine, &build, name, None, text, &[], limit, &|_| {})?;
    let Some(pdf) = done.pdf else {
        return Err(if done.timed_out {
            "TeX took too long to draw the circuit.".into()
        } else if let Some(files) = &done.not_fetched {
            couldnt_fetch(files)
        } else {
            first_error(&done.log, &done.output)
        });
    };
    let bytes = fs::read(pdf).map_err(|e| format!("Couldn’t read the picture: {e}."))?;
    prune(&folder, &build, PICTURES_KEPT);
    Ok(bytes)
}

/// Why a picture couldn't be drawn when Tectonic couldn't fetch files.
fn couldnt_fetch(files: &[String]) -> String {
    match files {
        [] => "QuTeX couldn’t get TeX’s files: it needs the internet the first time.".into(),
        [one] => format!("QuTeX couldn’t get the TeX file {one}: it needs the internet to fetch it."),
        _ => format!("QuTeX couldn’t get the TeX files {}: it needs the internet to fetch them.", files.join(", ")),
    }
}

/// TeX's first error, from its log: "Undefined control sequence."
fn first_error(log: &str, output: &str) -> String {
    let from_log = log.lines().find_map(|l| {
        if let Some(rest) = l.strip_prefix("! ") {
            // Tectonic writes LaTeX's errors as "! ! LaTeX Error: … not found.."
            let rest = rest.trim().trim_start_matches("! ");
            return Some(rest.strip_suffix("..").map(|r| format!("{r}.")).unwrap_or_else(|| rest.to_string()));
        }
        // -file-line-error: "/path/circuit.tex:5: Undefined control sequence."
        let (_, rest) = l.split_once(".tex:")?;
        let (line, message) = rest.split_once(": ")?;
        line.chars().all(|c| c.is_ascii_digit()).then(|| message.trim().to_string())
    });
    from_log
        .or_else(|| output.lines().rev().find(|l| !l.trim().is_empty()).map(|l| l.trim().to_string()))
        .unwrap_or_else(|| "TeX stopped without saying why.".into())
}

/// Deletes the oldest folders in `folder` beyond `kept`, never `keep`.
fn prune(folder: &Path, keep: &Path, kept: usize) {
    let Ok(entries) = fs::read_dir(folder) else { return };
    let mut dirs: Vec<(std::time::SystemTime, PathBuf)> = entries
        .flatten()
        .filter(|e| e.path().is_dir() && e.path() != keep)
        .map(|e| (e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH), e.path()))
        .collect();
    if dirs.len() < kept {
        return;
    }
    dirs.sort();
    for (_, dir) in dirs.iter().take(dirs.len() + 1 - kept) {
        let _ = fs::remove_dir_all(dir);
    }
}

/// Is `path` a PDF this app made, in its build folders?
pub fn is_shown_pdf(cache: &Path, path: &Path) -> bool {
    let builds = cache.join("builds");
    path.file_name().is_some_and(|n| n == SHOWN)
        && path.parent().and_then(Path::parent).is_some_and(|p| p == builds)
}

/// Copies the PDF shown to `tex`'s folder, named after it (`paper.pdf`).
pub fn place(shown: &Path, tex: &Path) -> Result<(), String> {
    let bytes = fs::read(shown).map_err(|e| format!("Couldn’t read the PDF: {e}."))?;
    files::write_bytes(&tex.with_extension("pdf"), &bytes).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    // A folder of the test's own, deleted when the test ends.
    fn scratch() -> crate::scratch::Scratch {
        crate::scratch::scratch("compile-test", true)
    }

    const GOOD: &str = "\\documentclass{article}\n\\begin{document}\nHello \\input{part} world.\n\\end{document}\n";

    // The tests that run TeX say so and pass when there is none.
    fn has_tex() -> bool {
        let found = installed();
        if !found {
            eprintln!("no TeX on this computer: skipped");
        }
        found
    }

    #[test]
    fn reads_the_distribution() {
        assert_eq!(distribution("pdfTeX 3.141592653-2.6-1.40.29 (TeX Live 2026)\nkpathsea version 6.4.2\n").as_deref(), Some("TeX Live 2026"));
        assert_eq!(distribution("MiKTeX-pdfTeX 4.20 (MiKTeX 25.4)").as_deref(), Some("MiKTeX 25.4"));
        assert_eq!(distribution("pdfTeX 3.14"), None);
    }

    #[test]
    fn a_build_folder_per_file() {
        let cache = Path::new("/c");
        let a = build_dir(cache, "/Users/r/one/paper.tex", "paper.tex");
        let b = build_dir(cache, "/Users/r/two/paper.tex", "paper.tex");
        assert_ne!(a, b);
        assert_eq!(a, build_dir(cache, "/Users/r/one/paper.tex", "paper.tex"));
        assert!(a.starts_with("/c/builds"));
        assert!(a.file_name().unwrap().to_string_lossy().starts_with("paper-"));
        let odd = build_dir(cache, "x", "my paper (draft).tex");
        assert!(odd.file_name().unwrap().to_string_lossy().starts_with("my_paper__draft_-"));
    }

    #[test]
    fn only_its_own_pdfs_are_read() {
        let cache = Path::new("/c");
        assert!(is_shown_pdf(cache, Path::new("/c/builds/paper-1/view.pdf")));
        assert!(!is_shown_pdf(cache, Path::new("/c/builds/paper-1/paper.pdf")));
        assert!(!is_shown_pdf(cache, Path::new("/Users/r/view.pdf")));
        assert!(!is_shown_pdf(cache, Path::new("/c/builds/view.pdf")));
    }

    fn input(path: &str, text: &str) -> InputFile {
        InputFile { path: path.into(), text: text.into() }
    }

    #[test]
    fn keeps_input_files_in_the_build_folder() {
        for bad in ["../a.tex", "/tmp/a.tex", "a/../../b.tex", "./a.tex", "a.sty", "a\nb.tex", ""] {
            assert!(!is_below(bad), "{bad}");
        }
        let dir = scratch();
        let build = dir.join("build");
        fs::create_dir_all(&build).unwrap();
        fs::write(build.join("paper.tex"), "main").unwrap();
        write_files(&build, "paper.tex", &[input("sections/a.tex", "one"), input("b.tex", "two"), input("../c.tex", "out"), input("paper.tex", "no")]).unwrap();
        assert_eq!(fs::read_to_string(build.join("sections/a.tex")).unwrap(), "one");
        assert!(!dir.join("c.tex").exists());
        assert_eq!(fs::read_to_string(build.join("paper.tex")).unwrap(), "main");
        write_files(&build, "paper.tex", &[input("b.tex", "three")]).unwrap();
        assert!(!build.join("sections/a.tex").exists());
        assert_eq!(fs::read_to_string(build.join("b.tex")).unwrap(), "three");
        write_files(&build, "paper.tex", &[]).unwrap();
        assert!(!build.join("b.tex").exists());
    }

    #[test]
    fn compiles_what_the_window_has_of_an_input_file() {
        let dir = scratch();
        let folder = dir.join("paper");
        fs::create_dir_all(folder.join("sections")).unwrap();
        fs::write(folder.join("sections/a.tex"), "saved\\n").unwrap();
        let text = "\\documentclass{article}\n\\begin{document}\n\\input{sections/a}\n\\end{document}\n";
        let files = [input("sections/a.tex", "\\typeout{not saved yet}Text.\n\n\\oops\n")];
        let mut engines = vec![];
        if has_tex() {
            engines.push(Engine::Installed);
        }
        engines.extend(tectonic_engine());
        for engine in engines {
            let build = build_dir(&dir, "k", "paper.tex");
            let done = compile(&engine, &build, "paper.tex", Some(&folder), text, &files, TIME_LIMIT, &|_| {}).unwrap();
            assert!(done.log.contains("not saved yet"), "{}", done.log);
            assert_eq!(done.exit, Some(12), "{}", done.output);
            assert!(done.log.contains("sections/a.tex:3:") || done.diagnostics.contains("sections/a:3:"), "{}{}", done.log, done.diagnostics);
        }
    }

    #[test]
    fn compiles_in_the_documents_folder() {
        if !has_tex() {
            return;
        }
        let dir = scratch();
        let folder = dir.join("My Paper");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("part.tex"), "from the folder\n").unwrap();
        let build = build_dir(&dir, "k", "my paper.tex");
        let done = compile(&Engine::Installed, &build, "my paper.tex", Some(&folder), GOOD, &[], TIME_LIMIT, &|_| {}).unwrap();
        assert_eq!(done.exit, Some(0), "{}", done.output);
        assert!(done.log.contains("part.tex"), "{}", done.log);
        let pdf = PathBuf::from(done.pdf.unwrap());
        assert!(fs::read(&pdf).unwrap().starts_with(b"%PDF"));
        // Nothing is written next to the document but the PDF, when placed.
        place(&pdf, &folder.join("my paper.tex")).unwrap();
        let mut names: Vec<String> = fs::read_dir(&folder).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names, ["my paper.pdf", "part.tex"]);
    }

    #[test]
    fn errors_keep_the_last_good_pdf() {
        if !has_tex() {
            return;
        }
        let dir = scratch();
        let build = build_dir(&dir, "k", "paper.tex");
        let good = compile(&Engine::Installed, &build, "paper.tex", None, "\\documentclass{article}\n\\begin{document}\nGood.\n\\end{document}\n", &[], TIME_LIMIT, &|_| {}).unwrap();
        let shown = fs::read(good.pdf.as_ref().unwrap()).unwrap();
        // SyncTeX's record of it, beside it and naming the build copy.
        let record = synctex_of(Path::new(good.pdf.as_ref().unwrap())).unwrap();
        assert!(record.starts_with(&[0x1f, 0x8b]));
        let bad = "\\documentclass{article}\n\\begin{document}\n\nAn error: \\foo{} here.\n\n\\end{document}\n";
        let done = compile(&Engine::Installed, &build, "paper.tex", None, bad, &[], TIME_LIMIT, &|_| {}).unwrap();
        assert_eq!(done.exit, Some(12));
        assert!(done.pdf.is_none());
        assert!(done.log.contains(&format!("{}:4: Undefined control sequence.", done.source)), "{}", done.log);
        assert_eq!(fs::read(build.join(SHOWN)).unwrap(), shown);
        // The record stays the one of the PDF shown, though TeX wrote another.
        assert_eq!(synctex_of(&build.join(SHOWN)).unwrap(), record);
        assert!(build.join("paper.synctex.gz").exists());
        // Asked again with the same text, latexmk doesn't run TeX but still
        // says there are errors, and the log still has them.
        let again = compile(&Engine::Installed, &build, "paper.tex", None, bad, &[], TIME_LIMIT, &|_| {}).unwrap();
        assert_eq!(again.exit, Some(12));
        assert!(again.log.contains("paper.tex:4: Undefined control sequence."));
    }

    #[test]
    fn two_compiles_in_one_folder_take_turns() {
        if !has_tex() {
            return;
        }
        let dir = scratch();
        let build = build_dir(&dir, "k", "paper.tex");
        let text = |n: usize| format!("\\documentclass{{article}}\n\\begin{{document}}\n{}\n\\end{{document}}\n", "Words. ".repeat(200 * n));
        let (a, b) = (text(1), text(3));
        let build2 = build.clone();
        let other = std::thread::spawn(move || compile(&Engine::Installed, &build2, "paper.tex", None, &b, &[], TIME_LIMIT, &|_| {}).unwrap());
        let first = compile(&Engine::Installed, &build, "paper.tex", None, &a, &[], TIME_LIMIT, &|_| {}).unwrap();
        let second = other.join().unwrap();
        // Each made a whole PDF: one cross-reference table, at the end.
        for done in [first, second] {
            assert_eq!(done.exit, Some(0), "{}", done.output);
            let pdf = fs::read(done.pdf.unwrap()).unwrap();
            let marks = pdf.windows(9).filter(|w| *w == b"startxref").count();
            assert_eq!(marks, 1);
            assert!(pdf.ends_with(b"%%EOF\n") || pdf.ends_with(b"%%EOF"));
        }
    }

    #[test]
    fn a_latexmkrc_in_the_folder_is_not_run() {
        if !has_tex() {
            return;
        }
        let dir = scratch();
        let folder = dir.join("doc");
        fs::create_dir_all(&folder).unwrap();
        let marker = dir.join("ran");
        fs::write(folder.join("latexmkrc"), format!("system('touch {}');\n", marker.display())).unwrap();
        fs::write(folder.join(".latexmkrc"), format!("system('touch {}');\n", marker.display())).unwrap();
        fs::write(folder.join("part.tex"), "x\n").unwrap();
        let done = compile(&Engine::Installed, &build_dir(&dir, "k", "a.tex"), "a.tex", Some(&folder), GOOD, &[], TIME_LIMIT, &|_| {}).unwrap();
        assert_eq!(done.exit, Some(0), "{}", done.output);
        assert!(!marker.exists());
    }

    const CIRCUIT: &str = "\\documentclass[border=4pt]{standalone}\n\\usepackage{tikz}\n\\usetikzlibrary{quantikz2}\n\\begin{document}\n\\begin{quantikz}\n  \\lstick{$\\ket{0}$} & \\gate{H} & \\meter{}\n\\end{quantikz}\n\\end{document}\n";

    #[test]
    fn draws_a_circuit_once_and_keeps_it() {
        if !has_tex() {
            return;
        }
        let dir = scratch();
        let first = circuit_picture(&Engine::Installed, &dir, CIRCUIT, TIME_LIMIT).unwrap();
        assert!(first.starts_with(b"%PDF"));
        let folders: Vec<_> = fs::read_dir(dir.join("circuits")).unwrap().flatten().collect();
        assert_eq!(folders.len(), 1);
        // Asked again, the picture kept is given at once, without TeX.
        let start = Instant::now();
        assert_eq!(circuit_picture(&Engine::Installed, &dir, CIRCUIT, TIME_LIMIT).unwrap(), first);
        assert!(start.elapsed() < Duration::from_millis(100));
        // A circuit TeX can't draw says why.
        let bad = CIRCUIT.replace("\\gate{H}", "\\nosuchgate{H}");
        let why = circuit_picture(&Engine::Installed, &dir, &bad, TIME_LIMIT).unwrap_err();
        assert_eq!(why, "Undefined control sequence.");
    }

    #[test]
    fn reads_the_first_error() {
        let log = "This is pdfTeX\n/x/b/circuit.tex:6: Undefined control sequence.\nl.6 ...\n! Emergency stop.\n";
        assert_eq!(first_error(log, ""), "Undefined control sequence.");
        assert_eq!(first_error("! LaTeX Error: File `quantikz2' not found.\n", ""), "LaTeX Error: File `quantikz2' not found.");
        assert_eq!(first_error("", "Latexmk: something\nlast words\n\n"), "last words");
        assert_eq!(first_error("", ""), "TeX stopped without saying why.");
    }

    #[test]
    fn keeps_only_the_newest_pictures() {
        let dir = scratch();
        let folder = dir.join("circuits");
        for n in 0..5 {
            fs::create_dir_all(folder.join(format!("p{n}"))).unwrap();
            std::thread::sleep(Duration::from_millis(15));
        }
        prune(&folder, &folder.join("p0"), 3);
        let mut left: Vec<String> = fs::read_dir(&folder).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        left.sort();
        // p0 is the one just made; the oldest others go.
        assert_eq!(left, ["p0", "p3", "p4"]);
    }

    #[test]
    fn a_compile_that_loops_is_stopped() {
        if !has_tex() {
            return;
        }
        let dir = scratch();
        let looping = "\\documentclass{article}\n\\begin{document}\n\\def\\a{\\a}\\a\n\\end{document}\n";
        let start = Instant::now();
        let done = compile(&Engine::Installed, &build_dir(&dir, "k", "loop.tex"), "loop.tex", None, looping, &[], Duration::from_secs(2), &|_| {}).unwrap();
        assert!(done.timed_out);
        assert_eq!(done.exit, None);
        assert!(start.elapsed() < Duration::from_secs(10));
    }

    // ---- Tectonic (v0.4 step 2) ----
    //
    // They share one cache that lasts, under target/, so its TeX files are
    // fetched once (about 23 MB), not on every run. Without the program
    // (`npm run tectonic`) they say so and pass.

    fn tectonic_engine() -> Option<Engine> {
        let Some(program) = tectonic::program() else {
            eprintln!("no Tectonic in src-tauri/binaries (npm run tectonic): skipped");
            return None;
        };
        Some(Engine::Tectonic { program, root: Path::new(env!("CARGO_MANIFEST_DIR")).join("target/tectonic-test-cache") })
    }

    #[test]
    fn tectonic_compiles_in_the_documents_folder() {
        let Some(engine) = tectonic_engine() else { return };
        let dir = scratch();
        let folder = dir.join("My Paper");
        fs::create_dir_all(folder.join("figures")).unwrap();
        fs::write(folder.join("part.tex"), "from the folder\n").unwrap();
        fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/figures/grover-success.png"), folder.join("figures/g.png")).unwrap();
        fs::write(folder.join("refs.bib"), "@book{nc, author = {Nielsen, Michael A. and Chuang, Isaac L.}, title = {Quantum Computation}, year = {2000}, publisher = {CUP}}\n").unwrap();
        let text = "\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nHello \\input{part} world~\\cite{nc}.\n\\includegraphics[width=2cm]{figures/g.png}\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n";
        let build = build_dir(&dir, "k", "my paper.tex");
        let done = compile(&engine, &build, "my paper.tex", Some(&folder), text, &[], TIME_LIMIT, &|_| {}).unwrap();
        assert_eq!(done.exit, Some(0), "{}", done.output);
        assert_eq!(done.engine, "tectonic");
        assert!(done.bbl.as_deref().is_some_and(|b| b.contains("\\bibitem{nc}")), "{:?}", done.bbl);
        let pdf = PathBuf::from(done.pdf.unwrap());
        assert!(fs::read(&pdf).unwrap().starts_with(b"%PDF"));
        place(&pdf, &folder.join("my paper.tex")).unwrap();
        let mut names: Vec<String> = fs::read_dir(&folder).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names, ["figures", "my paper.pdf", "part.tex", "refs.bib"]);
    }

    #[test]
    fn tectonic_lists_every_error_and_keeps_the_last_good_pdf() {
        let Some(engine) = tectonic_engine() else { return };
        let dir = scratch();
        let build = build_dir(&dir, "k", "paper.tex");
        let good = compile(&engine, &build, "paper.tex", None, "\\documentclass{article}\n\\begin{document}\nGood.\n\\end{document}\n", &[], TIME_LIMIT, &|_| {}).unwrap();
        let shown = fs::read(good.pdf.as_ref().unwrap()).unwrap();
        let record = synctex_of(Path::new(good.pdf.as_ref().unwrap())).unwrap();
        assert!(record.starts_with(&[0x1f, 0x8b]));
        let bad = "\\documentclass{article}\n\\begin{document}\n\nAn error: \\foo{} here.\n\nAnd \\bar{} there.\n\n\\end{document}\n";
        let done = compile(&engine, &build, "paper.tex", None, bad, &[], TIME_LIMIT, &|_| {}).unwrap();
        assert_eq!(done.exit, Some(12));
        assert!(done.pdf.is_none());
        assert!(done.diagnostics.contains("error: paper.tex:4: Undefined control sequence"), "{}", done.diagnostics);
        assert!(done.diagnostics.contains("error: paper.tex:6: "), "{}", done.diagnostics);
        assert!(done.log.contains("! Undefined control sequence."), "{}", done.log);
        assert_eq!(fs::read(build.join(SHOWN)).unwrap(), shown);
        assert_eq!(synctex_of(&build.join(SHOWN)).unwrap(), record);
        assert_eq!(done.not_fetched, None);
    }

    #[test]
    fn tectonic_draws_a_circuit_with_quantikz2() {
        let Some(engine) = tectonic_engine() else { return };
        let dir = scratch();
        let first = circuit_picture(&engine, &dir, CIRCUIT, TIME_LIMIT).unwrap();
        assert!(first.starts_with(b"%PDF"));
        let bad = CIRCUIT.replace("\\gate{H}", "\\nosuchgate{H}");
        assert_eq!(circuit_picture(&engine, &dir, &bad, TIME_LIMIT).unwrap_err(), "Undefined control sequence.");
        // pdfLaTeX's picture of the same circuit is a folder of its own.
        if has_tex() {
            circuit_picture(&Engine::Installed, &dir, CIRCUIT, TIME_LIMIT).unwrap();
            assert_eq!(fs::read_dir(dir.join("circuits")).unwrap().count(), 3);
        }
    }

    #[test]
    fn tectonic_that_loops_is_stopped() {
        let Some(engine) = tectonic_engine() else { return };
        let dir = scratch();
        let looping = "\\documentclass{article}\n\\begin{document}\n\\def\\a{\\a}\\a\n\\end{document}\n";
        let start = Instant::now();
        let done = compile(&engine, &build_dir(&dir, "k", "loop.tex"), "loop.tex", None, looping, &[], Duration::from_secs(2), &|_| {}).unwrap();
        assert!(done.timed_out);
        assert_eq!(done.exit, None);
        assert!(start.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn the_choice_picks_the_engine() {
        let cache = Path::new("/c");
        let on_mac = installed();
        assert_eq!(engine("installed", cache).map(|e| e.name()), on_mac.then_some("pdflatex"));
        assert_eq!(engine("tectonic", cache).map(|e| e.name()), tectonic::program().map(|_| "tectonic"));
        let auto = engine("auto", cache).map(|e| e.name());
        assert_eq!(auto, if on_mac { Some("pdflatex") } else { tectonic::program().map(|_| "tectonic") });
        assert_eq!(info("nonsense", cache).choice, "auto");
    }

    #[test]
    fn the_copy_without_tectonic_uses_the_installed_tex() {
        let cache = Path::new("/c");
        let own = Some(PathBuf::from("/app/tectonic"));
        let name = |choice: &str, installed: bool, own: Option<PathBuf>| pick(choice, installed, own, cache).map(|e| e.name());
        // With it: each choice as picked.
        assert_eq!(name("auto", true, own.clone()), Some("pdflatex"));
        assert_eq!(name("auto", false, own.clone()), Some("tectonic"));
        assert_eq!(name("tectonic", true, own.clone()), Some("tectonic"));
        assert_eq!(name("installed", false, own), None);
        // Without it: QuTeX's own TeX, picked in the larger copy, falls back
        // on the installed one; with none installed there is no TeX.
        assert_eq!(name("tectonic", true, None), Some("pdflatex"));
        assert_eq!(name("tectonic", false, None), None);
        assert_eq!(name("auto", false, None), None);
    }
}
