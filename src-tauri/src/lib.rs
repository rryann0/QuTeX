//! The app's back end: kept thin (docs/RESEARCH.md). It reads and writes
//! `.tex` files, keeps recovery copies and the app's settings, runs latexmk,
//! opens the PDF window and makes the menus. Everything about LaTeX, about
//! when to save and when to compile lives in the TypeScript front end
//! (src/latex/, src/file/, src/compile/).

mod compile;
#[cfg(test)]
mod scratch;
mod files;
#[cfg(target_os = "macos")]
mod quit;
mod recovery;
mod settings;

use std::path::{Path, PathBuf};
use tauri::menu::{AboutMetadata, CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder, WindowEvent};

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

/// Whether TeX is installed, and which.
#[tauri::command]
async fn tex_info() -> compile::TexInfo {
    tauri::async_runtime::spawn_blocking(compile::info)
        .await
        .unwrap_or(compile::TexInfo { found: false, distribution: None })
}

/// Compiles the document's text as the window shows it. `key` names its
/// build folder (the file's path, or "sample"); `folder` is the document's
/// folder, where TeX looks for the files it reads.
#[tauri::command]
async fn compile<R: Runtime>(app: AppHandle<R>, key: String, name: String, folder: Option<String>, text: String) -> Result<compile::Compiled, String> {
    let build = compile::build_dir(&cache_dir(&app)?, &key, &name);
    tauri::async_runtime::spawn_blocking(move || {
        compile::compile(&build, &name, folder.as_deref().map(Path::new), &text, compile::TIME_LIMIT)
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
        .map_err(|e| format!("Couldn't read the PDF: {e}."))?;
    Ok(tauri::ipc::Response::new(bytes))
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

const PDF_WINDOW: &str = "pdf";

/// Page's PDF window (docs/SPEC.md: it can go on another screen). The page in
/// it knows it is the PDF window by its label, and gets the PDF from the main
/// window.
#[tauri::command]
fn open_pdf_window<R: Runtime>(app: AppHandle<R>, title: String) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(PDF_WINDOW) {
        let _ = w.set_title(&title);
        let _ = w.unminimize();
        return w.set_focus().map_err(|e| e.to_string());
    }
    WebviewWindowBuilder::new(&app, PDF_WINDOW, WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(720.0, 900.0)
        .min_inner_size(360.0, 320.0)
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// A `.tex` file named when the app was started (`qutex paper.tex`), as an
/// absolute path.
#[tauri::command]
fn launch_path() -> Option<String> {
    let arg = std::env::args().skip(1).find(|a| !a.starts_with('-'))?;
    let path = std::fs::canonicalize(arg).ok()?;
    path.is_file().then(|| path.to_string_lossy().into_owned())
}

/// The page listens for quit requests from now on (src/quit.rs).
#[tauri::command]
fn quit_ready() {
    #[cfg(target_os = "macos")]
    quit::ready();
}

/// The page's answer to a quit request: quit, or stay.
#[tauri::command]
fn quit_reply<R: Runtime>(app: AppHandle<R>, quit: bool) {
    #[cfg(target_os = "macos")]
    let _ = app.run_on_main_thread(move || quit::reply(quit));
    #[cfg(not(target_os = "macos"))]
    if quit {
        app.exit(0);
    }
}

const OPEN: &str = "open";
const SAVE: &str = "save";
const AUTOSAVE: &str = "autosave";
const COMPILE: &str = "compile";

/// File > Autosave, kept so its tick can be read when it is clicked.
struct AutosaveItem<R: Runtime>(CheckMenuItem<R>);

/// macOS's standard menus, as Tauri makes them, with Open… (⌘O), Save (⌘S),
/// Autosave and Compile (⌘↩) in File. Quitting asks about unsaved changes
/// (src/quit.rs). The menu takes ⌘↩ before the page sees it, so it compiles
/// even while an equation or a raw LaTeX block has the keyboard.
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
            &MenuItem::with_id(app, OPEN, "Open…", true, Some("CmdOrCtrl+O"))?,
            &separator()?,
            &PredefinedMenuItem::close_window(app, None)?,
            &MenuItem::with_id(app, SAVE, "Save", true, Some("CmdOrCtrl+S"))?,
            &autosave,
            &separator()?,
            &MenuItem::with_id(app, COMPILE, "Compile", true, Some("CmdOrCtrl+Enter"))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &separator()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view = Submenu::with_items(app, "View", true, &[&PredefinedMenuItem::fullscreen(app, None)?])?;
    let window = Submenu::with_items(
        app,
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

fn on_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    match id {
        // The front end shows the dialogs and does the reading and saving.
        OPEN => drop(app.emit("menu-open", ())),
        SAVE => drop(app.emit("menu-save", ())),
        COMPILE => drop(app.emit("menu-compile", ())),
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .menu(menu)
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        // The PDF window belongs to the document in the main window.
        .on_window_event(|window, event| {
            if window.label() == "main"
                && matches!(event, WindowEvent::Destroyed)
                && let Some(pdf) = window.app_handle().get_webview_window(PDF_WINDOW)
            {
                let _ = pdf.destroy();
            }
        })
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                let handle = app.handle().clone();
                quit::install(move || !handle.webview_windows().is_empty() && handle.emit("quit-requested", ()).is_ok());
            }
            #[cfg(not(target_os = "macos"))]
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_tex,
            write_tex,
            file_stamp,
            keep_recovery,
            discard_recovery,
            recoveries,
            autosave_setting,
            layout_for,
            remember_layout,
            tex_info,
            compile,
            read_pdf,
            place_pdf,
            open_mactex_page,
            open_pdf_window,
            launch_path,
            quit_ready,
            quit_reply
        ])
        .build(tauri::generate_context!())
        .expect("the app failed to start")
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                compile::stop_all();
            }
        });
}
