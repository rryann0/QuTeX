//! The app's back end: kept thin (docs/RESEARCH.md). It reads and writes
//! `.tex` files, keeps recovery copies and the app's settings, and makes the
//! menus. Everything about LaTeX and about when to save lives in the
//! TypeScript front end (src/latex/, src/file/).

mod files;
#[cfg(target_os = "macos")]
mod quit;
mod recovery;
mod settings;

use std::path::{Path, PathBuf};
use tauri::menu::{AboutMetadata, CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime};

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

/// File > Autosave, kept so its tick can be read when it is clicked.
struct AutosaveItem<R: Runtime>(CheckMenuItem<R>);

/// macOS's standard menus, as Tauri makes them, with Open… (⌘O), Save (⌘S)
/// and Autosave in File. Quitting asks about unsaved changes (src/quit.rs).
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
        AUTOSAVE => {
            // The menu has already ticked or unticked the item.
            let on = app.state::<AutosaveItem<R>>().0.is_checked().unwrap_or(true);
            if let Ok(dir) = settings_dir(app) {
                let _ = settings::save(&dir, &settings::Settings { autosave: on });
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
            launch_path,
            quit_ready,
            quit_reply
        ])
        .run(tauri::generate_context!())
        .expect("the app failed to start");
}
