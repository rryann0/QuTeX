//! The app's back end: kept thin (docs/RESEARCH.md). It reads and writes
//! `.tex` files, keeps recovery copies and the app's settings, runs latexmk
//! or the bundled Tectonic, keeps a window for each document (windows.rs),
//! opens the PDF windows, makes the menus, copies text to the pasteboard and
//! runs Git for Git sync (git.rs, keychain.rs). Everything about LaTeX, about
//! when to save and when to compile lives in the TypeScript front end
//! (src/latex/, src/file/, src/compile/).

mod compile;
#[cfg(test)]
mod scratch;
mod files;
pub mod git;
pub mod gitapp;
pub mod github;
mod images;
pub mod keychain;
mod manage;
mod ownpython;
mod pasteboard;
mod python;
#[cfg(target_os = "macos")]
mod quit;
mod recovery;
mod settings;
mod tectonic;
mod windows;

use std::path::{Path, PathBuf};
use tauri::menu::{AboutMetadata, CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

/// The text of a UTF-8 file, exactly as stored, and its stamp.
#[tauri::command]
fn read_tex(path: String) -> Result<files::Opened, String> {
    files::read_tex(Path::new(&path))
}

/// Saves a file, replacing it in one step. Gives the saved file's stamp.
#[tauri::command]
fn write_tex(path: String, contents: String) -> Result<String, String> {
    files::write_tex(Path::new(&path), &contents)
}

/// The file's stamp now, or nothing when there is no file.
#[tauri::command]
fn file_stamp(path: String) -> Result<Option<String>, String> {
    files::stamp(Path::new(&path))
}

/// A new, empty file that the document brings in with `\input`.
#[tauri::command]
fn make_tex(path: String) -> Result<(), String> {
    files::make_tex(Path::new(&path))
}

/// The documents near a chapter opened by itself, to find the one it is in.
#[tauri::command]
async fn documents_near<R: Runtime>(app: AppHandle<R>, path: String) -> Vec<files::Near> {
    files::documents_near(Path::new(&path), app.path().home_dir().ok().as_deref())
}

fn recovery_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("recovery"))
}

fn settings_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

#[tauri::command]
fn keep_recovery<R: Runtime>(app: AppHandle<R>, path: String, base: String, text: String) -> Result<(), String> {
    recovery::keep(&recovery_dir(&app)?, &path, &base, &text)
}

#[tauri::command]
fn discard_recovery<R: Runtime>(app: AppHandle<R>, path: String) -> Result<(), String> {
    recovery::discard(&recovery_dir(&app)?, &path)
}

#[tauri::command]
fn recoveries<R: Runtime>(app: AppHandle<R>) -> Result<Vec<recovery::Recovery>, String> {
    Ok(recovery::list(&recovery_dir(&app)?))
}

#[tauri::command]
fn autosave_setting<R: Runtime>(app: AppHandle<R>) -> bool {
    settings_dir(&app).map(|d| settings::load(&d).autosave).unwrap_or(true)
}

/// Settings' Autosave tickbox: saved, the File menu's tick set to match, and
/// every window told, as the menu item does.
#[tauri::command]
fn set_autosave_setting<R: Runtime>(app: AppHandle<R>, on: bool) -> Result<(), String> {
    settings::change(&settings_dir(&app)?, |s| s.autosave = on)?;
    if let Some(item) = app.try_state::<AutosaveItem<R>>() {
        let _ = item.0.set_checked(on);
    }
    app.emit("autosave-changed", on).map_err(|e| e.to_string())
}

/// Settings' "Layout for documents": "document", "page" or "panes".
#[tauri::command]
fn layout_setting<R: Runtime>(app: AppHandle<R>) -> String {
    settings_dir(&app).map(|d| settings::load(&d).layout_mode).unwrap_or_else(|_| settings::LAYOUT_MODES[0].into())
}

#[tauri::command]
fn set_layout_setting<R: Runtime>(app: AppHandle<R>, mode: String) -> Result<(), String> {
    if !settings::LAYOUT_MODES.contains(&mode.as_str()) {
        return Err(format!("Not a layout setting: {mode}."));
    }
    settings::change(&settings_dir(&app)?, |s| s.layout_mode = mode)
}

/// The PDF header's Follow cursor (v0.5 step 3): one for every document, so
/// every window is told when one switches it.
#[tauri::command]
fn follow_setting<R: Runtime>(app: AppHandle<R>) -> bool {
    settings_dir(&app).map(|d| settings::load(&d).follow_cursor).unwrap_or(true)
}

#[tauri::command]
fn set_follow_setting<R: Runtime>(app: AppHandle<R>, on: bool) -> Result<(), String> {
    settings::change(&settings_dir(&app)?, |s| s.follow_cursor = on)?;
    app.emit("follow-changed", on).map_err(|e| e.to_string())
}

/// Settings' "Put in the symbol alone", for the |ψ⟩ menu (v0.2 step 4). The
/// menu reads it each time it opens.
#[tauri::command]
fn ket_symbols_setting<R: Runtime>(app: AppHandle<R>) -> bool {
    settings_dir(&app).map(|d| settings::load(&d).ket_symbols).unwrap_or(false)
}

#[tauri::command]
fn set_ket_symbols_setting<R: Runtime>(app: AppHandle<R>, on: bool) -> Result<(), String> {
    settings::change(&settings_dir(&app)?, |s| s.ket_symbols = on)
}

/// A document in the home screen's Recent: its folder (with `~` for the home
/// folder) and when it was last changed.
#[derive(serde::Serialize)]
struct RecentFile {
    path: String,
    folder: String,
    /// Milliseconds since 1970.
    modified: Option<u64>,
}

/// Where Open… and Save start: the folder of the newest document in Recent
/// that is still there, else Documents, else the home folder. Without it
/// macOS starts in whatever folder the app's last dialog was in, and after
/// Choose Python… that is a Python's bin folder (found in the real app,
/// v0.5 step 1), where a paper could be saved without noticing.
#[tauri::command]
fn start_folder<R: Runtime>(app: AppHandle<R>) -> Option<String> {
    let recent = settings_dir(&app).map(|d| settings::load(&d).recent).unwrap_or_default();
    let home = app.path().home_dir().ok();
    start_folder_of(recent.iter().map(|r| Path::new(&r.path)), home.as_deref()).map(|p| p.display().to_string())
}

