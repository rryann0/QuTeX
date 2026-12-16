//! A window for each document (v0.4 step 4; docs/SPEC.md, "Windows"). Every
//! window that shows a document or the home screen is `doc-<n>`, made from the
//! window in tauri.conf.json (label "doc", not made at start); Page's PDF
//! window for `doc-<n>` is `pdf-<n>`. The back end keeps what each window
//! shows, so a file already open brings its window forward instead of opening
//! twice; it sends the menu's commands to the window in front, and asks each
//! window in turn when the app quits (src/quit.rs). The page in each window
//! asks once what to show first (`Start`) and says what it shows from then on.
//! The windows open when QuTeX quits open again at its next start, each at
//! its place (`Kept`; his ask of 2026-12-08).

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
    /// The home screen with Open from Git…'s card open: File > Open from
    /// Git… with no home window (v0.5 step 6).
    Git,
    Open { path: String },
    /// A sample, as it is built into QuTeX (a window reopened at start).
    Sample { name: String },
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
    /// While quitting: the windows open when the quit began, to open again
    /// at the next start once the app has quit.
    closing: Option<Vec<Kept>>,
}

/// A window open when QuTeX quit, opened again at its next start.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Kept {
    /// What it showed: a document's path, `sample:<name>`, or nothing for
    /// the home screen.
    pub key: Option<String>,
    /// Its place and size: the frame's top left and the inside's size.
    pub frame: Rect,
    /// Its PDF window's, when it had one open.
    #[serde(default)]
    pub pdf: Option<Rect>,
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

    /// What the window `label` shows: a document's path or `sample:<name>`;
    /// None for the home screen or an unsaved document.
    pub fn key(&self, label: &str) -> Option<String> {
        self.windows.get(label).and_then(|w| w.key.clone())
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

    /// The file a window shows was renamed: the window shows it under its
    /// new key.
    pub fn rekey(&mut self, from: &str, to: String) {
        if let Some(w) = self.windows.values_mut().find(|w| w.key.as_deref() == Some(from)) {
            w.key = Some(to);
        }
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

    /// The document windows, the one most recently in front first.
    pub fn documents(&self) -> Vec<String> {
        self.order.clone()
    }

    /// The document windows with what each shows, the one most recently in
    /// front first.
    pub fn shown(&self) -> Vec<(String, Option<String>)> {
        self.order.iter().map(|l| (l.clone(), self.windows.get(l).and_then(|w| w.key.clone()))).collect()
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
    pub fn ask_quit(&mut self, open: Vec<Kept>) -> Option<String> {
        self.closing = Some(open);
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
            self.closing = None;
            return Answer::Stay;
        }
        self.quitting.remove(0);
        match self.quitting.first() {
            Some(next) => Answer::Ask(next.clone()),
            None => Answer::Quit,
        }
    }

    /// The app is quitting: the windows that were open when the quit began.
    /// None when no quit was asked, or one was cancelled.
    pub fn closed(&mut self) -> Option<Vec<Kept>> {
        self.closing.take()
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
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Where a new window of `size` goes: one step below and to the right of the
/// window in front at `from`; when that runs off the foot of the screen's
/// free area, a step right at its top, as macOS's own cascading does (a 1280
/// by 820 window on a 956-point screen has room for two steps down); when
/// that runs off its right side too, the area's top left. Then a step further
/// for each window already at that place (`taken`), so no window hides
/// another whole. A window taller or wider than the area is placed as if it
/// fitted it, as macOS shrinks it to.
pub fn cascade(from: (f64, f64), size: (f64, f64), area: Rect, taken: &[(f64, f64)]) -> (f64, f64) {
    let size = (size.0.min(area.width), size.1.min(area.height));
    let fits = |(x, y): (f64, f64)| x >= area.x && y >= area.y && x + size.0 <= area.x + area.width && y + size.1 <= area.y + area.height;
    let used = |(x, y): (f64, f64)| taken.iter().any(|t| (t.0 - x).abs() < 2.0 && (t.1 - y).abs() < 2.0);
    let mut at = [(from.0 + STEP, from.1 + STEP), (from.0 + STEP, area.y)].into_iter().find(|p| fits(*p)).unwrap_or((area.x, area.y));
    while used(at) {
        let next = [(at.0 + STEP, at.1 + STEP), (at.0 + STEP, area.y)].into_iter().find(|p| fits(*p));
        match next {
            Some(p) => at = p,
            None => break,
        }
    }
    at
}

/// Whether a window at `frame` can be seen and moved on one of the screens
/// now attached (their free `areas`): its title bar's whole height and at
/// least 80 points of its width are on one. A window kept from another
/// screen, since unplugged, is placed afresh instead.
pub fn on_screen(frame: Rect, areas: &[Rect]) -> bool {
    const BAR: f64 = 28.0;
    areas.iter().any(|a| {
        let wide = (frame.x + frame.width).min(a.x + a.width) - frame.x.max(a.x);
        wide >= 80.0 && frame.y >= a.y && frame.y + BAR <= a.y + a.height
    })
}

/// Whether a window at `frame` can be seen on a screen attached now.
pub fn fits_screens<R: Runtime>(app: &AppHandle<R>, frame: Rect) -> bool {
    let areas: Vec<Rect> = app.available_monitors().unwrap_or_default().iter().map(area_of).collect();
    on_screen(frame, &areas)
}

/// The PDF window `label`'s frame, with what its document window shows,
/// to keep for when that document's PDF window opens again (v0.5 step 1).
pub fn pdf_kept<R: Runtime>(app: &AppHandle<R>, label: &str) -> Option<(String, Rect)> {
    let key = registry(app).key(&owner(label)?)?;
    Some((key, frame_of(&app.get_webview_window(label)?)?))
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

/// A window's place, kept for the next start: its frame's top left and its
/// inside's size, in points, as a window is made with.
fn frame_of<R: Runtime>(w: &tauri::WebviewWindow<R>) -> Option<Rect> {
    let scale = w.scale_factor().ok()?;
    let at = w.outer_position().ok()?.to_logical::<f64>(scale);
    let size = w.inner_size().ok()?.to_logical::<f64>(scale);
    Some(Rect { x: at.x, y: at.y, width: size.width, height: size.height })
}

/// A screen's free area (without the menu bar and the Dock), in points.
fn area_of(monitor: &tauri::Monitor) -> Rect {
    let (s, work) = (monitor.scale_factor(), monitor.work_area());
    Rect {
        x: work.position.x as f64 / s,
        y: work.position.y as f64 / s,
        width: work.size.width as f64 / s,
        height: work.size.height as f64 / s,
    }
}

/// Where a new document window goes: cascaded from the window in front, or
/// None to center it (there is none).
fn place<R: Runtime>(app: &AppHandle<R>, size: (f64, f64)) -> Option<(f64, f64)> {
    let front = registry(app).in_front()?;
    place_after(app, &front, DOC, size)
}

/// Where a new PDF window goes: cascaded from the PDF window of the document
/// most recently in front that has one (his pick of 2026-12-08), or None
/// when no PDF window is open.
pub fn place_pdf<R: Runtime>(app: &AppHandle<R>, size: (f64, f64)) -> Option<(f64, f64)> {
    let documents = registry(app).documents();
    let from = documents.iter().filter_map(|l| pdf_of(l)).find(|l| app.get_webview_window(l).is_some())?;
    place_after(app, &from, PDF, size)
}

/// A step from the window `from`, clear of the windows whose labels start
/// with `kind`, on `from`'s screen.
fn place_after<R: Runtime>(app: &AppHandle<R>, from: &str, kind: &str, size: (f64, f64)) -> Option<(f64, f64)> {
    let w = app.get_webview_window(from)?;
    let at = top_left(&w)?;
    let taken: Vec<(f64, f64)> = app.webview_windows().iter().filter(|(l, _)| l.starts_with(kind)).filter_map(|(_, w)| top_left(w)).collect();
    let monitor = w.current_monitor().ok()??;
    Some(cascade(at, size, area_of(&monitor), &taken))
}

/// Makes a window that shows `start`, keeping `key` for it at once so a
/// second ask for the same file finds it. With `key` already shown, that
/// window comes forward instead.
fn make<R: Runtime>(app: &AppHandle<R>, start: Start, key: Option<String>) -> Result<(), String> {
    make_at(app, start, key, None).map(|_| ())
}

/// `make`, at `frame` when it is given (a window reopened at start); its
/// label, or the label of the window that already shows `key`.
fn make_at<R: Runtime>(app: &AppHandle<R>, start: Start, key: Option<String>, frame: Option<Rect>) -> Result<String, String> {
    let mut config = app.config().app.windows.iter().find(|w| w.label == TEMPLATE).cloned().ok_or("QuTeX has no window to copy.")?;
    let place = if frame.is_some() { None } else { place(app, (config.width, config.height)) };
    let label = {
        let mut r = registry(app);
        if let Some(other) = key.as_deref().and_then(|k| r.showing(k)) {
            drop(r);
            bring(app, &other);
            return Ok(other);
        }
        r.add(start, key)
    };
    config.label = label.clone();
    let built = WebviewWindowBuilder::from_config(app, &config).and_then(|b| match (frame, place) {
        (Some(f), _) => b.position(f.x, f.y).inner_size(f.width, f.height).build(),
        (None, Some((x, y))) => b.position(x, y).build(),
        (None, None) => b.center().build(),
    });
    if let Err(e) = built {
        registry(app).removed(&label);
        return Err(e.to_string());
    }
    Ok(label)
}

/// Page's PDF window for the document window `doc` (docs/SPEC.md: it can go
/// on another screen), `pdf-<n>` for `doc-<n>`, made or brought forward. A
/// new one goes at `frame` when it is given (reopened at start), or else a
/// step from the other PDF windows, as document windows do (his pick of
/// 2026-12-08); the first goes where macOS puts it.
pub fn open_pdf<R: Runtime>(app: &AppHandle<R>, doc: &str, title: &str, frame: Option<Rect>) -> Result<(), String> {
    let label = pdf_of(doc).ok_or("Only a document’s window has a PDF window.")?;
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.set_title(title);
        let _ = w.unminimize();
        return w.set_focus().map_err(|e| e.to_string());
    }
    let size = frame.map_or((720.0, 900.0), |f| (f.width, f.height));
    let at = frame.map(|f| (f.x, f.y)).or_else(|| place_pdf(app, size));
    let builder = WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(size.0, size.1)
        .min_inner_size(360.0, 320.0);
    let builder = match at {
        Some((x, y)) => builder.position(x, y),
        None => builder,
    };
    builder.build().map(|_| ()).map_err(|e| e.to_string())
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

/// File > Open from Git… (v0.5 step 6, his pick of 2026-12-15): the home
/// window, brought forward with its Open from Git… card open, or made with
/// it open. A project is got only from there (his pick of 2026-12-15).
pub fn open_git<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let home = registry(app).home();
    match home {
        Some(label) => {
            bring(app, &label);
            app.emit_to(label.as_str(), "menu-open-git", ()).map_err(|e| e.to_string())
        }
        None => make(app, Start::Git, None),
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

/// A sample in a window of its own (Open in New Window in its Recent menu),
/// or the window that shows it brought forward.
pub fn open_sample<R: Runtime>(app: &AppHandle<R>, name: &str) -> Result<(), String> {
    make(app, Start::Sample { name: name.to_string() }, Some(format!("sample:{name}")))
}

/// The app's first windows, once it has launched: the windows open when it
/// last quit (`kept`, front first), then the files it was given (Finder, or
/// a path after the program's name), in front of them; or, with neither,
/// `Start::First`.
pub fn launch<R: Runtime>(app: &AppHandle<R>, named: Option<String>, kept: Vec<Kept>) {
    let mut files = registry(app).launched();
    files.extend(named);
    let mut opened = reopen(app, kept);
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

/// The windows open when QuTeX last quit, each at its place (or placed
/// afresh when its screen is gone), with its PDF window, the one that was in
/// front in front again. A file moved, deleted or unreadable since is left
/// out without a word: nobody asked for it now. The home screen's window, if
/// it was open, offers back unsaved changes kept from last time, as the
/// first window does. True when any window opened.
fn reopen<R: Runtime>(app: &AppHandle<R>, kept: Vec<Kept>) -> bool {
    let areas: Vec<Rect> = app.available_monitors().unwrap_or_default().iter().map(area_of).collect();
    let mut front = None;
    // The window in front was made last.
    for k in kept.into_iter().rev() {
        let start = match k.key.as_deref() {
            None => Start::First,
            Some(key) => match key.strip_prefix("sample:") {
                Some(name) => Start::Sample { name: name.to_string() },
                None if files::read_tex(Path::new(key)).is_ok() => Start::Open { path: key.to_string() },
                None => continue,
            },
        };
        let title = match &start {
            Start::Open { path } => Path::new(path).file_stem().map(|s| s.to_string_lossy().into_owned()),
            Start::Sample { name } => Some(name.trim_end_matches(".tex").to_string()),
            _ => None,
        };
        let frame = on_screen(k.frame, &areas).then_some(k.frame);
        let Ok(label) = make_at(app, start, k.key, frame) else { continue };
        if let (Some(pdf), Some(title)) = (k.pdf, title) {
            let _ = open_pdf(app, &label, &format!("{title}.pdf"), on_screen(pdf, &areas).then_some(pdf));
            // The document over its PDF window, as when it was last in front.
            bring(app, &label);
        }
        front = Some(label);
    }
    if let Some(label) = &front {
        bring(app, label);
    }
    front.is_some()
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

/// macOS wants to quit (src/quit.rs): keeps the windows open now for the
/// next start, and asks the first window. False when there is no window to
/// ask, so the app quits at once.
pub fn ask_quit<R: Runtime>(app: &AppHandle<R>) -> bool {
    let shown = registry(app).shown();
    let open = shown
        .into_iter()
        .filter_map(|(label, key)| {
            let frame = frame_of(&app.get_webview_window(&label)?)?;
            let pdf = pdf_of(&label).and_then(|l| app.get_webview_window(&l)).and_then(|w| frame_of(&w));
            Some(Kept { key, frame, pdf })
        })
        .collect();
    let first = registry(app).ask_quit(open);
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

    #[test]
    fn starts_reach_the_page_by_kind() {
        // src/file/windows.ts, `Start`, reads these.
        assert_eq!(serde_json::to_string(&Start::Git).unwrap(), r#"{"kind":"git"}"#);
        assert_eq!(serde_json::to_string(&Start::Pick).unwrap(), r#"{"kind":"pick"}"#);
        assert_eq!(serde_json::to_string(&Start::Open { path: "/a.tex".into() }).unwrap(), r#"{"kind":"open","path":"/a.tex"}"#);
    }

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
        // Renamed from the home screen: the window shows it by its new name.
        r.rekey("/p/a.tex", "/p/notes.tex".into());
        assert_eq!(r.showing("/p/notes.tex"), Some(a.clone()));
        assert_eq!(r.showing("/p/a.tex"), None);
        r.rekey("/p/notes.tex", "/p/a.tex".into());
        // What each window shows, for its PDF window's place (v0.5 step 1).
        assert_eq!(r.key(&a).as_deref(), Some("/p/a.tex"));
        assert_eq!(r.key(&owner(&pdf_of(&a).unwrap()).unwrap()).as_deref(), Some("/p/a.tex"));
        r.removed(&a);
        assert_eq!(r.showing("/p/a.tex"), None);
        assert_eq!(r.key(&a), None);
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
        assert_eq!(r.ask_quit(Vec::new()), Some(a.clone()));
        assert_eq!(r.answered(&b, true), Answer::NotAsked);
        assert_eq!(r.answered(&a, true), Answer::Ask(c.clone()));
        assert_eq!(r.answered(&c, true), Answer::Ask(b.clone()));
        assert_eq!(r.answered(&b, true), Answer::Quit);
        assert!(!r.quitting.contains(&loading));
        // Cancel stops it.
        assert_eq!(r.ask_quit(Vec::new()), Some(a.clone()));
        assert_eq!(r.answered(&a, false), Answer::Stay);
        assert_eq!(r.answered(&c, true), Answer::NotAsked);
        // A window closed while asked counts as a yes; one not yet asked is
        // left out.
        assert_eq!(r.ask_quit(Vec::new()), Some(a.clone()));
        r.removed(&c);
        assert_eq!(r.removed(&a), Answer::Ask(b.clone()));
        assert_eq!(r.answered(&b, true), Answer::Quit);
        // No windows: nobody to ask.
        let mut empty = Registry::default();
        assert_eq!(empty.ask_quit(Vec::new()), None);
    }

    #[test]
    fn the_windows_open_at_a_quit_are_kept_once_it_quits() {
        let mut r = Registry::default();
        let a = open(&mut r, Some("/a"));
        let at = Rect { x: 10.0, y: 40.0, width: 1280.0, height: 820.0 };
        let kept = vec![Kept { key: Some("/a".into()), frame: at, pdf: None }];
        // Cancelled: nothing is kept.
        r.ask_quit(kept.clone());
        assert_eq!(r.answered(&a, false), Answer::Stay);
        assert_eq!(r.closed(), None);
        // Quit: the windows as they were when the quit began, though the
        // one that said yes has closed since.
        r.ask_quit(kept.clone());
        assert_eq!(r.answered(&a, true), Answer::Quit);
        r.removed(&a);
        assert_eq!(r.closed(), Some(kept));
        assert_eq!(r.closed(), None);
        // What each window shows, the one in front first.
        let b = open(&mut r, None);
        let c = open(&mut r, Some("sample:grover-sample.tex"));
        r.front(&b);
        assert_eq!(r.shown(), vec![(b, None), (c, Some("sample:grover-sample.tex".into()))]);
    }

    #[test]
    fn a_kept_window_opens_where_it_was_only_on_a_screen_attached_now() {
        // His screen, and a second one to its left.
        let mac = Rect { x: 0.0, y: 33.0, width: 1470.0, height: 860.0 };
        let left = Rect { x: -1920.0, y: 0.0, width: 1920.0, height: 1080.0 };
        let frame = |x, y| Rect { x, y, width: 1280.0, height: 820.0 };
        assert!(on_screen(frame(95.0, 51.0), &[mac]));
        assert!(on_screen(frame(-1800.0, 100.0), &[mac, left]));
        // The second screen unplugged.
        assert!(!on_screen(frame(-1800.0, 100.0), &[mac]));
        // Most of it off the left edge, 80 points of its title bar still on.
        assert!(on_screen(frame(-1200.0, 100.0), &[mac]));
        assert!(!on_screen(frame(-1210.0, 100.0), &[mac]));
        // Its title bar under the menu bar, or below the screen's foot.
        assert!(!on_screen(frame(95.0, 20.0), &[mac]));
        assert!(!on_screen(frame(95.0, 880.0), &[mac]));
        assert!(!on_screen(frame(95.0, 51.0), &[]));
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
        let area = Rect { x: 0.0, y: 33.0, width: 1470.0, height: 860.0 };
        let size = (1280.0, 820.0);
        assert_eq!(cascade((0.0, 33.0), size, area, &[]), (26.0, 59.0));
        // Past the foot: a step right, at the top.
        assert_eq!(cascade((26.0, 59.0), size, area, &[]), (52.0, 33.0));
        // Past the right side too: the top left.
        assert_eq!(cascade((180.0, 59.0), size, area, &[]), (0.0, 33.0));
        // A window bigger than the screen goes at the top left.
        assert_eq!(cascade((10.0, 40.0), (2000.0, 820.0), area, &[]), (0.0, 33.0));
        // On a second screen to the left.
        let left = Rect { x: -1920.0, y: 0.0, width: 1920.0, height: 1080.0 };
        assert_eq!(cascade((-1800.0, 100.0), size, left, &[]), (-1774.0, 126.0));
        // A window already at the place: a step past it (found in the real
        // app, where the third window covered the second whole).
        assert_eq!(cascade((95.0, 51.0), size, area, &[(95.0, 51.0), (121.0, 33.0)]), (147.0, 59.0));
        assert_eq!(cascade((180.0, 59.0), size, area, &[(0.0, 33.0)]), (26.0, 59.0));
        // No room right either: it stays on the last place.
        let full: Vec<(f64, f64)> = (0..8).flat_map(|i| [(i as f64 * STEP, 33.0), (i as f64 * STEP, 59.0)]).collect();
        assert_eq!(cascade((182.0, 59.0), size, area, &full), (182.0, 59.0));
        // Page's PDF window, 720 by 900, is taller than his screen: each one
        // more goes a step right, at the top (macOS centres the first).
        let pdf = (720.0, 900.0);
        assert_eq!(cascade((375.0, 33.0), pdf, area, &[(375.0, 33.0)]), (401.0, 33.0));
        assert_eq!(cascade((401.0, 33.0), pdf, area, &[(375.0, 33.0), (401.0, 33.0)]), (427.0, 33.0));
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
