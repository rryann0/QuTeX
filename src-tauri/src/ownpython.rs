//! QuTeX's own Python (v0.5 step 5; docs/SPEC.md, "QuTeX's own Python"):
//! Python 3.14 with Qiskit, Qiskit Aer and matplotlib, for a Mac without a
//! Python with Qiskit of its own. It is downloaded only when asked (his picks
//! of 2026-12-09), from where it is published: the Python from
//! python-build-standalone's GitHub releases, the packages' wheels from PyPI,
//! each file checked against the SHA-256 in `python/own.json`
//! (`scripts/own-python.ts` writes it). macOS's own curl, tar and unzip do the
//! fetching and unpacking.
//!
//! It lives in the app's data folder, `python/`: the Python's own folder
//! `python/python/`, matplotlib's settings `python/mplconfig/`, and
//! `python/qutex-own.json`, written last, saying it is whole and which list
//! it was made from. It is unpacked into `python.part/` and renamed, then set
//! up once (matplotlib's font list and Python's compiled files, about 15
//! seconds) so the first sphere is quick.
//!
//! It updates itself (his answer of 2026-12-10): when this QuTeX lists other
//! files than the ones it was made from, the new ones are fetched at the
//! start, the old one used meanwhile. Only for the setup is the old one moved
//! aside (`python.old/`), and put back if the new one fails.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, OnceLock};
use std::time::Duration;

use crate::python::{self, Python};

const OWN: &str = include_str!("../python/own.json");

#[derive(Deserialize, Debug)]
pub struct Download {
    pub file: String,
    pub url: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Deserialize, Debug)]
pub struct PythonFile {
    pub version: String,
    #[serde(flatten)]
    pub download: Download,
}

#[derive(Deserialize, Debug)]
pub struct Wheel {
    pub name: String,
    pub version: String,
    #[serde(flatten)]
    pub download: Download,
}

/// What `python/own.json` lists.
#[derive(Deserialize, Debug)]
pub struct Manifest {
    pub python: PythonFile,
    pub wheels: Vec<Wheel>,
    /// Paths inside the Python's folder taken out after unpacking.
    pub trim: Vec<String>,
    /// Bytes to download, all files together.
    pub size: u64,
    /// Bytes on disk once set up, as measured; shown before the download.
    pub disk: u64,
}

pub fn manifest() -> &'static Manifest {
    static M: OnceLock<Manifest> = OnceLock::new();
    M.get_or_init(|| serde_json::from_str(OWN).expect("python/own.json is QuTeX's own"))
}

impl Manifest {
    fn downloads(&self) -> Vec<&Download> {
        std::iter::once(&self.python.download).chain(self.wheels.iter().map(|w| &w.download)).collect()
    }
    /// "lib/python3.14": where the standard library and site-packages are.
    fn lib(&self) -> String {
        let mut parts = self.python.version.split('.');
        format!("lib/python{}.{}", parts.next().unwrap_or("3"), parts.next().unwrap_or("14"))
    }
}

// ---- Where it lives --------------------------------------------------------------

/// `<data>/python`: everything of QuTeX's own Python.
pub fn root(data: &Path) -> PathBuf {
    data.join("python")
}
fn staging(data: &Path) -> PathBuf {
    data.join("python.part")
}
/// The one downloaded before, while the update's setup runs.
fn aside(data: &Path) -> PathBuf {
    data.join("python.old")
}
fn program_in(root: &Path) -> PathBuf {
    root.join("python/bin/python3")
}
const WHOLE: &str = "qutex-own.json";
/// In the Python's own folder from unpacking on: a run of this Python gets
/// its own settings (`python::run`).
pub const TREE_MARK: &str = "qutex-own.txt";

/// What `qutex-own.json` keeps: the versions, the size on disk, and the
/// list it was made from (`list_id`).
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
struct Whole {
    python: String,
    qiskit: String,
    matplotlib: String,
    disk: u64,
    /// Empty in one made before updates were kept track of (2026-12-10).
    #[serde(default)]
    list: String,
}