fn start_folder_of<'a>(mut recent: impl Iterator<Item = &'a Path>, home: Option<&Path>) -> Option<std::path::PathBuf> {
    if let Some(parent) = recent.find(|p| p.is_file()).and_then(Path::parent) {
        return Some(parent.to_path_buf());
    }
    let home = home?;
    let documents = home.join("Documents");
    Some(if documents.is_dir() { documents } else { home.to_path_buf() })
}

fn millis(t: std::time::SystemTime) -> Option<u64> {
    t.duration_since(std::time::UNIX_EPOCH).ok().map(|d| d.as_millis() as u64)
}

/// The documents opened last, newest first; files moved or deleted since are
/// left out.
#[tauri::command]
fn recent_files<R: Runtime>(app: AppHandle<R>) -> Vec<RecentFile> {
    let Ok(dir) = settings_dir(&app) else { return Vec::new() };
    let home = app.path().home_dir().ok();
    settings::load(&dir)
        .recent
        .into_iter()
        .filter_map(|r| {
            let path = Path::new(&r.path);
            let meta = std::fs::metadata(path).ok().filter(|m| m.is_file())?;
            let parent = path.parent().unwrap_or(Path::new("/"));
            let folder = match home.as_deref().and_then(|h| parent.strip_prefix(h).ok()) {
                Some(rest) if rest.as_os_str().is_empty() => "~".into(),
                Some(rest) => format!("~/{}", rest.display()),
                None => parent.display().to_string(),
            };
            Some(RecentFile { modified: meta.modified().ok().and_then(millis), path: r.path, folder })
        })
        .collect()
}

/// Puts a document first in Recent (it was just opened or saved there).
#[tauri::command]
fn remember_recent<R: Runtime>(app: AppHandle<R>, path: String) -> Result<(), String> {
    let now = millis(std::time::SystemTime::now()).unwrap_or(0);
    settings::change(&settings_dir(&app)?, |s| s.remember(&path, now))
}

// ---- The home screen's Recent menu (manage.rs; v0.4 step 4's follow-up) ----

/// What became of a file action: done (the file's path now), or asked of the
/// window that shows the file, which does it once it has the file in hand.
#[derive(serde::Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Done {
    Done { path: String },
    Elsewhere,
}

/// The window other than `window` that shows the file at `path`.
fn shown_elsewhere<R: Runtime>(app: &AppHandle<R>, window: &str, path: &str) -> Option<String> {
    let key = windows::key_of(path);
    windows::registry(app).showing(&key).filter(|l| l != window)
}

/// Recent changed: the home window reads it again, and Settings its samples.
fn recent_changed<R: Runtime>(app: &AppHandle<R>) {
    let _ = app.emit("recent-changed", ());
}

/// Show in Finder.
#[tauri::command]
async fn reveal_file(path: String) -> Result<(), String> {
    manage::reveal(Path::new(&path))
}

/// The name of the PDF Compile put beside the document, if there is one.
#[tauri::command]
fn pdf_beside(path: String) -> Option<String> {
    let pdf = manage::pdf_beside(Path::new(&path));
    pdf.is_file().then(|| files::name(&pdf))
}

/// Rename…: the document (and the PDF beside it) gets the name `name`, and
/// Recent, its layout and a window that shows it follow. A window that shows
/// it does the renaming itself, so nothing it saves or looks at goes to the
/// old name meanwhile; a name that can't be used is refused first, here.
#[tauri::command]
async fn rename_file<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, path: String, name: String) -> Result<Done, String> {
    manage::rename_target(Path::new(&path), &name)?;
    if let Some(other) = shown_elsewhere(&app, window.label(), &path) {
        app.emit_to(other.as_str(), "rename-asked", name).map_err(|e| e.to_string())?;
        return Ok(Done::Elsewhere);
    }
    let from = windows::key_of(&path);
    let to = manage::rename(Path::new(&path), &name)?.to_string_lossy().into_owned();
    settings::change(&settings_dir(&app)?, |s| s.moved(&path, &to))?;
    windows::registry(&app).rekey(&from, windows::key_of(&to));
    recent_changed(&app);
    Ok(Done::Done { path: to })
}

/// Duplicate: a copy beside it, first in Recent.
#[tauri::command]
async fn duplicate_file<R: Runtime>(app: AppHandle<R>, path: String) -> Result<String, String> {
    let copy = manage::duplicate(Path::new(&path))?.to_string_lossy().into_owned();
    let now = millis(std::time::SystemTime::now()).unwrap_or(0);
    settings::change(&settings_dir(&app)?, |s| s.remember(&copy, now))?;
    recent_changed(&app);
    Ok(copy)
}

/// Move to Trash…, asked first by the page: the document, and with `with_pdf`
/// the PDF beside it. A window that shows it closes first, asking about its
/// unsaved changes as closing does, then does this itself.
#[tauri::command]
async fn trash_file<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, path: String, with_pdf: bool) -> Result<Done, String> {
    if let Some(other) = shown_elsewhere(&app, window.label(), &path) {
        windows::bring(&app, &other);
        app.emit_to(other.as_str(), "trash-asked", with_pdf).map_err(|e| e.to_string())?;
        return Ok(Done::Elsewhere);
    }
    manage::trash(Path::new(&path))?;
    let pdf = manage::pdf_beside(Path::new(&path));
    if with_pdf && pdf.is_file() {
        manage::trash(&pdf)?;
    }
    settings::change(&settings_dir(&app)?, |s| {
        s.forget(&path);
        s.layouts.remove(&path);
    })?;
    recent_changed(&app);
    Ok(Done::Done { path })
}

/// Remove from Recent.
#[tauri::command]
fn forget_recent<R: Runtime>(app: AppHandle<R>, path: String) -> Result<(), String> {
    settings::change(&settings_dir(&app)?, |s| s.forget(&path))?;
    recent_changed(&app);
    Ok(())
}

/// The samples taken off the home screen.
#[tauri::command]
fn hidden_samples<R: Runtime>(app: AppHandle<R>) -> Vec<String> {
    settings_dir(&app).map(|d| settings::load(&d).hidden_samples).unwrap_or_default()
}

/// Remove from Recent, for a sample.
#[tauri::command]
fn hide_sample<R: Runtime>(app: AppHandle<R>, name: String) -> Result<(), String> {
    settings::change(&settings_dir(&app)?, |s| {
        if !s.hidden_samples.contains(&name) {
            s.hidden_samples.push(name);
        }
    })?;
    recent_changed(&app);
    Ok(())
}

