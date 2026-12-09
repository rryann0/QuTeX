//! A window for each document (v0.4 step 4; docs/SPEC.md, "Windows"). Every
//! window that shows a document or the home screen is `doc-<n>`, made from the
//! window in tauri.conf.json (label "doc", not made at start); Page's PDF
//! window for `doc-<n>` is `pdf-<n>`. The back end keeps what each window
//! shows, so a file already open brings its window forward instead of opening
//! twice; it sends the menu's commands to the window in front, and asks each
//! window in turn when the app quits (src/quit.rs). The page in each window
//! asks once what to show first (`Start`) and says what it shows from then on.

use crate::files;
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewWindowBuilder};

pub const DOC: &str = "doc-";
pub const PDF: &str = "pdf-";
/// The window in tauri.conf.json that every document window is made from.
const TEMPLATE: &str = "doc";
/// How far a new window sits below and to the right of the one in front, in
/// points, as macOS's own apps place them.
pub const STEP: f64 = 26.0;

/// What a new window shows first; its page asks once (`window_start`).
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Start {
    /// The app's first window: unsaved changes kept from last time, if the
    /// person wants them back, or else the home screen.
    First,
    Home,
    /// The home screen with the Open dialog over it: File > Open… with no
    /// document window in front.
    Pick,
    Open { path: String },
}

/// What a window shows: `key` is the document's path, `sample:<name>` for a
/// sample, or nothing for the home screen.
struct Shown {
    key: Option<String>,
    start: Option<Start>,
    /// Its page listens for the quit question.
    ready: bool,
}

/// What to do after a window answered the quit question.
#[derive(Debug, PartialEq)]
pub enum Answer {
    /// Ask this window next.
    Ask(String),
    /// Every window said yes.
    Quit,
    /// It said no: the app stays.
    Stay,
    /// Nobody asked that window.
    NotAsked,
}

/// The windows and what they show, without Tauri, so its rules can be tested.
#[derive(Default)]
pub struct Registry {
    next: u32,
    windows: HashMap<String, Shown>,
    /// Document windows, the one most recently in front first.
    order: Vec<String>,
    /// While quitting: the windows still to ask, the one asked now first.
    quitting: Vec<String>,
    launched: bool,
    /// Files from Finder that came before the app finished launching.
    waiting: Vec<String>,
}

impl Registry {
    /// A new window's label, in front of the others.
    pub fn add(&mut self, start: Start, key: Option<String>) -> String {
        self.next += 1;
        let label = format!("{DOC}{}", self.next);
        self.windows.insert(label.clone(), Shown { key, start: Some(start), ready: false });
        self.order.insert(0, label.clone());
        label
    }

    /// What the window shows first, asked once by its page.
    pub fn start(&mut self, label: &str) -> Start {
        self.windows.get_mut(label).and_then(|w| w.start.take()).unwrap_or(Start::Home)
    }

    /// The window that shows `key`.
    pub fn showing(&self, key: &str) -> Option<String> {
        self.order.iter().find(|l| self.windows.get(*l).and_then(|w| w.key.as_deref()) == Some(key)).cloned()
    }

    /// The window that shows the home screen.
    pub fn home(&self) -> Option<String> {
        self.order.iter().find(|l| self.windows.get(*l).is_some_and(|w| w.key.is_none())).cloned()
    }

    /// The window `label` shows `key` from now on (None: the home screen).
    /// Err with the other window when another already shows it.
    pub fn shows(&mut self, label: &str, key: Option<String>) -> Result<(), String> {
        if let Some(k) = &key
            && let Some(other) = self.showing(k).filter(|o| o != label)
        {
            return Err(other);
        }
        if let Some(w) = self.windows.get_mut(label) {
            w.key = key;
        }
        Ok(())
    }

    /// The window came in front.
    pub fn front(&mut self, label: &str) {
        if let Some(at) = self.order.iter().position(|l| l == label) {
            let l = self.order.remove(at);
            self.order.insert(0, l);
        }
    }

    /// The document window most recently in front.
    pub fn in_front(&self) -> Option<String> {
        self.order.first().cloned()
    }

    pub fn ready(&mut self, label: &str) {
        if let Some(w) = self.windows.get_mut(label) {
            w.ready = true;
        }
    }

