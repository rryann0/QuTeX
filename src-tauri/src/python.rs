//! The user's own Python with Qiskit (decisions of 2026-12-05 and 2026-12-06,
//! v0.3 step 4): Bloch spheres are drawn by Qiskit's `plot_bloch_vector`
//! (`python/bloch.py`), and Qiskit code pasted or typed into the Circuit
//! menu's box is run (`python/qiskit_code.py`) for its circuits as OpenQASM 2.
//!
//! Which Python: the one picked in Settings; else the first of the places a
//! Mac usually keeps one (conda's, pyenv's, venvs in the home folder,
//! Homebrew's, python.org's) whose packages hold qiskit and matplotlib,
//! confirmed by running it. The search is remembered while the app runs.
//!
//! Each script runs in a new folder of its own under the app's cache, as the
//! current folder, so nothing beside it is imported; the folder goes when it
//! ends. A run is stopped after a minute.

use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use crate::files;

const BLOCH: &str = include_str!("../python/bloch.py");
const CODE: &str = include_str!("../python/qiskit_code.py");

/// How long a script may run: the first import of matplotlib on a new Python
/// builds its font list, which can take half a minute.
pub const TIME_LIMIT: Duration = Duration::from_secs(60);

/// What the page is told about a Python.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Python {
    pub path: String,
    pub version: String,
    pub qiskit: String,
    pub matplotlib: String,
    /// QuTeX's own Python (ownpython.rs, v0.5 step 5).
    pub own: bool,
}

/// Where conda keeps its Pythons, under the home folder or not.
const CONDA_HOME: [&str; 7] = ["anaconda3", "miniconda3", "miniforge3", "mambaforge", "opt/anaconda3", "opt/miniconda3", "micromamba"];
const CONDA_ELSEWHERE: [&str; 6] = [
    "/opt/anaconda3",
    "/opt/miniconda3",
    "/opt/homebrew/anaconda3",
    "/opt/homebrew/Caskroom/miniconda/base",
    "/opt/homebrew/Caskroom/miniforge/base",
    "/usr/local/anaconda3",
];

/// The folders inside `dir`, by name.
fn folders(dir: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = fs::read_dir(dir).map(|r| r.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect()).unwrap_or_default();
    out.sort();
    out
}

/// The Pythons to try, in order, that are there.
pub fn candidates(home: &Path) -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = CONDA_HOME.iter().map(|r| home.join(r)).chain(CONDA_ELSEWHERE.iter().map(PathBuf::from)).collect();
    let mut found = Vec::new();
    let mut add = |p: PathBuf| {
        if p.is_file() && !found.contains(&p) {
            found.push(p);
        }
    };
    for root in roots.drain(..) {
        // An environment of its own first: the base rarely has Qiskit.
        for env in folders(&root.join("envs")) {
            add(env.join("bin/python"));
        }
        add(root.join("bin/python"));
    }
    for v in folders(&home.join(".pyenv/versions")) {
        add(v.join("bin/python"));
    }
    for venv in [".venv", "venv", ".virtualenvs"] {
        let dir = home.join(venv);
        add(dir.join("bin/python"));
        for inner in folders(&dir) {
            add(inner.join("bin/python"));
        }
    }
    add(PathBuf::from("/opt/homebrew/bin/python3"));
    add(PathBuf::from("/usr/local/bin/python3"));
    for v in folders(Path::new("/Library/Frameworks/Python.framework/Versions")).into_iter().rev() {
        add(v.join("bin/python3"));
    }
    found
}

/// Whether the packages beside `python` (`<prefix>/lib/python3.*/site-packages`,
/// or the user's own in `~/Library/Python`) hold qiskit and matplotlib. A
/// quick look on disk before running anything.
fn has_packages(python: &Path, home: &Path) -> bool {
    let Some(prefix) = python.parent().and_then(Path::parent) else { return false };
    let mut sites: Vec<PathBuf> = folders(&prefix.join("lib")).into_iter().map(|l| l.join("site-packages")).collect();
    sites.extend(folders(&home.join("Library/Python")).into_iter().map(|v| v.join("lib/python/site-packages")));
    let holds = |name: &str| sites.iter().any(|s| s.join(name).join("__init__.py").is_file());
    holds("qiskit") && holds("matplotlib")
}