/// Settings' "Show the samples": both, or neither.
#[tauri::command]
fn show_samples<R: Runtime>(app: AppHandle<R>, on: bool, all: Vec<String>) -> Result<(), String> {
    settings::change(&settings_dir(&app)?, |s| s.hidden_samples = if on { Vec::new() } else { all })?;
    recent_changed(&app);
    Ok(())
}

/// Open in New Window, for a sample.
#[tauri::command]
async fn open_sample_window<R: Runtime>(app: AppHandle<R>, name: String) -> Result<(), String> {
    windows::open_sample(&app, &name)
}

/// The layout the document at `path` was last switched to, if it was.
#[tauri::command]
fn layout_for<R: Runtime>(app: AppHandle<R>, path: String) -> Option<String> {
    settings::load(&settings_dir(&app).ok()?).layouts.get(&path).cloned()
}

#[tauri::command]
fn remember_layout<R: Runtime>(app: AppHandle<R>, path: String, layout: String) -> Result<(), String> {
    settings::change(&settings_dir(&app)?, |s| {
        s.layouts.insert(path, layout);
    })
}

fn cache_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path().app_cache_dir().map_err(|e| e.to_string())
}

/// Settings' "TeX" (v0.4 step 2): "auto", "installed" or "tectonic".
fn tex_choice<R: Runtime>(app: &AppHandle<R>) -> String {
    settings_dir(app).map(|d| settings::load(&d).tex).unwrap_or_else(|_| compile::TEX_CHOICES[0].into())
}

/// Which TeX compiles, as Settings picks it, and whether it is there.
#[tauri::command]
async fn tex_info<R: Runtime>(app: AppHandle<R>) -> Result<compile::TexInfo, String> {
    let (choice, cache) = (tex_choice(&app), cache_dir(&app)?);
    tauri::async_runtime::spawn_blocking(move || compile::info(&choice, &cache)).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn set_tex_setting<R: Runtime>(app: AppHandle<R>, choice: String) -> Result<(), String> {
    if !compile::TEX_CHOICES.contains(&choice.as_str()) {
        return Err(format!("Not a TeX setting: {choice}."));
    }
    settings::change(&settings_dir(&app)?, |s| s.tex = choice)?;
    // Every document window looks again at which TeX compiles.
    app.emit("tex-changed", ()).map_err(|e| e.to_string())
}

fn engine_now<R: Runtime>(app: &AppHandle<R>) -> Result<compile::Engine, String> {
    compile::engine(&tex_choice(app), &cache_dir(app)?).ok_or_else(|| "TeX isn’t installed.".into())
}

/// How many TeX files Tectonic has fetched in the compile running now, for
/// the toolbar's "Downloading…" (v0.4 step 2).
#[derive(Clone, serde::Serialize)]
struct Fetching {
    key: String,
    files: usize,
}

/// Compiles the document's text as the window shows it. `key` names its
/// build folder (the file's path, or "sample"); `folder` is the document's
/// folder, where TeX looks for the files it reads; `files` are the ones it
/// brings in that the window shows. How many files Tectonic has fetched goes
/// to the window that asked.
#[tauri::command]
async fn compile<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    key: String,
    name: String,
    folder: Option<String>,
    text: String,
    files: Option<Vec<compile::InputFile>>,
) -> Result<compile::Compiled, String> {
    let build = compile::build_dir(&cache_dir(&app)?, &key, &name);
    let engine = engine_now(&app)?;
    let label = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let fetching = |files: usize| drop(app.emit_to(label.as_str(), "tex-fetching", Fetching { key: key.clone(), files }));
        compile::compile(&engine, &build, &name, folder.as_deref().map(Path::new), &text, &files.unwrap_or_default(), compile::TIME_LIMIT, &fetching)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The bytes of a PDF the app made, for pdf.js.
#[tauri::command]
async fn read_pdf<R: Runtime>(app: AppHandle<R>, path: String) -> Result<tauri::ipc::Response, String> {
    let path = PathBuf::from(path);
    if !compile::is_shown_pdf(&cache_dir(&app)?, &path) {
        return Err("Not a PDF QuTeX made.".into());
    }
    let bytes = tauri::async_runtime::spawn_blocking(move || std::fs::read(path))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Couldn’t read the PDF: {e}."))?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// The SyncTeX record of a PDF the app shows (`pdf` is its path), gzipped,
/// for going between the PDF and the blocks (v0.5 step 3).
#[tauri::command]
async fn read_synctex<R: Runtime>(app: AppHandle<R>, pdf: String) -> Result<tauri::ipc::Response, String> {
    let pdf = PathBuf::from(pdf);
    if !compile::is_shown_pdf(&cache_dir(&app)?, &pdf) {
        return Err("Not a PDF QuTeX made.".into());
    }
    let bytes = tauri::async_runtime::spawn_blocking(move || compile::synctex_of(&pdf)).await.map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// The bytes of the image an image figure names, for its block (images.rs):
/// `doc` is the document's path, `search` its `\graphicspath` folders.
/// "missing" when there is none.
#[tauri::command]
async fn read_image(doc: String, path: String, search: Vec<String>) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || images::read(Path::new(&doc), &path, &search))
        .await
        .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Copies the image file at `from` into `figures/` beside the document at
/// `doc`, as `<stem>.<ext>` (images.rs). Gives the path the figure names and
/// whether that file was already there.
#[tauri::command]
async fn import_image(doc: String, from: String, stem: String, ext: String) -> Result<images::Imported, String> {
    tauri::async_runtime::spawn_blocking(move || images::import(Path::new(&doc), images::Source::File(Path::new(&from)), &stem, &ext, false))
        .await
        .map_err(|e| e.to_string())?
}

/// The same for an image's bytes (pasted): the body is the bytes, and the
/// headers say the rest, each as `encodeURIComponent` wrote it.
#[tauri::command]
async fn save_image(request: tauri::ipc::Request<'_>) -> Result<images::Imported, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("No image came with the request.".into());
    };
    let header = |name: &str| -> Result<String, String> {
        let v = request.headers().get(name).and_then(|v| v.to_str().ok()).ok_or(format!("No {name} came with the image."))?;
        percent_decode(v)
    };
    let (doc, stem, ext, kind) = (header("x-doc")?, header("x-stem")?, header("x-ext")?, header("x-kind")?);
    let numbered = header("x-numbered")? == "yes";
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || images::import(Path::new(&doc), images::Source::Bytes(&bytes, &kind), &stem, &ext, numbered))
        .await
        .map_err(|e| e.to_string())?
}