    /// The window is gone. If it was being asked the quit question, it
    /// counts as a yes.
    pub fn removed(&mut self, label: &str) -> Answer {
        self.windows.remove(label);
        self.order.retain(|l| l != label);
        if self.quitting.first().is_some_and(|l| l == label) {
            return self.answered(label, true);
        }
        self.quitting.retain(|l| l != label);
        Answer::NotAsked
    }

    /// macOS wants to quit: the window to ask first, the one in front, then
    /// the others from the most recently in front. Windows whose page doesn't
    /// listen yet have nothing to lose. None: nobody to ask.
    pub fn ask_quit(&mut self) -> Option<String> {
        self.quitting = self.order.iter().filter(|l| self.windows.get(*l).is_some_and(|w| w.ready)).cloned().collect();
        self.quitting.first().cloned()
    }

    /// The window `label` answered the quit question.
    pub fn answered(&mut self, label: &str, quit: bool) -> Answer {
        if self.quitting.first().is_none_or(|l| l != label) {
            return Answer::NotAsked;
        }
        if !quit {
            self.quitting.clear();
            return Answer::Stay;
        }
        self.quitting.remove(0);
        match self.quitting.first() {
            Some(next) => Answer::Ask(next.clone()),
            None => Answer::Quit,
        }
    }

    /// RunEvent::Ready: the files to open now, the ones that came before it.
    pub fn launched(&mut self) -> Vec<String> {
        self.launched = true;
        std::mem::take(&mut self.waiting)
    }

    /// A file from Finder. True: open it now; false: it waits for the launch.
    pub fn finder_file(&mut self, path: String) -> bool {
        if !self.launched {
            self.waiting.push(path);
        }
        self.launched
    }
}

/// The document window a window belongs to: itself, or for Page's PDF window
/// the document's.
pub fn owner(label: &str) -> Option<String> {
    if label.starts_with(DOC) {
        Some(label.to_string())
    } else {
        label.strip_prefix(PDF).map(|n| format!("{DOC}{n}"))
    }
}

/// Page's PDF window for a document window.
pub fn pdf_of(label: &str) -> Option<String> {
    label.strip_prefix(DOC).map(|n| format!("{PDF}{n}"))
}

/// A rectangle in points.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Where a new window of `size` goes: one step below and to the right of the
/// window in front at `from`, or, when that runs off the screen's free area,
/// at the area's top left; then a step further for each window already at
/// that place (`taken`), so no window hides another whole. With no room for
/// a step down (a 1280 by 820 window on a 956-point screen has two), the
/// step goes right, at the top.
pub fn cascade(from: (f64, f64), size: (f64, f64), area: Area, taken: &[(f64, f64)]) -> (f64, f64) {
    let fits = |(x, y): (f64, f64)| x >= area.x && y >= area.y && x + size.0 <= area.x + area.width && y + size.1 <= area.y + area.height;
    let used = |(x, y): (f64, f64)| taken.iter().any(|t| (t.0 - x).abs() < 2.0 && (t.1 - y).abs() < 2.0);
    let mut at = (from.0 + STEP, from.1 + STEP);
    if !fits(at) {
        at = (area.x, area.y);
    }
    while used(at) {
        let next = [(at.0 + STEP, at.1 + STEP), (at.0 + STEP, area.y)].into_iter().find(|p| fits(*p));
        match next {
            Some(p) => at = p,
            None => break,
        }
    }
    at
}

/// The key a path is kept under: the file's real path, so two spellings of
/// one file are one key. A sample's key is kept as it is.
pub fn key_of(key: &str) -> String {
    if key.starts_with("sample:") {
        return key.to_string();
    }
    std::fs::canonicalize(key).map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|_| key.to_string())
}

// ---- With Tauri ----------------------------------------------------------------

pub struct Windows(Mutex<Registry>);

impl Windows {
    pub fn new() -> Self {
        Windows(Mutex::new(Registry::default()))
    }
}

/// The registry. Never held across a call into Tauri's windows: making or
/// focusing a window sends window events, whose handler takes it too.
pub fn registry<R: Runtime>(app: &AppHandle<R>) -> MutexGuard<'_, Registry> {
    app.state::<Windows>().inner().0.lock().unwrap_or_else(|e| e.into_inner())
}