/// Which list: the SHA-256 of its files' SHA-256s, in order.
fn list_id(m: &Manifest) -> String {
    let mut h = Sha256::new();
    for d in m.downloads() {
        h.update(d.sha256.as_bytes());
        h.update(b"\n");
    }
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

/// Made from the list this QuTeX has. One made before updates were kept
/// track of counts as current when its versions are the list's.
fn current(w: &Whole, m: &Manifest) -> bool {
    if w.list.is_empty() {
        return w.python == m.python.version && w.qiskit == qiskit_version(m);
    }
    w.list == list_id(m)
}

fn whole(data: &Path) -> Option<Whole> {
    let root = root(data);
    if !program_in(&root).is_file() {
        return None;
    }
    serde_json::from_str(&fs::read_to_string(root.join(WHOLE)).ok()?).ok()
}

/// QuTeX's own Python as a Python to run, once it is whole.
pub fn installed(data: &Path) -> Option<Python> {
    let w = whole(data)?;
    Some(Python { path: program_in(&root(data)).to_string_lossy().into_owned(), version: w.python, qiskit: w.qiskit, matplotlib: w.matplotlib, own: true })
}

// ---- Its state, for the page ----------------------------------------------------------

/// What the page is told (`OwnPython` in src/file/python.ts).
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Own {
    /// "absent", "downloading", "setting-up", "ready" or "failed".
    pub state: &'static str,
    pub got: u64,
    pub size: u64,
    pub disk: u64,
    pub python: String,
    pub qiskit: String,
    /// Why the download failed; when "ready", why the update failed.
    pub problem: Option<String>,
    /// Downloading or setting up an update: the one before is there until
    /// the setup.
    pub updating: bool,
    /// "ready", but made from another list than this QuTeX's: the update
    /// was stopped or failed, and comes at the next start.
    pub outdated: bool,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Phase {
    Idle,
    Downloading,
    SettingUp,
    Failed,
}

struct Work {
    phase: Phase,
    got: u64,
    problem: Option<String>,
    /// The work under way replaces one downloaded before.
    updating: bool,
    /// Why the last update failed (the one before is still used).
    update_problem: Option<String>,
    stop: Arc<AtomicBool>,
    curls: Vec<i32>,
}

static WORK: LazyLock<Mutex<Work>> =
    LazyLock::new(|| Mutex::new(Work { phase: Phase::Idle, got: 0, problem: None, updating: false, update_problem: None, stop: Arc::new(AtomicBool::new(false)), curls: Vec::new() }));

fn with_work<T>(f: impl FnOnce(&mut Work) -> T) -> T {
    let mut w = WORK.lock().unwrap_or_else(|e| e.into_inner());
    f(&mut w)
}

pub fn own(data: &Path) -> Own {
    let m = manifest();
    let (phase, got, problem, updating, update_problem) = with_work(|w| (w.phase, w.got, w.problem.clone(), w.updating, w.update_problem.clone()));
    let base = Own { state: "absent", got: 0, size: m.size, disk: m.disk, python: m.python.version.clone(), qiskit: qiskit_version(m), problem: None, updating: false, outdated: false };
    match phase {
        Phase::Downloading => Own { state: "downloading", got, updating, ..base },
        Phase::SettingUp => Own { state: "setting-up", got: m.size, updating, ..base },
        Phase::Failed => Own { state: "failed", problem, ..base },
        Phase::Idle => match whole(data) {
            Some(w) => {
                let outdated = !current(&w, m);
                Own { state: "ready", got: m.size, disk: w.disk, problem: if outdated { update_problem } else { None }, outdated, python: w.python, qiskit: w.qiskit, ..base }
            }
            None => base,
        },
    }
}

fn qiskit_version(m: &Manifest) -> String {
    m.wheels.iter().find(|w| w.name == "qiskit").map(|w| w.version.clone()).unwrap_or_default()
}

// ---- Downloading -------------------------------------------------------------------

const STOPPED: &str = "stopped";

/// The macOS major version, from "14.6.1".
fn major(version: &str) -> Option<u32> {
    version.trim().split('.').next()?.parse().ok()
}

/// The list is for Apple chips, and numpy's and scipy's wheels are for macOS
/// 14 and later.
fn macos_ok() -> Result<(), String> {
    if !cfg!(target_arch = "aarch64") {
        return Err("it needs a Mac with an Apple chip".into());
    }
    let out = Command::new("/usr/bin/sw_vers").arg("-productVersion").output().map_err(|e| e.to_string())?;
    match major(&String::from_utf8_lossy(&out.stdout)) {
        Some(n) if n >= 14 => Ok(()),
        _ => Err("it needs macOS 14 or later".into()),
    }
}

/// curl's exit code in plain words.
fn curl_problem(code: Option<i32>) -> String {
    match code {
        Some(6) | Some(7) => "there is no internet connection, or the server couldn’t be reached".into(),
        Some(28) => "the download stalled".into(),
        Some(22) => "the server refused a file".into(),
        Some(23) => "a file couldn’t be written: the disk may be full".into(),
        Some(n) => format!("curl stopped with code {n}"),
        None => STOPPED.into(),
    }
}

fn sha256_of(path: &Path) -> Result<String, String> {
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

fn kill_group(group: i32) {
    #[cfg(unix)]
    // SAFETY: killpg only sends a signal; the group is a curl this app started.
    unsafe {
        libc::killpg(group, libc::SIGKILL);
    }
    #[cfg(not(unix))]
    let _ = group;
}

/// Fetches one file with curl into `to`, stoppable.
fn fetch(d: &Download, to: &Path, stop: &AtomicBool) -> Result<(), String> {
    let mut command = Command::new("/usr/bin/curl");
    command
        .args(["-fL", "--silent", "--show-error", "--retry", "2", "--retry-delay", "1", "--connect-timeout", "15", "--speed-time", "30", "--speed-limit", "1024", "-o"])
        .arg(to)
        .arg(&d.url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    let mut child = command.spawn().map_err(|e| format!("curl couldn’t start: {e}"))?;
    let group = i32::try_from(child.id()).unwrap_or(0);
    with_work(|w| w.curls.push(group));
    let status = loop {
        if stop.load(Ordering::SeqCst) {
            kill_group(group);
        }
        match child.try_wait() {
            Ok(Some(s)) => break Some(s),
            Ok(None) => std::thread::sleep(Duration::from_millis(50)),
            Err(_) => break None,
        }
    };
    with_work(|w| w.curls.retain(|&g| g != group));
    if stop.load(Ordering::SeqCst) {
        return Err(STOPPED.into());
    }
    match status {
        Some(s) if s.success() => {}
        Some(s) => return Err(curl_problem(s.code())),
        None => return Err(curl_problem(None)),
    }
    let len = fs::metadata(to).map(|m| m.len()).unwrap_or(0);
    if len != d.size || sha256_of(to)? != d.sha256 {
        return Err(format!("{} wasn’t the file QuTeX expects", d.file));
    }
    Ok(())
}

/// Every file into `dir`, four at a time; `progress` hears the bytes so far.
fn fetch_all(m: &Manifest, dir: &Path, stop: &Arc<AtomicBool>, progress: &(dyn Fn(u64) + Sync)) -> Result<(), String> {
    let queue = Mutex::new(m.downloads());
    let failed: Mutex<Option<String>> = Mutex::new(None);
    std::thread::scope(|s| {
        for _ in 0..4 {
            s.spawn(|| {
                loop {
                    let next = queue.lock().ok().and_then(|mut q| q.pop());
                    let Some(d) = next else { break };
                    if stop.load(Ordering::SeqCst) {
                        break;
                    }
                    if let Err(e) = fetch(d, &dir.join(&d.file), stop) {
                        if let Ok(mut f) = failed.lock() {
                            f.get_or_insert(e);
                        }
                        stop.store(true, Ordering::SeqCst);
                        break;
                    }
                }
            });
        }
        // The bytes on disk so far, four times a second, while they come.
        s.spawn(|| {
            let mut last = u64::MAX;
            while !queue.lock().map(|q| q.is_empty()).unwrap_or(true) || with_work(|w| !w.curls.is_empty()) {
                let got = fs::read_dir(dir).map(|r| r.flatten().filter_map(|e| e.metadata().ok()).map(|m| m.len()).sum()).unwrap_or(0);
                if got != last {
                    last = got;
                    progress(got);
                }
                if stop.load(Ordering::SeqCst) {
                    break;
                }
                std::thread::sleep(Duration::from_millis(250));
            }
        });
    });
    let failed = failed.into_inner().unwrap_or(None);
    match failed {
        Some(e) => Err(e),
        None if stop.load(Ordering::SeqCst) => Err(STOPPED.into()),
        None => Ok(()),
    }
}

// ---- Unpacking -------------------------------------------------------------------------

fn run_tool(program: &str, args: &[&std::ffi::OsStr]) -> Result<(), String> {
    let out = Command::new(program).args(args).stdin(Stdio::null()).output().map_err(|e| format!("{program} couldn’t start: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(format!("{program} stopped: {}", String::from_utf8_lossy(&out.stderr).trim()))
    }
}

/// A wheel's `<name>.data/purelib` and `platlib` go into site-packages, as an
/// installer would put them; its scripts, headers and data aren't needed.
fn settle_data(site: &Path) -> Result<(), String> {
    let data: Vec<PathBuf> = fs::read_dir(site).map_err(|e| e.to_string())?.flatten().map(|e| e.path()).filter(|p| p.is_dir() && p.extension().is_some_and(|x| x == "data")).collect();
    for d in data {
        for lib in ["purelib", "platlib"] {
            for entry in fs::read_dir(d.join(lib)).into_iter().flatten().flatten() {
                let to = site.join(entry.file_name());
                if to.exists() {
                    return Err(format!("two wheels hold {}", to.display()));
                }
                fs::rename(entry.path(), &to).map_err(|e| e.to_string())?;
            }
        }
        fs::remove_dir_all(&d).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Takes out what Qiskit and matplotlib don't use (`trim` in own.json), Tk's
/// part of Python, and every `tests` folder in site-packages.
fn trim(tree: &Path, m: &Manifest) {
    for t in &m.trim {
        let p = tree.join(t);
        let _ = if p.is_dir() { fs::remove_dir_all(&p) } else { fs::remove_file(&p) };
    }
    let dynload = tree.join(m.lib()).join("lib-dynload");
    for e in fs::read_dir(&dynload).into_iter().flatten().flatten() {
        if e.file_name().to_string_lossy().starts_with("_tkinter") {
            let _ = fs::remove_file(e.path());
        }
    }
    fn tests(dir: &Path) {
        for e in fs::read_dir(dir).into_iter().flatten().flatten() {
            let p = e.path();
            if !e.file_type().is_ok_and(|t| t.is_dir()) {
                continue;
            }
            if e.file_name() == "tests" {
                let _ = fs::remove_dir_all(&p);
            } else {
                tests(&p);
            }
        }
    }
    tests(&tree.join(m.lib()).join("site-packages"));
}

fn unpack(m: &Manifest, downloads: &Path, part: &Path) -> Result<(), String> {
    run_tool("/usr/bin/tar", &["-xzf".as_ref(), downloads.join(&m.python.download.file).as_os_str(), "-C".as_ref(), part.as_os_str()])?;
    let tree = part.join("python");
    fs::write(tree.join(TREE_MARK), "QuTeX's own Python (src-tauri/src/ownpython.rs)\n").map_err(|e| e.to_string())?;
    let site = tree.join(m.lib()).join("site-packages");
    for w in &m.wheels {
        run_tool("/usr/bin/unzip", &["-q".as_ref(), "-o".as_ref(), downloads.join(&w.download.file).as_os_str(), "-d".as_ref(), site.as_os_str()])?;
    }
    settle_data(&site)?;
    trim(&tree, m);
    Ok(())
}

pub fn dir_size(dir: &Path) -> u64 {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| match e.file_type() {
            Ok(t) if t.is_dir() => dir_size(&e.path()),
            Ok(t) if t.is_file() => e.metadata().map(|m| m.len()).unwrap_or(0),
            _ => 0,
        })
        .sum()
}

// ---- The whole job -------------------------------------------------------------------

fn install(data: &Path, work: &Path, stop: &Arc<AtomicBool>, tell: &(dyn Fn() + Sync)) -> Result<(), String> {
    let m = manifest();
    macos_ok()?;
    let part = staging(data);
    let _ = fs::remove_dir_all(&part);
    let downloads = part.join("downloads");
    fs::create_dir_all(&downloads).map_err(|e| format!("couldn’t make its folder: {e}"))?;
    fetch_all(m, &downloads, stop, &|got| {
        with_work(|w| w.got = got);
        tell();
    })?;
    unpack(m, &downloads, &part)?;
    let _ = fs::remove_dir_all(&downloads);
    // The one before, if any, goes aside for the setup (matplotlib's font
    // list holds its files' paths, so the new one is set up where it stays).
    let (root, old) = (root(data), aside(data));
    let _ = fs::remove_dir_all(&old);
    if whole(data).is_some() {
        fs::rename(&root, &old).map_err(|e| format!("couldn’t move the one before aside: {e}"))?;
    } else {
        let _ = fs::remove_dir_all(&root);
    }
    let placed = (|| {
        fs::rename(&part, &root).map_err(|e| format!("couldn’t put it in place: {e}"))?;
        with_work(|w| w.phase = Phase::SettingUp);
        tell();
        let got = python::warm_up(&program_in(&root), work)?;
        let w = Whole { python: got.version, qiskit: got.qiskit, matplotlib: got.matplotlib, disk: dir_size(&root), list: list_id(m) };
        fs::write(root.join(WHOLE), serde_json::to_string_pretty(&w).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    })();
    match placed {
        Ok(()) => drop(fs::remove_dir_all(&old)),
        Err(_) => put_back(data),
    }
    placed
}

/// After an update that failed or was cut short: the one before goes back.
fn put_back(data: &Path) {
    let (root, old) = (root(data), aside(data));
    if old.exists() && whole(data).is_none() {
        let _ = fs::remove_dir_all(&root);
        let _ = fs::rename(&old, &root);
    }
}

/// Starts the download in the background; `tell` hears every change of
/// state and the bytes as they come. Refused while one is under way.
pub fn download(data: PathBuf, work: PathBuf, tell: impl Fn() + Send + Sync + 'static) -> Result<(), String> {
    let updating = whole(&data).is_some();
    let stop = with_work(|w| {
        if matches!(w.phase, Phase::Downloading | Phase::SettingUp) {
            return Err("QuTeX’s own Python is already on its way.".to_string());
        }
        w.phase = Phase::Downloading;
        w.got = 0;
        w.problem = None;
        w.updating = updating;
        w.update_problem = None;
        w.stop = Arc::new(AtomicBool::new(false));
        Ok(w.stop.clone())
    })?;
    tell();
    std::thread::spawn(move || {
        let done = install(&data, &work, &stop, &tell);
        if done.is_err() {
            let _ = fs::remove_dir_all(staging(&data));
            // A Python unpacked but not set up isn't whole: take it away.
            if whole(&data).is_none() {
                let _ = fs::remove_dir_all(root(&data));
            }
        }
        with_work(|w| {
            // An update that failed leaves the one before in use: it is
            // still ready, and says why in Settings.
            let failed = |e: String| if updating { (Phase::Idle, None, Some(e)) } else { (Phase::Failed, Some(e), None) };
            (w.phase, w.problem, w.update_problem) = match done {
                Ok(()) => (Phase::Idle, None, None),
                Err(e) if e == STOPPED => (Phase::Idle, None, None),
                Err(e) => failed(e),
            };
            w.got = 0;
            w.updating = false;
        });
        tell();
    });
    Ok(())
}

/// At the start: one made from another list than this QuTeX's is updated, in
/// the background (his answer of 2026-12-10). Says whether it started.
pub fn update_if_outdated(data: PathBuf, work: PathBuf, tell: impl Fn() + Send + Sync + 'static) -> bool {
    match whole(&data) {
        Some(w) if !current(&w, manifest()) => download(data, work, tell).is_ok(),
        _ => false,
    }
}

/// Stop: ends the download, keeping nothing of it.
pub fn stop() {
    let curls = with_work(|w| {
        w.stop.store(true, Ordering::SeqCst);
        w.curls.clone()
    });
    for g in curls {
        kill_group(g);
    }
}

/// At the start: takes away what a download cut short by quitting left (its
/// folder while it came, or a Python unpacked but not set up), and puts back
/// the one before an update cut short in its setup.
pub fn tidy(data: &Path) {
    // Under the lock, so a download can't start meanwhile.
    with_work(|w| {
        if w.phase != Phase::Idle {
            return;
        }
        let _ = fs::remove_dir_all(staging(data));
        put_back(data);
        let _ = fs::remove_dir_all(aside(data));
        if root(data).exists() && whole(data).is_none() {
            let _ = fs::remove_dir_all(root(data));
        }
    });
}

/// Remove: takes QuTeX's own Python off the Mac.
pub fn remove(data: &Path) -> Result<(), String> {
    if with_work(|w| w.phase == Phase::SettingUp) {
        return Err("QuTeX’s own Python is being set up: wait a moment, then remove it.".into());
    }
    stop();
    for _ in 0..100 {
        if with_work(|w| w.phase != Phase::Downloading) {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let _ = fs::remove_dir_all(staging(data));
    let _ = fs::remove_dir_all(aside(data));
    match fs::remove_dir_all(root(data)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("Couldn’t remove QuTeX’s own Python: {e}.")),
        _ => {
            with_work(|w| {
                if w.phase == Phase::Failed {
                    (w.phase, w.problem) = (Phase::Idle, None);
                }
                w.update_problem = None;
            });
            Ok(())
        }
    }
}

// ---- Which Python is used --------------------------------------------------------------

/// Settings' choice (his pick 3 of 2026-12-09): "auto" uses the user's own
/// Python with Qiskit when there is one, else QuTeX's own; "yours" and "own"
/// only that one.
pub fn resolve(choice: &str, yours: Option<Python>, own: Option<Python>) -> Option<Python> {
    match choice {
        "yours" => yours,
        "own" => own,
        _ => yours.or(own),
    }
}

pub const CHOICES: [&str; 3] = ["auto", "yours", "own"];

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> crate::scratch::Scratch {
        crate::scratch::scratch(&format!("ownpython-{name}"), true)
    }

    fn py(path: &str, own: bool) -> Python {
        Python { path: path.into(), version: "3".into(), qiskit: "2".into(), matplotlib: "3".into(), own }
    }

    #[test]
    fn the_list_is_whole_and_adds_up() {
        let m = manifest();
        assert_eq!(m.python.version, "3.14.11");
        assert_eq!(m.wheels.len(), 19);
        assert_eq!(m.downloads().iter().map(|d| d.size).sum::<u64>(), m.size);
        for d in m.downloads() {
            assert!(d.url.starts_with("https://"), "{}", d.url);
            assert_eq!(d.sha256.len(), 64);
            assert!(!d.file.contains('/'));
        }
        for name in ["qiskit", "qiskit-aer", "matplotlib", "numpy", "scipy"] {
            assert!(m.wheels.iter().any(|w| w.name == name), "{name}");
        }
        assert!(m.trim.iter().all(|t| !t.starts_with('/') && !t.contains("..")));
        assert_eq!(m.lib(), "lib/python3.14");
        assert_eq!(qiskit_version(m), "2.6.3");
    }

    #[test]
    fn automatic_takes_the_users_python_first() {
        let (y, o) = (py("/y", false), py("/o", true));
        assert_eq!(resolve("auto", Some(y.clone()), Some(o.clone())), Some(y.clone()));
        assert_eq!(resolve("auto", None, Some(o.clone())), Some(o.clone()));
        assert_eq!(resolve("yours", None, Some(o.clone())), None);
        assert_eq!(resolve("own", Some(y.clone()), None), None);
        assert_eq!(resolve("own", Some(y), Some(o.clone())), Some(o));
    }

    #[test]
    fn says_why_curl_stopped_and_reads_the_macos_version() {
        assert!(curl_problem(Some(6)).starts_with("there is no internet connection"));
        assert!(curl_problem(Some(7)).starts_with("there is no internet connection"));
        assert_eq!(curl_problem(Some(28)), "the download stalled");
        assert_eq!(curl_problem(None), STOPPED);
        assert_eq!(major("14.6.1\n"), Some(14));
        assert_eq!(major("27.2.1"), Some(27));
        assert_eq!(major(""), None);
    }

    #[test]
    fn a_wheels_library_folders_go_into_site_packages_and_the_rest_goes() {
        let s = scratch("data");
        let site = s.join("site");
        fs::create_dir_all(site.join("x-1.0.data/purelib/x2")).unwrap();
        fs::write(site.join("x-1.0.data/purelib/x2/__init__.py"), "").unwrap();
        fs::create_dir_all(site.join("x-1.0.data/scripts")).unwrap();
        fs::write(site.join("x-1.0.data/scripts/tool"), "").unwrap();
        fs::create_dir_all(site.join("x")).unwrap();
        settle_data(&site).unwrap();
        assert!(site.join("x2/__init__.py").is_file());
        assert!(!site.join("x-1.0.data").exists());
        assert!(site.join("x").is_dir());
    }

    #[test]
    fn trimming_takes_out_tk_idle_and_tests_and_keeps_the_rest() {
        let s = scratch("trim");
        let tree = s.join("python");
        let lib = tree.join("lib/python3.14");
        for d in ["idlelib", "tkinter", "lib-dynload", "site-packages/scipy/stats/tests", "site-packages/scipy/stats/_x", "site-packages/numpy/testing", "json"] {
            fs::create_dir_all(lib.join(d)).unwrap();
        }
        fs::write(lib.join("lib-dynload/_tkinter.cpython-314-darwin.so"), "").unwrap();
        fs::write(lib.join("lib-dynload/_json.cpython-314-darwin.so"), "").unwrap();
        fs::write(tree.join("lib/libtcl9.0.dylib"), "").unwrap();
        trim(&tree, manifest());
        assert!(!lib.join("idlelib").exists() && !lib.join("tkinter").exists());
        assert!(!lib.join("lib-dynload/_tkinter.cpython-314-darwin.so").exists());
        assert!(lib.join("lib-dynload/_json.cpython-314-darwin.so").exists());
        assert!(!tree.join("lib/libtcl9.0.dylib").exists());
        assert!(!lib.join("site-packages/scipy/stats/tests").exists());
        assert!(lib.join("site-packages/scipy/stats/_x").is_dir());
        assert!(lib.join("site-packages/numpy/testing").is_dir());
        assert!(lib.join("json").is_dir());
    }

    #[test]
    fn absent_until_whole_then_ready_with_its_versions() {
        let s = scratch("state");
        let data: &Path = &s;
        assert_eq!(own(data).state, "absent");
        assert_eq!(own(data).size, manifest().size);
        assert!(installed(data).is_none());
        let bin = root(data).join("python/bin");
        fs::create_dir_all(&bin).unwrap();
        fs::write(bin.join("python3"), "").unwrap();
        assert_eq!(own(data).state, "absent", "not whole without its record");
        let w = Whole { python: "3.14.11".into(), qiskit: "2.6.3".into(), matplotlib: "3.11.2".into(), disk: 5, list: list_id(manifest()) };
        fs::write(root(data).join(WHOLE), serde_json::to_string(&w).unwrap()).unwrap();
        let o = own(data);
        assert_eq!((o.state, o.disk, o.qiskit.as_str()), ("ready", 5, "2.6.3"));
        let p = installed(data).unwrap();
        assert!(p.own && p.path.ends_with("python/python/bin/python3"));
        remove(data).unwrap();
        assert_eq!(own(data).state, "absent");
        assert_eq!(dir_size(data), 0);
    }

    fn make(root: &Path, w: Option<&Whole>) {
        let bin = root.join("python/bin");
        fs::create_dir_all(&bin).unwrap();
        fs::write(bin.join("python3"), "").unwrap();
        if let Some(w) = w {
            fs::write(root.join(WHOLE), serde_json::to_string(w).unwrap()).unwrap();
        }
    }

    fn made_from(list: &str, qiskit: &str) -> Whole {
        Whole { python: "3.14.11".into(), qiskit: qiskit.into(), matplotlib: "3.11.2".into(), disk: 5, list: list.into() }
    }

    #[test]
    fn current_by_its_list_or_before_updates_by_its_versions() {
        let m = manifest();
        assert_eq!(list_id(m).len(), 64);
        assert!(current(&made_from(&list_id(m), "2.6.3"), m));
        assert!(!current(&made_from("older", "2.6.3"), m));
        assert!(current(&made_from("", "2.6.3"), m), "made before updates were kept track of, from this list");
        assert!(!current(&made_from("", "2.5.0"), m));
        let read: Whole = serde_json::from_str(r#"{"python":"3.14.11","qiskit":"2.6.3","matplotlib":"3.11.2","disk":5}"#).unwrap();
        assert!(read.list.is_empty() && current(&read, m));
    }

    #[test]
    fn one_from_another_list_is_ready_and_outdated() {
        let s = scratch("outdated");
        let data: &Path = &s;
        make(&root(data), Some(&made_from("older", "2.5.0")));
        let o = own(data);
        assert_eq!((o.state, o.outdated, o.qiskit.as_str(), o.updating), ("ready", true, "2.5.0", false));
        assert!(installed(data).is_some(), "used until the new one is set up");
        make(&root(data), Some(&made_from(&list_id(manifest()), "2.6.3")));
        assert!(!own(data).outdated);
    }

    #[test]
    fn an_update_cut_short_in_its_setup_puts_the_one_before_back() {
        let s = scratch("put-back");
        let data: &Path = &s;
        make(&aside(data), Some(&made_from("older", "2.5.0")));
        make(&root(data), None);
        tidy(data);
        assert_eq!(installed(data).map(|p| p.qiskit), Some("2.5.0".into()));
        assert!(!aside(data).exists());
        // Cut short after the new one was whole: the one before goes.
        make(&aside(data), Some(&made_from("older", "2.5.0")));
        fs::write(root(data).join(WHOLE), serde_json::to_string(&made_from(&list_id(manifest()), "2.6.3")).unwrap()).unwrap();
        tidy(data);
        assert_eq!(installed(data).map(|p| p.qiskit), Some("2.6.3".into()));
        assert!(!aside(data).exists());
    }

    #[test]
    fn a_file_is_checked_by_its_hash() {
        let s = scratch("hash");
        let f = s.join("a");
        fs::write(&f, "abc").unwrap();
        assert_eq!(sha256_of(&f).unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }
}