/// Undoes `encodeURIComponent`.
fn percent_decode(s: &str) -> Result<String, String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()).ok_or("A header isn’t encoded right.")?;
            out.push(hex);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "A header isn’t UTF-8.".into())
}

/// A circuit's picture for its block: `text` is the circuit on a page of its
/// own; the PDF's bytes come back, or why TeX couldn't draw it.
#[tauri::command]
async fn compile_circuit<R: Runtime>(app: AppHandle<R>, text: String) -> Result<tauri::ipc::Response, String> {
    let cache = cache_dir(&app)?;
    let engine = engine_now(&app)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || compile::circuit_picture(&engine, &cache, &text, compile::TIME_LIMIT))
        .await
        .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Copy as quantikz: puts the text on the pasteboard.
#[tauri::command]
fn copy_text(text: String) -> Result<(), String> {
    pasteboard::copy(&text)
}

/// Copies the PDF shown next to the `.tex` it was made from.
#[tauri::command]
async fn place_pdf<R: Runtime>(app: AppHandle<R>, pdf: String, tex: String) -> Result<(), String> {
    let pdf = PathBuf::from(pdf);
    if !compile::is_shown_pdf(&cache_dir(&app)?, &pdf) {
        return Err("Not a PDF QuTeX made.".into());
    }
    tauri::async_runtime::spawn_blocking(move || compile::place(&pdf, Path::new(&tex)))
        .await
        .map_err(|e| e.to_string())?
}

// ---- The user's Python (python.rs; v0.3 step 4), or QuTeX's own (ownpython.rs; v0.5 step 5) ----

fn python_work<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    Ok(cache_dir(app)?.join("python"))
}

/// Where QuTeX's own Python is kept: `python/` in the app's data folder.
fn data_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

fn home() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default()
}

/// The Python for Bloch spheres and Qiskit code, as Settings' choice has it:
/// the user's own (`yours`: the one picked in Settings, or the one found) or
/// QuTeX's own. `picked` says whether the user's was picked; `problem` why
/// the picked one can't be used; `home` lets the page write paths with `~`.
#[derive(serde::Serialize)]
struct PythonStatus {
    python: Option<python::Python>,
    picked: Option<String>,
    problem: Option<String>,
    home: String,
    choice: String,
    yours: Option<python::Python>,
    own: ownpython::Own,
}

fn python_now<R: Runtime>(app: &AppHandle<R>, again: bool) -> Result<PythonStatus, String> {
    let s = settings::load(&settings_dir(app)?);
    let (work, data) = (python_work(app)?, data_dir(app)?);
    let (yours, problem) = match python::current(s.python.as_deref(), &home(), &work, again) {
        Ok(yours) => (yours, None),
        Err(problem) => (None, Some(problem)),
    };
    let python = ownpython::resolve(&s.python_choice, yours.clone(), ownpython::installed(&data));
    // A picked Python that can't be used matters only when it would be.
    let problem = problem.filter(|_| s.python_choice != "own");
    Ok(PythonStatus { python, picked: s.python, problem, home: home().to_string_lossy().into_owned(), choice: s.python_choice, yours, own: ownpython::own(&data) })
}

fn python_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let status = python_now(app, false)?;
    match status.python {
        Some(p) => Ok(PathBuf::from(p.path)),
        None => Err(status.problem.unwrap_or_else(|| "no-python".into())),
    }
}

/// Which Python is used; `again`: look for one again.
#[tauri::command]
async fn python_status<R: Runtime>(app: AppHandle<R>, again: bool) -> Result<PythonStatus, String> {
    tauri::async_runtime::spawn_blocking(move || python_now(&app, again)).await.map_err(|e| e.to_string())?
}

/// Choose Python…: uses the Python at `path` from now on, once it is seen to
/// have Qiskit and matplotlib.
#[tauri::command]
async fn pick_python<R: Runtime>(app: AppHandle<R>, path: String) -> Result<python::Python, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let found = python::check(Path::new(&path), &python_work(&app)?)?;
        settings::change(&settings_dir(&app)?, |s| {
            s.python = Some(path);
            // Picked by hand, it is the one to use, even over QuTeX's own.
            if s.python_choice == "own" {
                s.python_choice = "yours".into();
            }
        })?;
        python::checked(&found);
        drop(app.emit("python-changed", ()));
        Ok(found)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Forgets the Python picked in Settings, so one is looked for again.
#[tauri::command]
fn forget_python<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    settings::change(&settings_dir(&app)?, |s| s.python = None)?;
    app.emit("python-changed", ()).map_err(|e| e.to_string())
}

/// Settings' Python choice: "auto", "yours" or "own". Every window looks
/// again at which Python it uses.
#[tauri::command]
fn set_python_choice<R: Runtime>(app: AppHandle<R>, choice: String) -> Result<(), String> {
    if !ownpython::CHOICES.contains(&choice.as_str()) {
        return Err(format!("Not a Python setting: {choice}."));
    }
    settings::change(&settings_dir(&app)?, |s| s.python_choice = choice)?;
    app.emit("python-changed", ()).map_err(|e| e.to_string())
}

/// Download Python (his picks of 2026-12-09): fetches QuTeX's own Python in
/// the background. Every window hears "own-python" with its state as it
/// changes, and the bytes as they come.
#[tauri::command]
fn own_python_download<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let (data, work) = (data_dir(&app)?, python_work(&app)?);
    let at = data.clone();
    ownpython::download(data, work, move || drop(app.emit("own-python", ownpython::own(&at))))
}

/// Stop: ends the download, keeping nothing of it.
#[tauri::command]
fn own_python_stop() {
    ownpython::stop();
}

/// Settings' Remove: takes QuTeX's own Python off this Mac.
#[tauri::command]
async fn own_python_remove<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let data = data_dir(&app)?;
        ownpython::remove(&data)?;
        drop(app.emit("own-python", ownpython::own(&data)));
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Draws a Bloch sphere for the vector (x, y, z) into `figure` beside the
/// document at `doc`. "no-python" when there is no Python with Qiskit.
#[tauri::command]
async fn draw_bloch<R: Runtime>(app: AppHandle<R>, doc: String, figure: String, x: f64, y: f64, z: f64) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let py = python_path(&app)?;
        python::draw_bloch(&py, Path::new(&doc), &figure, [x, y, z], &python_work(&app)?)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Runs Qiskit code for its circuits: qiskit_code.py's answer as JSON.