/// Brings a window forward, out of the Dock if it was minimized.
pub fn bring<R: Runtime>(app: &AppHandle<R>, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// A window's top left, in points.
fn top_left<R: Runtime>(w: &tauri::WebviewWindow<R>) -> Option<(f64, f64)> {
    let at = w.outer_position().ok()?.to_logical::<f64>(w.scale_factor().ok()?);
    Some((at.x, at.y))
}

/// Where a new window goes: cascaded from the window in front, or None to
/// center it (there is none).
fn place<R: Runtime>(app: &AppHandle<R>, size: (f64, f64)) -> Option<(f64, f64)> {
    let front = registry(app).in_front()?;
    let w = app.get_webview_window(&front)?;
    let at = top_left(&w)?;
    let taken: Vec<(f64, f64)> = app.webview_windows().iter().filter(|(l, _)| l.starts_with(DOC)).filter_map(|(_, w)| top_left(w)).collect();
    let monitor = w.current_monitor().ok()??;
    let (s, work) = (monitor.scale_factor(), monitor.work_area());
    let area = Area {
        x: work.position.x as f64 / s,
        y: work.position.y as f64 / s,
        width: work.size.width as f64 / s,
        height: work.size.height as f64 / s,
    };
    Some(cascade(at, size, area, &taken))
}

/// Makes a window that shows `start`, keeping `key` for it at once so a
/// second ask for the same file finds it. With `key` already shown, that
/// window comes forward instead.
fn make<R: Runtime>(app: &AppHandle<R>, start: Start, key: Option<String>) -> Result<(), String> {
    let mut config = app.config().app.windows.iter().find(|w| w.label == TEMPLATE).cloned().ok_or("QuTeX has no window to copy.")?;
    let place = place(app, (config.width, config.height));
    let label = {
        let mut r = registry(app);
        if let Some(other) = key.as_deref().and_then(|k| r.showing(k)) {
            drop(r);
            bring(app, &other);
            return Ok(());
        }
        r.add(start, key)
    };
    config.label = label.clone();
    let built = WebviewWindowBuilder::from_config(app, &config).and_then(|b| match place {
        Some((x, y)) => b.position(x, y).build(),
        None => b.center().build(),
    });
    if let Err(e) = built {
        registry(app).removed(&label);
        return Err(e.to_string());
    }
    Ok(())
}

/// ⌘N, the Home button and the Dock's icon: the home screen's window, made or
/// brought forward.
pub fn open_home<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let home = registry(app).home();
    match home {
        Some(label) => {
            bring(app, &label);
            Ok(())
        }
        None => make(app, Start::Home, None),
    }
}

/// File > Open… with no document window in front (Settings in front, or no
/// window): the home window, with the Open dialog over it as a sheet. (A
/// dialog of its own, with no window under it, left a blank window behind
/// when it closed.)
pub fn open_picking<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let home = registry(app).home();
    match home {
        Some(label) => {
            bring(app, &label);
            app.emit_to(label.as_str(), "menu-open", ()).map_err(|e| e.to_string())
        }
        None => make(app, Start::Pick, None),
    }
}

/// Opens the `.tex` file at `path` in a window of its own, or brings forward
/// the window that shows it. Says why when the file can't be opened, before
/// any window is made.
pub fn open_document<R: Runtime>(app: &AppHandle<R>, path: &str) -> Result<(), String> {
    let key = key_of(path);
    files::read_tex(Path::new(&key))?;
    make(app, Start::Open { path: key.clone() }, Some(key))
}

/// The app's first window, once it has launched: the files it was given
/// (Finder, or a path after the program's name), or else `Start::First`.
pub fn launch<R: Runtime>(app: &AppHandle<R>, named: Option<String>) {
    let mut files = registry(app).launched();
    files.extend(named);
    let mut opened = false;
    for path in files {
        match open_document(app, &path) {
            Ok(()) => opened = true,
            Err(e) => cant_open(app, &e),
        }
    }
    if !opened && let Err(e) = make(app, Start::First, None) {
        eprintln!("QuTeX couldn't open its window: {e}");
    }
}

/// Files from Finder (Open With, the Dock's icon): each in a window of its
/// own, once the app has launched.
pub fn from_finder<R: Runtime>(app: &AppHandle<R>, paths: Vec<String>) {
    for path in paths {
        let now = registry(app).finder_file(path.clone());
        if now && let Err(e) = open_document(app, &path) {
            cant_open(app, &e);
        }
    }
}

/// Says why a file the app was asked to open from outside can't be.
pub fn cant_open<R: Runtime>(app: &AppHandle<R>, why: &str) {
    use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
    app.dialog().message(why).title("Couldn’t open the file").kind(MessageDialogKind::Error).show(|_| {});
}