// ---- Running a script ------------------------------------------------------------

static RUNNING: Mutex<Vec<i32>> = Mutex::new(Vec::new());

fn stop_group(group: i32) {
    #[cfg(unix)]
    // SAFETY: killpg only sends a signal; the group is one this app started.
    unsafe {
        libc::killpg(group, libc::SIGKILL);
    }
    #[cfg(not(unix))]
    let _ = group;
}

/// Stops every script still running (the app is quitting).
pub fn stop_all() {
    for group in RUNNING.lock().map(|g| g.clone()).unwrap_or_default() {
        stop_group(group);
    }
}

/// A folder of a run's own under `work`, deleted when it ends.
struct Folder(PathBuf);
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn folder(work: &Path) -> Result<Folder, String> {
    static N: AtomicUsize = AtomicUsize::new(0);
    let dir = work.join(format!("run-{}-{}", std::process::id(), N.fetch_add(1, Ordering::SeqCst)));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).map_err(|e| format!("Couldn’t make a folder to run Python in: {e}."))?;
    Ok(Folder(dir))
}

/// What a run printed: its last line of output, and the end of what it said
/// on stderr.
struct Ran {
    answer: String,
    said: String,
}

const SAID_KEPT: usize = 2000;

fn tail(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_string();
    }
    let mut start = text.len() - max;
    while !text.is_char_boundary(start) {
        start += 1;
    }
    text[start..].to_string()
}

/// The Python's own folder when `python` is QuTeX's own (it holds
/// `ownpython::TREE_MARK` from unpacking on).
fn own_tree(python: &Path) -> Option<PathBuf> {
    let tree = python.parent()?.parent()?;
    tree.join(crate::ownpython::TREE_MARK).is_file().then(|| tree.to_path_buf())
}

/// Runs `python` with `args` in `dir`, for up to `limit`.
fn run(python: &Path, args: &[&str], dir: &Path, limit: Duration) -> Result<Ran, String> {
    let out_path = dir.join(".stdout");
    let err_path = dir.join(".stderr");
    let out = fs::File::create(&out_path).map_err(|e| e.to_string())?;
    let err = fs::File::create(&err_path).map_err(|e| e.to_string())?;
    let mut command = Command::new(python);
    command.args(args).current_dir(dir).env("MPLBACKEND", "Agg").env("PYTHONIOENCODING", "utf-8").stdin(Stdio::null()).stdout(out).stderr(err);
    match own_tree(python) {
        // QuTeX's own Python keeps its compiled files and matplotlib's
        // settings in its own folder, and reads nothing of the user's.
        Some(tree) => {
            let mpl = tree.parent().unwrap_or(&tree).join("mplconfig");
            command.env("MPLCONFIGDIR", mpl).env("PYTHONNOUSERSITE", "1").env_remove("PYTHONPATH").env_remove("PYTHONHOME").env_remove("PYTHONSTARTUP");
        }
        // The user's own: nothing written into it.
        None => {
            command.env("PYTHONDONTWRITEBYTECODE", "1");
        }
    }
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    let start = Instant::now();
    let mut child = command.spawn().map_err(|e| format!("Couldn’t start {}: {e}.", python.display()))?;
    let group = i32::try_from(child.id()).unwrap_or(0);
    if let Ok(mut running) = RUNNING.lock() {
        running.push(group);
    }
    let mut timed_out = false;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() > limit => {
                timed_out = true;
                stop_group(group);
                let _ = child.wait();
                break;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            Err(_) => break,
        }
    }
    if let Ok(mut running) = RUNNING.lock() {
        running.retain(|&g| g != group);
    }
    if timed_out {
        return Err(format!("Python ran for {} seconds without finishing, so QuTeX stopped it.", limit.as_secs()));
    }
    let text = |p: &Path| fs::read(p).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
    let printed = text(&out_path);
    let said = tail(text(&err_path).trim(), SAID_KEPT);
    let answer = printed.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("").to_string();
    Ok(Ran { answer, said })
}