#[tauri::command]
async fn run_qiskit<R: Runtime>(app: AppHandle<R>, code: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let py = python_path(&app)?;
        python::run_code(&py, &code, &python_work(&app)?)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A name for a new Bloch sphere's PDF that no file has: figures/bloch.pdf,
/// figures/bloch-2.pdf …, none of `taken`.
#[tauri::command]
fn free_figure(doc: String, stem: String, taken: Vec<String>) -> Result<String, String> {
    python::free_figure(Path::new(&doc), &stem, &taken)
}

/// Qiskit's install guide, offered when there is no Python with Qiskit.
const QISKIT_PAGE: &str = "https://quantum.cloud.ibm.com/docs/en/qiskit/install-qiskit";

#[tauri::command]
fn open_qiskit_page() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    std::process::Command::new("/usr/bin/open").arg(QISKIT_PAGE).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Opens MacTeX's download page in the browser (offered when there is no TeX).
#[tauri::command]
fn open_mactex_page() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    std::process::Command::new("/usr/bin/open")
        .arg(compile::MACTEX_PAGE)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

const SETTINGS_WINDOW: &str = "settings";

/// Page's PDF window for the document in `window` (windows.rs). The page in
/// it knows it is a PDF window by its label, and gets the PDF from its
/// document's window.
#[tauri::command]
async fn open_pdf_window<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, title: String) -> Result<(), String> {
    // Where this document's PDF window was when it last closed, while that
    // is still on a screen (v0.5 step 1).
    let key = windows::registry(&app).key(window.label());
    let kept = key
        .and_then(|k| settings_dir(&app).ok().and_then(|d| settings::load(&d).pdf_windows.get(&k).copied()))
        .filter(|f| windows::fits_screens(&app, *f));
    windows::open_pdf(&app, window.label(), &title, kept)
}

/// Keeps where the PDF window `label` is, under its document, for the next
/// time that document's PDF window opens (v0.5 step 1).
fn keep_pdf<R: Runtime>(app: &AppHandle<R>, label: &str) {
    if let Some((key, frame)) = windows::pdf_kept(app, label)
        && let Ok(dir) = settings_dir(app)
    {
        let _ = settings::change(&dir, |s| {
            s.pdf_windows.insert(key, frame);
        });
    }
}

/// The Settings window (QuTeX > Settings…, ⌘,). The page in it knows it is
/// the Settings window by its label.
/// The Settings buttons on the home screen and in a document's sidebar open
/// the same window as QuTeX > Settings… (⌘,). `pane` names the pane to show
/// (his pick of 2026-12-08: the |ψ⟩ menu's Settings item opens General, the
/// note that there is no Python for Qiskit code opens Python); without one
/// the page opens at the pane looked at last.
#[tauri::command]
fn open_settings<R: Runtime>(app: AppHandle<R>, pane: Option<String>) -> Result<(), String> {
    open_settings_window(&app, pane.as_deref()).map_err(|e| e.to_string())
}

/// Settings' panes, as the page names them (`src/SettingsWindow.tsx`).
const SETTINGS_PANES: [&str; 4] = ["general", "tex", "python", "sync"];

fn open_settings_window<R: Runtime>(app: &AppHandle<R>, pane: Option<&str>) -> tauri::Result<()> {
    let pane = pane.filter(|p| SETTINGS_PANES.contains(p));
    if let Some(w) = app.get_webview_window(SETTINGS_WINDOW) {
        if let Some(p) = pane {
            let _ = app.emit_to(SETTINGS_WINDOW, "settings-pane", p);
        }
        let _ = w.unminimize();
        return w.set_focus();
    }
    let url = pane.map_or_else(|| "index.html".to_string(), |p| format!("index.html?pane={p}"));
    WebviewWindowBuilder::new(app, SETTINGS_WINDOW, WebviewUrl::App(url.into()))
        .title("Settings")
        // About General's height; the page fits the window to the pane it
        // shows (`fitWindow`).
        .inner_size(460.0, 630.0)
        .resizable(false)
        .minimizable(false)
        .maximizable(false)
        .center()
        .build()
        .map(|_| ())
}

/// A `.tex` file named when the app was started (`qutex paper.tex`), as an
/// absolute path.
fn launch_path() -> Option<String> {
    let arg = std::env::args().skip(1).find(|a| !a.starts_with('-'))?;
    let path = std::fs::canonicalize(arg).ok()?;
    path.is_file().then(|| path.to_string_lossy().into_owned())
}

// ---- A window for each document (windows.rs; v0.4 step 4) ----

/// What the window's page shows first.
#[tauri::command]
fn window_start<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>) -> windows::Start {
    windows::registry(&app).start(window.label())
}

/// The window shows `key` from now on (a file's path, `sample:<name>`, or
/// nothing for the home screen). False when another window shows it: that
/// one comes forward instead.
#[tauri::command]
fn window_shows<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, key: Option<String>) -> bool {
    // A document's window turned into the home screen (the Home button, his
    // ask of 2026-12-15): its PDF window goes, its place kept for next time.
    if key.is_none()
        && let Some(pdf) = windows::pdf_of(window.label()).and_then(|l| app.get_webview_window(&l))
    {
        keep_pdf(&app, pdf.label());
        let _ = pdf.destroy();
    }
    let shown = windows::registry(&app).shows(window.label(), key.as_deref().map(windows::key_of));
    match shown {
        Ok(()) => true,
        Err(other) => {
            windows::bring(&app, &other);
            false
        }
    }
}

/// Opens a `.tex` file in a window of its own, or brings forward the one
/// that shows it.
#[tauri::command]
async fn open_document<R: Runtime>(app: AppHandle<R>, path: String) -> Result<(), String> {
    windows::open_document(&app, &path)
}

/// ⌘N and the Home button: the home screen's window, made or brought forward.
#[tauri::command]
async fn open_home<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    windows::open_home(&app)
}

/// The window's page listens for the quit question from now on (src/quit.rs).
#[tauri::command]
fn quit_ready<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>) {
    windows::registry(&app).ready(window.label());
}

