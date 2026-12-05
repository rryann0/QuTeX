//! Quitting asks about unsaved changes wherever the quit comes from: ⌘Q, the
//! Dock's menu or logging out (decision of 2026-12-05). macOS asks the app's
//! delegate whether it may quit; tao, the window layer under Tauri, doesn't
//! answer, so macOS would quit at once. This gives tao's delegate the answer:
//! "later", while the page asks about unsaved changes as closing the window
//! does, then the page's yes or no. Logging out waits for it too.

use objc2::ffi::class_addMethod;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{MainThreadMarker, sel};
use objc2_app_kit::{NSApplication, NSApplicationTerminateReply};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};

/// Tells the page that macOS wants to quit; false when there is no page to
/// ask (its window already closed).
static ASK: OnceLock<Box<dyn Fn() -> bool + Send + Sync>> = OnceLock::new();
/// The page listens for the question; until it does, the app quits at once.
static READY: AtomicBool = AtomicBool::new(false);
/// A question is out, waiting for the page's reply.
static ASKING: AtomicBool = AtomicBool::new(false);

type ShouldTerminate = extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> NSApplicationTerminateReply;

// -applicationShouldTerminate:
extern "C-unwind" fn should_terminate(_this: *mut AnyObject, _cmd: Sel, _sender: *mut AnyObject) -> NSApplicationTerminateReply {
    let Some(ask) = ASK.get() else {
        return NSApplicationTerminateReply::TerminateNow;
    };
    if !READY.load(SeqCst) {
        return NSApplicationTerminateReply::TerminateNow;
    }
    if ASKING.swap(true, SeqCst) {
        // Already asked; that question's answer decides.
        return NSApplicationTerminateReply::TerminateCancel;
    }
    if !ask() {
        ASKING.store(false, SeqCst);
        return NSApplicationTerminateReply::TerminateNow;
    }
    NSApplicationTerminateReply::TerminateLater
}

/// Gives tao's delegate the answer. Call once, on the main thread, once the
/// app is built (tao sets its delegate when it starts).
pub fn install(ask: impl Fn() -> bool + Send + Sync + 'static) {
    let _ = ASK.set(Box::new(ask));
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let Some(delegate) = NSApplication::sharedApplication(mtm).delegate() else {
        return;
    };
    let object: &AnyObject = delegate.as_ref();
    let class: *const AnyClass = object.class();
    // SAFETY: the function has the method's arguments and result, which the
    // type string spells: an NSUInteger (Q on 64-bit Macs), the object, the
    // selector and the sender. If tao ever answers itself, the method is
    // already there and nothing is added.
    unsafe {
        let imp = std::mem::transmute::<ShouldTerminate, Imp>(should_terminate);
        class_addMethod(class.cast_mut(), sel!(applicationShouldTerminate:), imp, c"Q@:@".as_ptr());
    }
}

/// The page listens for the question from now on.
pub fn ready() {
    READY.store(true, SeqCst);
}

/// The page's answer: quit, or stay. Must run on the main thread.
pub fn reply(quit: bool) {
    if !ASKING.swap(false, SeqCst) {
        return;
    }
    if let Some(mtm) = MainThreadMarker::new() {
        NSApplication::sharedApplication(mtm).replyToApplicationShouldTerminate(quit);
    }
}