/// The document window in front, or the one whose PDF window is: where the
/// menu's commands go. None when Settings or no window is in front.
pub fn in_front<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    app.webview_windows().into_iter().find(|(_, w)| w.is_focused().unwrap_or(false)).and_then(|(label, _)| owner(&label))
}

/// Sends a menu command to the document window in front; false when there
/// is none.
pub fn send<R: Runtime>(app: &AppHandle<R>, event: &str) -> bool {
    in_front(app).is_some_and(|label| app.emit_to(label.as_str(), event, ()).is_ok())
}

/// macOS wants to quit (src/quit.rs): asks the first window. False when
/// there is no window to ask, so the app quits at once.
pub fn ask_quit<R: Runtime>(app: &AppHandle<R>) -> bool {
    let first = registry(app).ask_quit();
    first.is_some_and(|label| app.emit_to(label.as_str(), "quit-requested", ()).is_ok())
}

/// Goes on with quitting after an answer, or after the asked window closed.
pub fn quit_next<R: Runtime>(app: &AppHandle<R>, answer: Answer, answered: Option<&str>) {
    match answer {
        Answer::Ask(next) => {
            // The window that said yes has saved or thrown away its changes
            // and closes, as in macOS's own apps, so a Cancel further on
            // leaves only the windows not asked yet.
            if let Some(w) = answered.and_then(|l| app.get_webview_window(l)) {
                let _ = w.destroy();
            }
            if app.emit_to(next.as_str(), "quit-requested", ()).is_err() {
                let after = registry(app).answered(&next, true);
                quit_next(app, after, Some(&next));
            }
        }
        Answer::Quit => reply(app, true),
        Answer::Stay => reply(app, false),
        Answer::NotAsked => {}
    }
}