/// A window's answer to the quit question: quit, or stay.
#[tauri::command]
fn quit_reply<R: Runtime>(app: AppHandle<R>, window: WebviewWindow<R>, quit: bool) {
    let answer = windows::registry(&app).answered(window.label(), quit);
    windows::quit_next(&app, answer, Some(window.label()));
}

const NEW: &str = "new";
const OPEN_GIT: &str = "open-git";
const SETTINGS: &str = "settings";
const OPEN: &str = "open";
const SAVE: &str = "save";
const AUTOSAVE: &str = "autosave";
const COMPILE: &str = "compile";
const UNDO: &str = "undo";
const REDO: &str = "redo";
const SYNC: &str = "sync";

/// File > Autosave, kept so its tick can be read when it is clicked.
struct AutosaveItem<R: Runtime>(CheckMenuItem<R>);

/// macOS's standard menus, as Tauri makes them, with Settings… (⌘,) in the
/// app's menu, and New… (⌘N, the home screen), Open… (⌘O), Open from Git…,
/// Save (⌘S), Autosave, Compile (⌘↩) and Sync (the last two from v0.5 step
/// 6) in File. Quitting asks about unsaved changes (src/quit.rs). The menu takes ⌘↩ before the page sees it, so it compiles
/// even while an equation or a raw LaTeX block has the keyboard. The Window
/// menu is macOS's, which lists the open windows (v0.4 step 4).
fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        ..Default::default()
    };
    let autosave_on = settings_dir(app).map(|d| settings::load(&d).autosave).unwrap_or(true);
    let autosave = CheckMenuItem::with_id(app, AUTOSAVE, "Autosave", true, autosave_on, None::<&str>)?;
    app.manage(AutosaveItem(autosave.clone()));
    let separator = || PredefinedMenuItem::separator(app);

    let app_menu = Submenu::with_items(
        app,
        info.name.clone(),
        true,
        &[
            &PredefinedMenuItem::about(app, None, Some(about))?,
            &separator()?,
            &MenuItem::with_id(app, SETTINGS, "Settings…", true, Some("CmdOrCtrl+,"))?,
            &separator()?,
            &PredefinedMenuItem::services(app, None)?,
            &separator()?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &separator()?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &MenuItem::with_id(app, NEW, "New…", true, Some("CmdOrCtrl+N"))?,
            &MenuItem::with_id(app, OPEN, "Open…", true, Some("CmdOrCtrl+O"))?,
            &MenuItem::with_id(app, OPEN_GIT, "Open from Git…", true, None::<&str>)?,
            &separator()?,
            &PredefinedMenuItem::close_window(app, None)?,
            &MenuItem::with_id(app, SAVE, "Save", true, Some("CmdOrCtrl+S"))?,
            &autosave,
            &separator()?,
            &MenuItem::with_id(app, COMPILE, "Compile", true, Some("CmdOrCtrl+Enter"))?,
            &MenuItem::with_id(app, SYNC, "Sync", true, None::<&str>)?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            // Undo and Redo are the page's (src/editor/editMenu.ts): macOS's
            // own items reach only WebKit's list of typed text.
            &MenuItem::with_id(app, UNDO, "Undo", true, Some("CmdOrCtrl+Z"))?,
            &MenuItem::with_id(app, REDO, "Redo", true, Some("CmdOrCtrl+Shift+Z"))?,
            &separator()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view = Submenu::with_items(app, "View", true, &[&PredefinedMenuItem::fullscreen(app, None)?])?;
    // Tauri gives macOS the menu with this id as the Window menu, which then
    // lists the open windows.
    let window = Submenu::with_id_and_items(
        app,
        tauri::menu::WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &separator()?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    let help = Submenu::with_items(app, "Help", true, &[])?;
    Menu::with_items(app, &[&app_menu, &file, &edit, &view, &window, &help])
}

/// Makes or brings forward the home screen's window, away from the menu's
/// own call (a window made inside it can wait on the main thread); `then`
/// says what it shows: the home screen, the Open dialog over it (Pick) or
/// Open from Git…'s card (Git).
fn home_later<R: Runtime>(app: &AppHandle<R>, then: windows::Start) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let made = match then {
            windows::Start::Pick => windows::open_picking(&handle),
            windows::Start::Git => windows::open_git(&handle),
            _ => windows::open_home(&handle),
        };
        if let Err(e) = made {
            eprintln!("QuTeX couldn't open the home screen: {e}");
        }
    });
}

fn on_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    match id {
        // The page in front shows the dialogs and does the reading and
        // saving; the menu's commands go to it alone (windows.rs).
        NEW => home_later(app, windows::Start::Home),
        OPEN_GIT => home_later(app, windows::Start::Git),
        SETTINGS => drop(open_settings_window(app, None)),
        OPEN => {
            if !windows::send(app, "menu-open") {
                home_later(app, windows::Start::Pick);
            }
        }
        SAVE => drop(windows::send(app, "menu-save")),
        COMPILE => drop(windows::send(app, "menu-compile")),
        SYNC => drop(windows::send(app, "menu-sync")),
        UNDO => drop(windows::send(app, "menu-undo")),
        REDO => drop(windows::send(app, "menu-redo")),
        AUTOSAVE => {
            // The menu has already ticked or unticked the item.
            let on = app.state::<AutosaveItem<R>>().0.is_checked().unwrap_or(true);
            if let Ok(dir) = settings_dir(app) {
                let _ = settings::change(&dir, |s| s.autosave = on);
            }
            drop(app.emit("autosave-changed", on));
        }
        _ => {}
    }
}

// ---- Git sync (v0.5 step 6) ------------------------------------------------
// Thin: gitapp.rs has the rules, git.rs the Git. Each call runs off the main
// thread, as Git may wait on a server.

fn git_place<R: Runtime>(app: &AppHandle<R>) -> Result<gitapp::Place, String> {
    Ok(gitapp::Place { settings: settings_dir(app)?, home: home(), scratch: cache_dir(app)? })
}

async fn off_main<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, git::Problem> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| git::Problem::Other { message: e.to_string() })
}