/// The last line of what Python said on stderr: usually the error.
fn last_said(said: &str) -> &str {
    said.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("Python stopped without saying why.")
}

/// Why a program picked as Python gave no answer to the check, in plain
/// words: a package it lacks, Python's own last line, or that it doesn't
/// seem to be Python at all (python3.10-config beside the real one, say).
fn why_not(said: &str) -> String {
    let last = last_said(said);
    if let Some(name) = last.strip_prefix("ModuleNotFoundError: No module named ") {
        return format!("it has no {} package.", name.trim_matches(['\'', '"']));
    }
    if said.contains("Traceback (most recent call last)") {
        return last.to_string();
    }
    "it didn’t run as Python does, so it may not be one.".to_string()
}

const CHECK: &str = "import json, platform, qiskit, matplotlib; print(json.dumps({'version': platform.python_version(), 'qiskit': qiskit.__version__, 'matplotlib': matplotlib.__version__}))";

/// Runs `python` to see that it has qiskit and matplotlib, and which.
pub fn check(python: &Path, work: &Path) -> Result<Python, String> {
    if !python.is_file() {
        return Err("it isn’t there.".to_string());
    }
    let dir = folder(work)?;
    let ran = run(python, &["-c", CHECK], &dir.0, TIME_LIMIT)?;
    let v: serde_json::Value = serde_json::from_str(&ran.answer).map_err(|_| why_not(&ran.said))?;
    let field = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    Ok(Python { path: python.to_string_lossy().into_owned(), version: field("version"), qiskit: field("qiskit"), matplotlib: field("matplotlib"), own: false })
}

/// Sets QuTeX's own Python up once, right after it is unpacked (his pick 6 of
/// 2026-12-09): its packages imported and a sphere drawn, so matplotlib
/// builds its font list and Python compiles what it runs now, not at the
/// first sphere. Gives its versions.
pub fn warm_up(python: &Path, work: &Path) -> Result<Python, String> {
    let found = check(python, work).map_err(|e| format!("it didn’t run: {e}"))?;
    let dir = folder(work)?;
    let ran = run(python, &["-c", "import qiskit_aer, qiskit.qasm2; print('ok')"], &dir.0, TIME_LIMIT)?;
    if ran.answer != "ok" {
        return Err(format!("Qiskit Aer didn’t load: {}", last_said(&ran.said)));
    }
    let doc = dir.0.join("warm-up.tex");
    draw_bloch(python, &doc, "figures/warm-up.pdf", [0.0, 0.0, 1.0], work).map_err(|e| format!("it didn’t draw a sphere: {e}"))?;
    Ok(Python { own: true, ..found })
}

/// The first Python with qiskit and matplotlib among the candidates.
pub fn search(home: &Path, work: &Path) -> Option<Python> {
    let all = candidates(home);
    // Those that hold both packages on disk first, then the rest (a package
    // installed somewhere the quick look doesn't know).
    let (likely, rest): (Vec<_>, Vec<_>) = all.into_iter().partition(|p| has_packages(p, home));
    likely.iter().chain(rest.iter()).find_map(|p| check(p, work).ok())
}

/// The Python found while the app runs (None inside: none was), so the
/// search is made once until asked again.
static FOUND: Mutex<Option<Option<Python>>> = Mutex::new(None);

/// The Python picked in Settings, once seen to work, so it isn't started
/// again before every drawing just to be checked.
static CHECKED: Mutex<Option<Python>> = Mutex::new(None);

/// Keeps `python` as checked (Choose Python… has just checked it).
pub fn checked(python: &Python) {
    if let Ok(mut known) = CHECKED.lock() {
        *known = Some(python.clone());
    }
}