fn reply<R: Runtime>(app: &AppHandle<R>, quit: bool) {
    #[cfg(target_os = "macos")]
    let _ = app.run_on_main_thread(move || crate::quit::reply(quit));
    #[cfg(not(target_os = "macos"))]
    if quit {
        app.exit(0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open(r: &mut Registry, key: Option<&str>) -> String {
        let label = r.add(Start::Home, key.map(String::from));
        r.ready(&label);
        label
    }

    #[test]
    fn labels_pair_documents_with_their_pdf_windows() {
        assert_eq!(owner("doc-3").as_deref(), Some("doc-3"));
        assert_eq!(owner("pdf-3").as_deref(), Some("doc-3"));
        assert_eq!(owner("settings"), None);
        assert_eq!(pdf_of("doc-12").as_deref(), Some("pdf-12"));
        assert_eq!(pdf_of("settings"), None);
    }

    #[test]
    fn a_file_is_shown_in_one_window() {
        let mut r = Registry::default();
        let a = open(&mut r, Some("/p/a.tex"));
        let home = open(&mut r, None);
        assert_eq!(r.showing("/p/a.tex"), Some(a.clone()));
        assert_eq!(r.home(), Some(home.clone()));
        // The home window can't take a file another window shows.
        assert_eq!(r.shows(&home, Some("/p/a.tex".into())), Err(a.clone()));
        assert_eq!(r.home(), Some(home.clone()));
        // It can take another, and is no longer the home window.
        assert_eq!(r.shows(&home, Some("/p/b.tex".into())), Ok(()));
        assert_eq!(r.home(), None);
        // A window may say again what it shows.
        assert_eq!(r.shows(&a, Some("/p/a.tex".into())), Ok(()));
        r.removed(&a);
        assert_eq!(r.showing("/p/a.tex"), None);
    }

    #[test]
    fn a_window_starts_once() {
        let mut r = Registry::default();
        let l = r.add(Start::Open { path: "/p/a.tex".into() }, Some("/p/a.tex".into()));
        assert_eq!(r.start(&l), Start::Open { path: "/p/a.tex".into() });
        // Its page loaded again (a reload in development) shows the home screen.
        assert_eq!(r.start(&l), Start::Home);
        assert_eq!(r.start("doc-99"), Start::Home);
    }

    #[test]
    fn the_window_in_front_follows_focus() {
        let mut r = Registry::default();
        let a = open(&mut r, None);
        let b = open(&mut r, Some("/b"));
        assert_eq!(r.in_front(), Some(b.clone()));
        r.front(&a);
        assert_eq!(r.in_front(), Some(a.clone()));
        r.removed(&a);
        assert_eq!(r.in_front(), Some(b));
    }

    #[test]
    fn quitting_asks_each_window_in_turn() {
        let mut r = Registry::default();
        let a = open(&mut r, Some("/a"));
        let b = open(&mut r, Some("/b"));
        let loading = r.add(Start::Home, None); // its page doesn't listen yet
        let c = open(&mut r, Some("/c"));
        r.front(&a);
        // The one in front first, then the others from the most recent.
        assert_eq!(r.ask_quit(), Some(a.clone()));
        assert_eq!(r.answered(&b, true), Answer::NotAsked);
        assert_eq!(r.answered(&a, true), Answer::Ask(c.clone()));
        assert_eq!(r.answered(&c, true), Answer::Ask(b.clone()));
        assert_eq!(r.answered(&b, true), Answer::Quit);
        assert!(!r.quitting.contains(&loading));
        // Cancel stops it.
        assert_eq!(r.ask_quit(), Some(a.clone()));
        assert_eq!(r.answered(&a, false), Answer::Stay);
        assert_eq!(r.answered(&c, true), Answer::NotAsked);
        // A window closed while asked counts as a yes; one not yet asked is
        // left out.
        assert_eq!(r.ask_quit(), Some(a.clone()));
        r.removed(&c);
        assert_eq!(r.removed(&a), Answer::Ask(b.clone()));
        assert_eq!(r.answered(&b, true), Answer::Quit);
        // No windows: nobody to ask.
        let mut empty = Registry::default();
        assert_eq!(empty.ask_quit(), None);
    }

    #[test]
    fn files_from_finder_wait_for_the_launch() {
        let mut r = Registry::default();
        assert!(!r.finder_file("/a.tex".into()));
        assert!(!r.finder_file("/b.tex".into()));
        assert_eq!(r.launched(), vec!["/a.tex".to_string(), "/b.tex".to_string()]);
        assert!(r.finder_file("/c.tex".into()));
        assert_eq!(r.launched(), Vec::<String>::new());
    }

    #[test]
    fn new_windows_cascade_and_start_again_at_the_top() {
        // His screen: 1470 by 956 points, the menu bar 33 high, the Dock at
        // the foot.
        let area = Area { x: 0.0, y: 33.0, width: 1470.0, height: 860.0 };
        let size = (1280.0, 820.0);
        assert_eq!(cascade((0.0, 33.0), size, area, &[]), (26.0, 59.0));
        // Past the foot: back to the top left.
        assert_eq!(cascade((26.0, 59.0), size, area, &[]), (0.0, 33.0));
        // A window bigger than the screen goes at the top left.
        assert_eq!(cascade((10.0, 40.0), (2000.0, 820.0), area, &[]), (0.0, 33.0));
        // On a second screen to the left.
        let left = Area { x: -1920.0, y: 0.0, width: 1920.0, height: 1080.0 };
        assert_eq!(cascade((-1800.0, 100.0), size, left, &[]), (-1774.0, 126.0));
        // A window already at the top left: a step past it (found in the real
        // app, where the third window covered the second whole).
        assert_eq!(cascade((95.0, 51.0), size, area, &[(95.0, 51.0), (0.0, 33.0)]), (26.0, 59.0));
        // No room below for a third: a step right, at the top.
        assert_eq!(cascade((26.0, 59.0), size, area, &[(95.0, 51.0), (0.0, 33.0), (26.0, 59.0)]), (52.0, 33.0));
        // No room right either: it stays on the last place.
        let full: Vec<(f64, f64)> = (0..8).flat_map(|i| [(i as f64 * STEP, 33.0), (i as f64 * STEP, 59.0)]).collect();
        assert_eq!(cascade((182.0, 59.0), size, area, &full), (182.0, 59.0));
    }

    #[test]
    fn keys_are_real_paths() {
        let dir = crate::scratch::scratch("windows-keys", true);
        let file = dir.join("a.tex");
        std::fs::write(&file, "x").unwrap();
        let real = std::fs::canonicalize(&file).unwrap().to_string_lossy().into_owned();
        let roundabout = dir.join(".").join("a.tex");
        assert_eq!(key_of(&roundabout.to_string_lossy()), real);
        assert_eq!(key_of("sample:grover-sample.tex"), "sample:grover-sample.tex");
        assert_eq!(key_of("/no/such/file.tex"), "/no/such/file.tex");
    }
}