/// A document's place in Git (none: not in a Git folder), and when QuTeX last
/// synced it. `files`: its `.tex`, `.bib` files and figures.
#[tauri::command]
async fn git_state<R: Runtime>(app: AppHandle<R>, path: String, files: Vec<String>) -> Result<Option<gitapp::DocGit>, git::Problem> {
    let p = git_place(&app).map_err(|message| git::Problem::Other { message })?;
    off_main(move || gitapp::state(&p, &path, &files)).await
}

/// Looks for changes there with the logins kept, merging nothing.
#[tauri::command]
async fn git_look<R: Runtime>(app: AppHandle<R>, path: String, files: Vec<String>) -> Result<Option<gitapp::DocGit>, git::Problem> {
    let p = git_place(&app).map_err(|message| git::Problem::Other { message })?;
    off_main(move || gitapp::look(&p, &path, &files)).await?
}

/// The document's text as last committed, for the commit message.
#[tauri::command]
async fn git_head_text(path: String) -> Result<Option<String>, git::Problem> {
    off_main(move || git::head_text(Path::new(&path))).await
}

/// Sync: commits, brings in the other side's changes and sends the result.
/// `resolved`: a merge waiting for picks has every version picked.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn git_sync<R: Runtime>(app: AppHandle<R>, path: String, files: Vec<String>, message: String, label: String, resolved: bool, login: Option<keychain::Login>) -> Result<git::Synced, git::Problem> {
    let p = git_place(&app).map_err(|message| git::Problem::Other { message })?;
    off_main(move || gitapp::sync(&p, &path, &files, &message, &label, resolved, login)).await?
}

/// The merge waiting for versions to be picked, with every version of each
/// clashing file (part b).
#[tauri::command]
async fn git_clash(path: String) -> Result<Option<git::Clash>, git::Problem> {
    off_main(move || gitapp::clash(&path)).await
}

/// A picked version of a clashing text file; none deletes it.
#[tauri::command]
async fn git_write_file(path: String, rel: String, text: Option<String>) -> Result<(), git::Problem> {
    off_main(move || gitapp::write_file(&path, &rel, text.as_deref())).await?
}

/// A clashing file taken whole from one side ("ours" or "theirs").
#[tauri::command]
async fn git_take(path: String, rel: String, side: String) -> Result<(), git::Problem> {
    off_main(move || gitapp::take(&path, &rel, &side)).await?
}

/// The window's record of the versions picked so far.
#[tauri::command]
async fn git_keep_picks(path: String, picks: String) -> Result<(), git::Problem> {
    off_main(move || gitapp::keep_picks(&path, &picks)).await?
}

/// Sync with a Git address… for a document on this Mac.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn git_connect<R: Runtime>(
    app: AppHandle<R>,
    path: String,
    url: String,
    files: Vec<String>,
    message: String,
    label: String,
    beside: bool,
    login: Option<keychain::Login>,
) -> Result<git::Synced, git::Problem> {
    let p = git_place(&app).map_err(|message| git::Problem::Other { message })?;
    off_main(move || gitapp::connect(&p, &path, &url, &files, &message, &label, beside, login)).await?
}

/// Open from Git…: gets the project into `into` and gives the documents in
/// it; `got` hears how far it has come.
#[tauri::command]
async fn git_clone<R: Runtime>(app: AppHandle<R>, url: String, into: String, login: Option<keychain::Login>, got: tauri::ipc::Channel<git::Got>) -> Result<Vec<String>, git::Problem> {
    let p = git_place(&app).map_err(|message| git::Problem::Other { message })?;
    off_main(move || gitapp::clone(&p, &url, &into, login, &|g| drop(got.send(g)))).await?
}

/// Stop, while a project comes in.
#[tauri::command]
fn git_stop() {
    gitapp::stop();
}

/// Settings' Sync pane: the name for the history and the logins kept.
#[tauri::command]
async fn git_settings<R: Runtime>(app: AppHandle<R>) -> Result<gitapp::WhoAndLogins, git::Problem> {
    let p = git_place(&app).map_err(|message| git::Problem::Other { message })?;
    off_main(move || gitapp::who_and_logins(&p)).await
}

#[tauri::command]
fn set_git_who<R: Runtime>(app: AppHandle<R>, name: String, email: String) -> Result<(), String> {
    gitapp::set_who(&git_place(&app)?, &name, &email)
}

/// Settings' Forget: the login kept for `host` taken out of the Keychain.
#[tauri::command]
fn git_forget<R: Runtime>(app: AppHandle<R>, host: String) -> Result<(), String> {
    gitapp::forget(&git_place(&app)?, &host)
}

/// The folder Open from Git… puts projects in unless another is chosen.
#[tauri::command]
fn git_documents_folder<R: Runtime>(app: AppHandle<R>) -> Result<String, String> {
    Ok(gitapp::documents_folder(&git_place(&app)?))
}

/// Sign in with GitHub (part c): `code` hears the code to type on GitHub's
/// page; git_stop ends the wait. Gives who signed in.
#[tauri::command]
async fn github_sign_in<R: Runtime>(app: AppHandle<R>, code: tauri::ipc::Channel<github::Code>) -> Result<github::User, git::Problem> {
    let p = git_place(&app).map_err(|message| git::Problem::Other { message })?;
    off_main(move || gitapp::github_sign_in(&p, &|c| drop(code.send(c)))).await?
}

#[tauri::command]
fn github_sign_out<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    gitapp::github_sign_out(&git_place(&app)?)
}

/// The signed-in person's repositories, for Open from Git….
#[tauri::command]
async fn github_repos() -> Result<Vec<github::Repo>, git::Problem> {
    off_main(gitapp::github_repos).await?
}

/// Put on GitHub…: a new repository named `name`, then Sync with it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn github_put<R: Runtime>(app: AppHandle<R>, path: String, name: String, private: bool, files: Vec<String>, message: String, label: String, login: Option<keychain::Login>) -> Result<git::Synced, git::Problem> {
    let p = git_place(&app).map_err(|message| git::Problem::Other { message })?;
    off_main(move || gitapp::put_on_github(&p, &path, &name, private, &files, &message, &label, login)).await?
}

