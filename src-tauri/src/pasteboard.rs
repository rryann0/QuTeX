//! Copy as quantikz puts its text on the Mac's pasteboard, as ⌘C does.

#[cfg(target_os = "macos")]
use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
#[cfg(target_os = "macos")]
use objc2_foundation::NSString;

/// Puts `text` on `board` as plain text, in place of what was there.
#[cfg(target_os = "macos")]
fn put(board: &NSPasteboard, text: &str) -> Result<(), String> {
    board.clearContents();
    // SAFETY: a constant AppKit defines, read only.
    let kind = unsafe { NSPasteboardTypeString };
    if board.setString_forType(&NSString::from_str(text), kind) {
        Ok(())
    } else {
        Err("Couldn’t put the text on the pasteboard.".into())
    }
}

/// Copies `text`, as ⌘C would.
pub fn copy(text: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return put(&NSPasteboard::generalPasteboard(), text);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = text;
        Err("Copying isn’t built for this system yet.".into())
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    // On a pasteboard of the test's own, so the Mac's own stays as it was.
    #[test]
    fn puts_the_text_on_the_pasteboard() {
        let board = NSPasteboard::pasteboardWithUniqueName();
        let text = "% Needs \\usepackage{tikz}\n\\begin{quantikz}\n  \\lstick{$\\ket{0}$} & \\gate{H}\n\\end{quantikz}\n";
        put(&board, text).unwrap();
        // SAFETY: as above.
        let kind = unsafe { NSPasteboardTypeString };
        assert_eq!(board.stringForType(kind).unwrap().to_string(), text);
        put(&board, "second").unwrap();
        assert_eq!(board.stringForType(kind).unwrap().to_string(), "second");
        board.clearContents();
    }
}