/// The Python to use: the one picked in Settings, else the one found.
/// `again`: search, or check the one picked, once more rather than use what
/// was known before.
pub fn current(picked: Option<&str>, home: &Path, work: &Path, again: bool) -> Result<Option<Python>, String> {
    if let Some(p) = picked {
        let mut known = CHECKED.lock().map_err(|e| e.to_string())?;
        if let Some(k) = known.as_ref().filter(|k| !again && k.path == p && Path::new(p).is_file()) {
            return Ok(Some(k.clone()));
        }
        let found = check(Path::new(p), work).map_err(|e| format!("The Python picked in Settings, {p}, can’t be used: {e}"))?;
        *known = Some(found.clone());
        return Ok(Some(found));
    }
    let mut found = FOUND.lock().map_err(|e| e.to_string())?;
    match found.as_ref() {
        Some(known) if !again => Ok(known.clone()),
        _ => {
            let now = search(home, work);
            *found = Some(now.clone());
            Ok(now)
        }
    }
}

// ---- Bloch spheres -------------------------------------------------------------

/// `figure` (as the figure names it) inside the document's folder, or why not:
/// QuTeX draws only into the document's own folder, and only a PDF.
fn inside(doc: &Path, figure: &str) -> Result<PathBuf, String> {
    let folder = doc.parent().ok_or("The document has no folder.")?;
    let rel = Path::new(figure);
    let plain = rel.components().all(|c| matches!(c, Component::Normal(_)));
    if !plain || !figure.ends_with(".pdf") {
        return Err(format!("QuTeX draws a Bloch sphere only as a PDF in the document’s folder, not as {figure}."));
    }
    Ok(folder.join(rel))
}

/// Draws the Bloch vector `v` with Qiskit into `figure` beside the document.
pub fn draw_bloch(python: &Path, doc: &Path, figure: &str, v: [f64; 3], work: &Path) -> Result<(), String> {
    let target = inside(doc, figure)?;
    // Kept to six decimals, a vector of length 1 can come out a little over.
    if v.iter().any(|x| !x.is_finite()) || v.iter().map(|x| x * x).sum::<f64>().sqrt() > 1.0 + 1e-5 {
        return Err("A Bloch vector is at most 1 long.".into());
    }
    let dir = folder(work)?;
    let script = dir.0.join("bloch.py");
    fs::write(&script, BLOCH).map_err(|e| e.to_string())?;
    let out = dir.0.join("out.pdf");
    let [x, y, z] = v.map(|n| format!("{n}"));
    let ran = run(python, &["bloch.py", "out.pdf", &x, &y, &z], &dir.0, TIME_LIMIT)?;
    let answer: serde_json::Value = serde_json::from_str(&ran.answer).map_err(|_| last_said(&ran.said).to_string())?;
    if let Some(e) = answer.get("error").and_then(|e| e.as_str()) {
        return Err(e.to_string());
    }
    let bytes = fs::read(&out).map_err(|e| format!("Qiskit made no PDF: {e}."))?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Couldn’t make the folder for {figure}: {e}."))?;
    }
    files::write_bytes(&target, &bytes).map(|_| ())
}

/// The first `figures/<stem>.pdf`, `figures/<stem>-2.pdf` … that no file
/// beside the document has and `taken` doesn't hold.
pub fn free_figure(doc: &Path, stem: &str, taken: &[String]) -> Result<String, String> {
    let folder = doc.parent().ok_or("The document has no folder.")?;
    if stem.is_empty() || !stem.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') {
        return Err(format!("Not a name for a figure’s file: {stem}"));
    }
    for n in 1..10_000 {
        let name = if n == 1 { format!("figures/{stem}.pdf") } else { format!("figures/{stem}-{n}.pdf") };
        if !taken.contains(&name) && !folder.join(&name).exists() {
            return Ok(name);
        }
    }
    Err("Too many figures with that name in figures/.".into())
}

// ---- Qiskit code -----------------------------------------------------------------