/// Opens a project's page (Open on Overleaf, Open on GitHub) or Overleaf's
/// settings in the browser: https addresses only.
#[tauri::command]
fn open_web_page(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only https:// pages open from here.".into());
    }
    #[cfg(target_os = "macos")]
    std::process::Command::new("/usr/bin/open").arg(&url).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .menu(menu)
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .manage(windows::Windows::new())
        // Which document window is in front; a PDF window belongs to its
        // document's and goes with it.
        .on_window_event(|window, event| {
            let app = window.app_handle();
            match event {
                WindowEvent::Focused(true) => {
                    if let Some(doc) = windows::owner(window.label()) {
                        windows::registry(app).front(&doc);
                    }
                }
                // A PDF window closed on its own (its close button, ⌘W).
                WindowEvent::CloseRequested { .. } if window.label().starts_with(windows::PDF) => keep_pdf(app, window.label()),
                WindowEvent::Destroyed if window.label().starts_with(windows::DOC) => {
                    // Its PDF window's place, while the registry still
                    // knows what the document was.
                    if let Some(pdf) = windows::pdf_of(window.label()) {
                        keep_pdf(app, &pdf);
                    }
                    let answer = windows::registry(app).removed(window.label());
                    windows::quit_next(app, answer, None);
                    if let Some(w) = windows::pdf_of(window.label()).and_then(|l| app.get_webview_window(&l)) {
                        let _ = w.destroy();
                    }
                }
                _ => {}
            }
        })
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                let handle = app.handle().clone();
                // Each window's page answers in turn; with none, quit at once.
                quit::install(move || windows::ask_quit(&handle));
            }
            #[cfg(not(target_os = "macos"))]
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_tex,
            write_tex,
            file_stamp,
            make_tex,
            documents_near,
            keep_recovery,
            discard_recovery,
            recoveries,
            autosave_setting,
            set_autosave_setting,
            open_settings,
            layout_setting,
            set_layout_setting,
            ket_symbols_setting,
            set_ket_symbols_setting,
            follow_setting,
            set_follow_setting,
            recent_files,
            start_folder,
            remember_recent,
            layout_for,
            remember_layout,
            tex_info,
            set_tex_setting,
            compile,
            read_pdf,
            read_synctex,
            read_image,
            import_image,
            save_image,
            place_pdf,
            compile_circuit,
            copy_text,
            open_mactex_page,
            python_status,
            pick_python,
            forget_python,
            set_python_choice,
            own_python_download,
            own_python_stop,
            own_python_remove,
            draw_bloch,
            run_qiskit,
            free_figure,
            open_qiskit_page,
            open_pdf_window,
            window_start,
            window_shows,
            open_document,
            open_home,
            reveal_file,
            pdf_beside,
            rename_file,
            duplicate_file,
            trash_file,
            forget_recent,
            hidden_samples,
            hide_sample,
            show_samples,
            open_sample_window,
            quit_ready,
            quit_reply,
            git_state,
            git_look,
            git_head_text,
            git_sync,
            git_clash,
            git_write_file,
            git_take,
            git_keep_picks,
            git_connect,
            git_clone,
            git_stop,
            git_settings,
            set_git_who,
            git_forget,
            git_documents_folder,
            github_sign_in,
            github_sign_out,
            github_repos,
            github_put,
            open_web_page
        ])
        .build(tauri::generate_context!())
        .expect("the app failed to start")
        .run(|app, event| match event {
            // The first window: the files the app was given, or else the
            // home screen (or unsaved changes kept from last time).
            // The windows open when it last quit are kept until then.
            tauri::RunEvent::Ready => {
                let kept = settings_dir(app).map(|dir| settings::load(&dir).reopen).unwrap_or_default();
                if !kept.is_empty()
                    && let Ok(dir) = settings_dir(app)
                {
                    let _ = settings::change(&dir, |s| s.reopen.clear());
                }
                windows::launch(app, launch_path(), kept);
                // What a download cut short by quitting left behind; then
                // QuTeX's own Python updated if this QuTeX lists other files.
                if let (Ok(data), Ok(work)) = (data_dir(app), python_work(app)) {
                    let app = app.clone();
                    std::thread::spawn(move || {
                        ownpython::tidy(&data);
                        let at = data.clone();
                        ownpython::update_if_outdated(data, work, move || drop(app.emit("own-python", ownpython::own(&at))));
                    });
                }
            }
            // Open With > QuTeX in Finder, or files dropped on the Dock's icon.
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            tauri::RunEvent::Opened { urls } => {
                windows::from_finder(app, urls.iter().filter_map(|u| u.to_file_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect());
            }
            // A click on the Dock's icon with no document window open, or
            // all of them in the Dock.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { has_visible_windows, .. } => {
                let front = windows::registry(app).in_front();
                match front {
                    None => home_later(app, windows::Start::Home),
                    Some(label) if !has_visible_windows => windows::bring(app, &label),
                    Some(_) => {}
                }
            }
            // The last window closed: QuTeX stays, in the Dock with its
            // menu bar, as Pages does (his pick of 2026-12-08).
            tauri::RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
            tauri::RunEvent::Exit => {
                // Quitting, not crashing: the windows open when the quit
                // began open again at the next start (windows.rs).
                if let Some(open) = windows::registry(app).closed()
                    && let Ok(dir) = settings_dir(app)
                {
                    let _ = settings::change(&dir, |s| {
                        // Each document's PDF window's place, too.
                        for k in &open {
                            if let (Some(key), Some(pdf)) = (&k.key, k.pdf) {
                                s.pdf_windows.insert(key.clone(), pdf);
                            }
                        }
                        s.reopen = open;
                    });
                }
                compile::stop_all();
                python::stop_all();
                ownpython::stop();
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::start_folder_of;
    use crate::scratch::scratch;
    use std::fs;
    use std::path::Path;

    #[test]
    fn open_and_save_start_where_the_last_document_is() {
        let home = scratch("start", true);
        let paper = home.join("papers/one.tex");
        fs::create_dir_all(paper.parent().unwrap()).unwrap();
        fs::write(&paper, "").unwrap();
        let gone = home.join("gone/two.tex");
        // The newest document still there, a moved one passed over.
        assert_eq!(start_folder_of([gone.as_path(), paper.as_path()].into_iter(), Some(&home)), Some(home.join("papers")));
        // None there: Documents, or the home folder without one.
        assert_eq!(start_folder_of([gone.as_path()].into_iter(), Some(&home)), Some(home.to_path_buf()));
        fs::create_dir_all(home.join("Documents")).unwrap();
        assert_eq!(start_folder_of(std::iter::empty::<&Path>(), Some(&home)), Some(home.join("Documents")));
        assert_eq!(start_folder_of(std::iter::empty::<&Path>(), None), None);
    }
}
