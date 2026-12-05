//! The app's back end: kept thin (docs/RESEARCH.md). It reads and writes
//! `.tex` files and adds File > Open… to macOS's standard menus. Everything
//! about LaTeX itself lives in the TypeScript front end (src/latex/).

mod files;

use std::path::Path;
use tauri::menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem};
use tauri::{AppHandle, Emitter, Runtime};

/// The text of a UTF-8 file, exactly as stored.
#[tauri::command]
fn read_tex(path: String) -> Result<String, String> {
    files::read_tex(Path::new(&path))
}

/// Saves a file, replacing it in one step.
#[tauri::command]
fn write_tex(path: String, contents: String) -> Result<(), String> {
    files::write_tex(Path::new(&path), &contents)
}

/// The standard menus, with Open… (⌘O) at the top of File.
fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    let open = MenuItem::with_id(app, "open", "Open…", true, Some("CmdOrCtrl+O"))?;
    for item in menu.items()? {
        if let MenuItemKind::Submenu(sub) = item
            && sub.text()? == "File"
        {
            sub.prepend(&PredefinedMenuItem::separator(app)?)?;
            sub.prepend(&open)?;
        }
    }
    Ok(menu)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .menu(menu)
        .on_menu_event(|app, event| {
            if event.id() == "open" {
                // The front end shows the Open dialog and reads the file.
                let _ = app.emit("menu-open", ());
            }
        })
        .invoke_handler(tauri::generate_handler![read_tex, write_tex])
        .run(tauri::generate_context!())
        .expect("the app failed to start");
}