/// Runs Qiskit code and gives qiskit_code.py's answer, its JSON as text.
pub fn run_code(python: &Path, code: &str, work: &Path) -> Result<String, String> {
    let dir = folder(work)?;
    fs::write(dir.0.join("qiskit_code.py"), CODE).map_err(|e| e.to_string())?;
    fs::write(dir.0.join("pasted.py"), code).map_err(|e| e.to_string())?;
    let ran = run(python, &["qiskit_code.py", "pasted.py"], &dir.0, TIME_LIMIT)?;
    serde_json::from_str::<serde_json::Value>(&ran.answer).map_err(|_| last_said(&ran.said).to_string())?;
    Ok(ran.answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> crate::scratch::Scratch {
        crate::scratch::scratch(&format!("python-{name}"), true)
    }

    // This Mac's Python with Qiskit, when there is one; the tests that need
    // it say so and pass without it.
    fn python(work: &Path) -> Option<Python> {
        let home = PathBuf::from(std::env::var("HOME").ok()?);
        search(&home, work)
    }

    #[test]
    fn finds_conda_environments_first_and_skips_what_isnt_there() {
        let home = scratch("home");
        for p in ["anaconda3/bin/python", "anaconda3/envs/qk/bin/python", ".pyenv/versions/3.12.1/bin/python", ".venv/bin/python"] {
            fs::create_dir_all(home.join(p).parent().unwrap()).unwrap();
            fs::write(home.join(p), "").unwrap();
        }
        let found = candidates(&home);
        let mine: Vec<_> = found.iter().filter(|p| p.starts_with(&*home)).map(|p| p.strip_prefix(&*home).unwrap().to_path_buf()).collect();
        assert_eq!(
            mine,
            ["anaconda3/envs/qk/bin/python", "anaconda3/bin/python", ".pyenv/versions/3.12.1/bin/python", ".venv/bin/python"].map(PathBuf::from)
        );
    }

    #[test]
    fn looks_for_both_packages_on_disk() {
        let home = scratch("site");
        let python = home.join("env/bin/python");
        fs::create_dir_all(python.parent().unwrap()).unwrap();
        fs::write(&python, "").unwrap();
        let site = home.join("env/lib/python3.12/site-packages");
        fs::create_dir_all(site.join("qiskit")).unwrap();
        fs::write(site.join("qiskit/__init__.py"), "").unwrap();
        assert!(!has_packages(&python, &home));
        fs::create_dir_all(site.join("matplotlib")).unwrap();
        fs::write(site.join("matplotlib/__init__.py"), "").unwrap();
        assert!(has_packages(&python, &home));
    }

    #[test]
    fn a_python_that_isnt_there_or_lacks_qiskit_is_refused() {
        let work = scratch("check");
        assert_eq!(check(Path::new("/nowhere/bin/python"), &work).unwrap_err(), "it isn’t there.");
        // A script that runs but prints no answer.
        let fake = work.join("python");
        fs::write(&fake, "#!/bin/sh\necho \"ModuleNotFoundError: No module named 'qiskit'\" >&2\nexit 1\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&fake, fs::Permissions::from_mode(0o755)).unwrap();
            assert_eq!(check(&fake, &work).unwrap_err(), "it has no qiskit package.");
            // A program that isn't Python (python3.10-config, picked by mistake).
            fs::write(&fake, "#!/bin/sh\necho \"Usage: python3.10-config --prefix|--libs\" >&2\nexit 1\n").unwrap();
            assert_eq!(check(&fake, &work).unwrap_err(), "it didn’t run as Python does, so it may not be one.");
        }
    }

    #[test]
    fn a_script_that_runs_too_long_is_stopped() {
        let work = scratch("slow");
        let fake = work.join("python");
        fs::write(&fake, "#!/bin/sh\nsleep 30\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&fake, fs::Permissions::from_mode(0o755)).unwrap();
            let dir = folder(&work).unwrap();
            let start = Instant::now();
            let e = run(&fake, &[], &dir.0, Duration::from_millis(300)).err().unwrap();
            assert!(start.elapsed() < Duration::from_secs(5));
            assert!(e.contains("stopped it"));
        }
    }

    #[test]
    fn draws_only_a_pdf_inside_the_documents_folder() {
        let doc = Path::new("/a/paper/paper.tex");
        assert_eq!(inside(doc, "figures/bloch.pdf").unwrap(), PathBuf::from("/a/paper/figures/bloch.pdf"));
        for bad in ["../bloch.pdf", "/tmp/bloch.pdf", "figures/bloch.png", "figures/../../x.pdf"] {
            assert!(inside(doc, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_free_name_skips_files_there_and_names_taken() {
        let dir = scratch("free");
        let doc = dir.join("paper.tex");
        assert_eq!(free_figure(&doc, "bloch", &[]).unwrap(), "figures/bloch.pdf");
        fs::create_dir_all(dir.join("figures")).unwrap();
        fs::write(dir.join("figures/bloch.pdf"), "x").unwrap();
        assert_eq!(free_figure(&doc, "bloch", &[]).unwrap(), "figures/bloch-2.pdf");
        assert_eq!(free_figure(&doc, "bloch", &["figures/bloch-2.pdf".into()]).unwrap(), "figures/bloch-3.pdf");
        assert!(free_figure(&doc, "Bloch Sphere", &[]).is_err());
    }

    #[test]
    fn draws_a_sphere_with_its_vector_in_the_pdf() {
        let work = scratch("draw");
        let Some(py) = python(&work) else {
            eprintln!("No Python with Qiskit here; not drawn.");
            return;
        };
        let doc = work.join("paper.tex");
        draw_bloch(Path::new(&py.path), &doc, "figures/bloch.pdf", [0.0, 0.0, 1.0], &work).unwrap();
        let pdf = fs::read(work.join("figures/bloch.pdf")).unwrap();
        assert!(pdf.starts_with(b"%PDF-"));
        assert!(String::from_utf8_lossy(&pdf).contains("/Subject (QuTeX Bloch vector 0.0 0.0 1.0)"));
        // The same vector, the same bytes.
        draw_bloch(Path::new(&py.path), &doc, "figures/again.pdf", [0.0, 0.0, 1.0], &work).unwrap();
        assert_eq!(fs::read(work.join("figures/again.pdf")).unwrap(), pdf);
        assert!(draw_bloch(Path::new(&py.path), &doc, "figures/x.pdf", [1.0, 1.0, 0.0], &work).is_err());
        // Only the run's own folders were made in the work folder, and they went.
        let left: Vec<_> = fs::read_dir(&*work).unwrap().flatten().map(|e| e.file_name()).collect();
        assert_eq!(left, ["figures"]);
    }

    #[test]
    fn runs_qiskit_code_for_its_circuits() {
        let work = scratch("code");
        let Some(py) = python(&work) else {
            eprintln!("No Python with Qiskit here; not run.");
            return;
        };
        let code = "from qiskit import QuantumCircuit\nqc = QuantumCircuit(2)\nqc.h(0)\nqc.cx(0, 1)\nprint('not in the answer')\nalso = qc\n";
        let answer: serde_json::Value = serde_json::from_str(&run_code(Path::new(&py.path), code, &work).unwrap()).unwrap();
        let circuits = answer["circuits"].as_array().unwrap();
        assert_eq!(circuits.len(), 1);
        assert_eq!(circuits[0]["name"], "qc");
        assert!(circuits[0]["qasm"].as_str().unwrap().contains("cx q[0],q[1];"));
        let broken: serde_json::Value = serde_json::from_str(&run_code(Path::new(&py.path), "from qiskit import QuantumCircuit\nqc = QuantumCircuit(1)\nqc.h(3)\n", &work).unwrap()).unwrap();
        assert_eq!(broken["line"], 3);
        assert!(broken["error"].as_str().unwrap().starts_with("CircuitError"));
    }
}
