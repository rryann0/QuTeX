# Spec

Phase 2, written 2026-12-05. Ryan approved it the same day, with changes (`docs/DECISIONS.md`); they are folded in below. The reasons behind the stack are in `docs/RESEARCH.md`.

## Who it's for

- Students and researchers who write papers with quantum circuits and Dirac notation, and who find LaTeX's syntax and hand-written quantikz slow.
- Anyone writing LaTeX at all: homework, notes, reports. Ryan will use it for most of his LaTeX, so the general editor comes first and the quantum tools sit on top of it. A document that doesn't use a quantum tool gets nothing from it: no packages, no buttons in its way beyond the toolbar's Circuit and |ψ⟩.
- First user: Ryan, with a ~4-page paper on quantum algorithms and music harmony, written now in VS Code with LaTeX Workshop. The app's circuit tools ("copy as quantikz", "save as `.tex` figure") are meant to help that paper before the app can hold the whole of it.
- What they have: a Mac first (Windows and Linux kept possible, tested after v0.1). v0.1 needs TeX installed; a bundled Tectonic comes before anyone without TeX tries the app.

## The main window

Two layouts from the mockups, switched by a toggle at the top right of the toolbar (Page, Panes). Pictures: `screens/phase2/round-2/index.html`, code in `mockups/`.

- Page (layout A): the outline on the left, the document as one white page in the middle, like Word. The PDF opens in its own window, which can go on another screen. A selected block's tools sit on the block.
- Three panes (layout C): the outline and an insert list on the left, blocks in the middle, and a right pane with two tabs: the PDF, and the selected block's settings (for a circuit: caption, label, placement, its OpenQASM and the quantikz it writes). In v0.1 the Selected block tab shows the block's kind and the LaTeX it writes, read-only (decision of 2026-12-05). A change made there (a sphere's state, a gate chip, an image's width) leaves the block selected, with no text selection drawn in its caption (v0.5 step 1).

Which one a document opens in: a document without a circuit opens as a Page, a document with a circuit in Three panes. Clicking the toggle switches at once, and that document then remembers the choice; the app keeps it in its own settings, never in the `.tex`. Adding a circuit doesn't switch the layout while you work. QuTeX > Settings… (⌘,), the gear at the right of the home screen's title bar, or Settings at the foot of a document's sidebar opens a small window of its own. Since 2026-12-08 it has three panes, as a Mac app's Settings window has, chosen from a row of tabs at its top, an icon over each name (his pick, look A of `screens/settings-tabs-1/`): General, TeX and Python. The window's title is the pane's name; the window takes the height of the pane shown, keeping its top edge (up to the screen's free area, under the menu bar and over the Dock; past that the pane scrolls), and is 460 points wide. It opens at the pane looked at last; a way in that is about one pane opens it there (the |ψ⟩ menu's Settings… at General, the no-Python note's Open Settings at Python), and Settings already open moves to that pane. From the keyboard, Tab reaches the tab of the pane shown, ← and → (and Home and End) go from tab to tab and show each pane, and Tab goes on into the pane. General has "Layout for documents": by document (the default: the layout last switched to, or else the one above), always Page, or always Three panes. It applies to documents as they open; the toggle still switches the one in front of you, and that document still remembers it. Below it, Autosave, the same switch as File > Autosave; a Home screen group with "Show the samples" (v0.4 step 4's follow-up), off once both samples are removed from Recent; and the |ψ⟩ menu's "Put in the symbol alone" ("Notation helpers" below). TeX has "TeX, for the PDF" ("Compiling" below) and Python has "Python, for Bloch spheres and Qiskit code" ("Finding Python", under "Bloch sphere" below). Built in step 5, in panes since 2026-12-08.

What both share:

- A toolbar in the title bar: Home (the home screen, in the same window since his ask of 2026-12-15, "Windows" below), the sidebar button, the file name (pressing it opens the Document panel, "The preamble" below), a style menu (Paragraph, Heading 1 to 3), bold, italic and inline math (as typing `$`), buttons to insert an equation, a list, a raw LaTeX block and a circuit, the |ψ⟩ menu ("Notation helpers" below), Save when there is something autosave won't save (a sample, where it reads "Save…" as it asks where; a change with autosave off; a file moved or a save that failed), whether the PDF is up to date, Compile, and the layout toggle. Undo and redo stay in the Edit menu and ⌘Z. The menu's Undo and Redo do what ⌘Z and ⇧⌘Z do where the cursor is: in the document (the circuit editor's changes included), an equation, a code box or a field (his pick of 2026-12-06). In a narrow window, or when the toolbar doesn't fit (a long file name, Save and the PDF's state at once), the insert buttons show their icons only. With less room still, the buttons on the right (Save, the PDF's state, Compile, Open PDF, Page and Panes) do too, keeping their tooltips and their names for VoiceOver, and the file name is cut short (…) by as much as the toolbar needs, to no less than 120px (its full name is in its tooltip). With less room still, the style menu, bold, italic, inline math and the insert buttons move to a second row under the blue band, light like the sidebar, as Word's ribbon sits under its title bar; there the insert buttons keep their words (down to about 790 wide since the Table button of v0.5 step 4; icons only below) and the file name shows whole (his pick of 2026-12-06, look B of `screens/narrow-1/`). Each step comes back once there is room. The PDF's state is counted at its widest words, "PDF out of date", so a step doesn't change while typing as the state changes (v0.3 step 5). The real window opens 1280 wide, where the sample, with its Sample tag and Save…, needs the second step; the second row comes below about 1000 wide for a saved file (1100 for the sample; the Figure button of v0.3 step 3 moved both by 30; step 4's chevrons on Circuit and Figure are drawn small while the insert buttons show icons only, so they didn't move them) and holds everything down to the window's narrowest, 720. Tab goes through the band, then the second row.
- A status bar: saved or not, which TeX is used, how long the last compile took, the PDF's page count.
- Notices that pop up at the bottom of the window, above the status bar, for what is easy to miss there (his ask after v0.2 step 2). A note says what was just done ("Added \usepackage{amsmath} to the preamble", "Saved the figure as grover-2q.tex") and leaves after six seconds, or six seconds after the pointer leaves it. A problem (a save that failed, a file moved or unreadable, a PDF that couldn't be put next to the file, OpenQASM that didn't read) is red and stays until it is fixed or closed; closed, it shows again only if it ends and starts again. Each has a × to close it, reached with Tab. Up to three notes show at once, the newest at the bottom; one put up again moves to the bottom. A notice that comes up over the line being typed moves the page up so the line shows, and typing keeps the line above them. They are cards at the bottom right, the newest lowest; a problem's card is tinted red (his pick of look B from `screens/notices-2/`, 2026-12-05). Pictures: `screens/notices/index.html`.
- Typing `/` at the start of an empty line opens the insert list, as in Notion.
- A selected block gets a thin outline and its type, in a small tinted tag, in the left margin; when the margin is too narrow for it (a narrow window), the tag sits on the outline's top edge, at the right. The outline is blue, or its kind's colour (below); red when the block has an error.
- A selected block leaves no text selected in the page (v0.4 step 1, his pick of 2026-12-07; `src/editor/quietSelection.ts`): the browser's selection is a caret, so macOS's Writing Tools have no text to put their button on (before, a double click on the References block brought the button up over the page). Every block selected whole: those without text of their own (an equation, raw LaTeX, the title, References) and, since 2026-12-09 (his yes), those with it (a table, a figure with its caption, a theorem). The caret sits in an empty mark the app doesn't read, out of the page's flow, at the start of the block's first text, or for a block with no text of its own of the nearest text after it (before it, at the document's end). Turning Writing Tools off in the web view changed nothing (tried 2026-12-07).
- A narrow window (his picks of 2026-12-06): in Page, the white page narrows to fit when the window is too narrow for its 816px, its side margins first (from 104px down to 28px), keeping the type's size, so the equation numbers stay in view. In Three panes the column's margins narrow the same way, and in a window under 1000 wide Three panes starts with the sidebar hidden: on switching to it, on opening a file in it, and when the window is made that narrow. The sidebar button brings it back; it comes back by itself once the window is 1000 wide or more, or the layout is Page, unless it was hidden or shown by hand in between. In Page the same holds while the Document or References panel is open in a window under 1000 wide (2026-12-17; at 735 the page beside the panel was a letter wide). In a narrow window the status bar cuts the TeX's name first, then the last compile's time, each with "…" and whole under the pointer; the rest, the page count included, keeps its size.
- Punctuation after inline math stays with it (his picks of 2026-12-06): WebKit allows a line break after any piece of math, so closing punctuation straight after math that is a few pixels too wide hangs into the margin instead of starting the next line: commas, full stops, semicolons, colons, question and exclamation marks, closing brackets and closing quotes, alone or several together. A space at a line's end hangs past it, as in the PDF. Commas and full stops hang by CSS (`hanging-punctuation`); the rest are measured once the text is laid out and given a negative margin as wide as themselves (`src/editor/hang.ts`), only ever at a line's end. Only the view changes: the file is the same.
- Colour (his pick of 2026-12-06, looks A and B of `screens/colour-1/`; built: `screens/colour/`): the title bar, with its toolbar, is the icon's blue (#2563EB) with white icons and words on it, in a document's window and on the home screen; the style menu stays a white box, and the error count a pale red tag. Below it, each kind of block that is more than text has its own colour, the same wherever it shows: equation violet, list teal, raw LaTeX amber, circuit blue. It colours the insert list's and the `/` menu's icons, a dot before each equation and figure in the outline, the selected block's outline and tag, the Selected block pane's heading and the circuit editor's name. From v0.3 (his pick of 2026-12-06): histogram green (#15803d), image slate (#475569), Bloch sphere magenta (#a21caf), references stone (#78716c); the References block has no dot in the outline, as the title and abstract have none. Text, headings, the title and the abstract stay ink. Raw LaTeX's box on the page is a warm white, so code stands apart from the paper. Text on colour is at least 4.5:1 and icons 3:1.
- The document's text uses KaTeX's Computer Modern-style font, so text, math and the PDF look alike. Math in the document is the size of the text beside it, as TeX sets it, drawn or being typed (his yes, 2026-12-19). The interface uses the system font. Icons are Lucide. The PDF is drawn by pdf.js.

## Home screen

What the app opens to when no document is open, and what ⌘N (File > New…) shows (`screens/phase2/round-2/home.png`; as built, `screens/v0.1-step-5/`). The app starts here unless it was given a file or offers a recovery copy. Built in step 5. Since v0.4 step 4 it is a window of its own, and ⌘N leaves the document open ("Windows" below).

- The title bar holds the QuTeX wordmark (`docs/brand/qutex-wordmark.svg`).
- New document: one tile per template in one row (Paper, arXiv, IEEE, APS, Homework; his pick of 2026-12-07), each showing the top of the template's first page as compiled. Picking one asks for a name and a place (the Save dialog, starting at `paper.tex` or `homework.tex`), writes the template there, and opens the new document with the Document panel at Title. arXiv is a plain preprint (article 11 pt, 1-inch margins, authblk, hyperref); IEEE is IEEEtran's conference layout and APS REVTeX 4.2's Physical Review Letters, reprint; the person changes either in the Document panel's Layout, and only there: a tile stays one click (his pick of 2026-12-08). The tiles are PDFs compiled from the templates by `npm run templates` into `src/assets/templates/`; the Homework tile shows the day they were compiled, from `\today`.
- Open… (⌘O), for any `.tex` file.
- Recent: the documents opened last, newest first (up to 20), each with its folder (`~` for the home folder) and when the file last changed ("Edited today", "Edited yesterday", "Edited 2026-11-28"). Clicking one opens it. A file that is gone drops off the list. A document goes to the top when it is opened, and when it is first saved somewhere (a sample saved as a copy). The app keeps the list in its own settings file.
- After Recent, the two samples (`grover-sample.tex`, `homework-sample.tex`), tagged Sample and saved nowhere.
- Each row has a menu (his ask and picks of 2026-12-08; pictures in `screens/v0.4-step-4-menu/`): a right-click on the row, or its ⋯ button, which shows at the row's right end while the pointer is on it (Tab reaches it too). It is macOS's own menu, as Finder's right-click menu is, so it takes the Mac's light or dark look and its keys and VoiceOver work as in every Mac menu. For a file: Open, Open in New Window; Show in Finder, Rename…, Duplicate; Remove from Recent, Move to Trash…. For a sample: Open, Open in New Window; Remove from Recent.
  - Rename… turns the name into a field with the part before `.tex` selected, as in Finder: Return renames (`.tex` is added when left off), Esc or a click elsewhere keeps the old name. A name in use, an empty one, one with `/` or `:` or one starting with a dot is refused with why, and the field comes back with what was typed, to fix, as in Finder. The PDF beside it, if Compile made one, takes the new name too. A file open in a window is renamed by that window, between its saves, and the window takes the new name; changes not saved yet go to the new name when saved.
  - Duplicate puts "paper copy.tex" beside it ("paper copy 2.tex" and on, as Finder names copies), at the top of Recent; the PDF stays.
  - Move to Trash… asks once: "Move paper.tex to the Trash?", with Move Both when the PDF Compile made is beside it (Move paper.tex Only, Cancel), else Move to Trash and Cancel. Moved, it drops off Recent and can be taken back out of the Trash in Finder. A file open in a window is closed first, asking about unsaved changes as closing the window does.
  - Remove from Recent takes the row off the list and leaves the file. For a sample, it takes the sample off the home screen; Settings' "Show the samples" brings both back. With nothing in Recent and no samples, one line says "The documents you open show here."
- Nothing on the home screen can be selected as text (his ask of 2026-12-08).

The templates (`mockups/public/sample/template-paper.tex` and `template-homework.tex`):

```latex
\documentclass[11pt]{article}
\usepackage{amsmath}

\title{[Title]}
\author{[Author]}
\date{}

\begin{document}

\maketitle

\begin{abstract}
[Abstract]
\end{abstract}

\section{Introduction}

\end{document}
```

```latex
\documentclass[11pt]{article}
\usepackage{amsmath}
\usepackage{amssymb}
\usepackage[margin=1in]{geometry}

\title{[Course]: homework [number]}
\author{[Your name]}
\date{\today}

\begin{document}

\maketitle

\section*{Problem 1}

\section*{Problem 2}

\end{document}
```

More templates (arXiv, IEEE, APS) stay "later".

Keyboard:

| Keys | Does |
| --- | --- |
| ⌘N | The home screen's window, to start or open a document |
| ⌘, | Settings |
| ⌘O | Open a `.tex` file |
| ⌘S | Save now (autosave also saves on its own) |
| ⌘B, ⌘I | Bold, italic |
| `$` | Starts inline math; the closing `$` ends it |
| ⌘⇧E | New equation block |
| ⌘⇧L | New raw LaTeX block |
| ⌘↩ | Compile now |
| ↑ ↓ at a block's edge | Move into the block above or below |
| Esc | From inside an equation, raw LaTeX or circuit block, back to selecting the whole block; in inline math, close it |
| ↩ on a selected equation or raw LaTeX block | Open it for typing |
| ↩ on the selected title block | Open the Document panel at Title (a double click opens it at the line clicked) |
| Esc in the Document panel | Close it, back where you were |
| In the circuit editor: arrow keys | Move the cursor; the gate under it is selected |
| In the circuit editor: H X Y Z S T M, C | Put that gate (C: a CNOT) at the cursor |
| In the circuit editor: ⌫, ↩, Esc | Remove the selected gate; go to its settings; deselect, then close the editor |
| Tab, ⇧Tab in a list | Indent, outdent the item |
| ↩ on an empty list item | Outdent it; at the outer level, end the list |
| ↩ on an empty last line of a theorem or an abstract | Leave it: the line goes after it (onto the empty line there, if one is); its only line stays in it, and the cursor goes below. An abstract's line goes past REVTeX's `\maketitle` after it and IEEE's keywords |

Every button is reachable with Tab and shows a visible focus ring. (WebKit's Tab skips a button unless the Mac's keyboard navigation setting is on, so every button carries `tabindex="0"`.)

## Windows

A window for each document (v0.4 step 4; his picks of 2026-12-08, `docs/DECISIONS.md`). Built in `src-tauri/src/windows.rs` (which window shows what, the menu's commands, quitting, Finder and the Dock) and `src/file/windows.ts` (what a window's page asks of it).

- Each document has a window of its own, and the home screen has one. ⌘N (File > New…) brings the home screen's window forward, or opens it; the document stays open. The Home button at the left of a document's toolbar shows the home screen in that same window, asking first if there are unsaved changes, and closes the document's PDF window, its place kept (his ask of 2026-12-15). So there can be more than one home window; ⌘N brings forward the one used last.
- Picking a template, a Recent file or a sample on the home screen, or Open… there, turns that window into the document. Open… (⌘O) from a document's window opens the file in a new window. A file already open in a window brings that window forward instead, so a file is never open in two windows; a sample the same. The home window reads Recent again each time it comes forward.
- A new window opens at 1280 by 820 points, 26 points below and to the right of the window in front; when that runs off the foot of the screen, a step to the right at the top, as macOS's own cascading does; when that runs off the right side too, at the top left. The first is centred. Page's PDF windows step the same way from one another (his pick of 2026-12-08); the first goes where macOS puts it.
- The menu's commands (Open…, Save, Compile, Undo, Redo) go to the window in front, or to the document whose PDF window is in front. With a PDF window in front, Undo and Redo work in its document as they would with the document in front (v0.5 step 1). Open… with no document window in front (Settings in front, or no window) shows the Open dialog and opens the file in a new window. The Open dialog and the Save dialog for a `.tex` start in the folder of the newest document in Recent that is still there, else Documents, else the home folder, not in whatever folder the app's last dialog was in (found in the real app, v0.5 step 1: after Choose Python… that was a Python's `bin` folder); an image's and a `.bib`'s dialogs keep macOS's memory of their own last folder. The Window menu is macOS's own: it lists every open window by its title (the file's name; QuTeX for the home screen), set in turn so that each of several windows reopened at once gets its own (v0.5 step 1).
- Each document has its own PDF window in Page (Open PDF), which closes with it. It opens where that document's PDF window was when it last closed (by itself, with its document, or at a quit), at that size, while that place is still on a screen; else it steps as above (v0.5 step 1). The place is kept in the app's settings under the document's path, follows a rename, and is never in the `.tex`. Settings stays one window for the app.
- Closing the last window leaves QuTeX running, in the Dock with its menu bar, as Pages and TextEdit do. A click on its Dock icon, or ⌘N, opens the home screen again; with every window in the Dock, the click brings the last one back.
- Quitting (⌘Q, the Dock's menu, logging out) asks each window in turn, the one in front first, then the others from the most recently used. Only a window with unsaved changes has a question; it comes forward for it. Each window that has answered closes, as in macOS's own apps, so Cancel stops the quit with the windows not yet asked still open.
- From Finder: QuTeX is in Open With for `.tex` files (as an alternative, not their default app) and takes `.tex` files dropped on its Dock icon; each opens in a window of its own. Started that way, it opens those files and no home screen.
- At start: the windows that were open when QuTeX last quit open again (his ask of 2026-12-08), each at its place and size, with its PDF window, the one that was in front in front; a window whose screen is gone is placed afresh, and a file moved, deleted or unreadable since is left out without a word. They are kept in the app's settings file when a quit goes through (not when it is cancelled, and not after a crash), and emptied once they've opened. Then the files it was given (Finder, or a path after the program's name), in front of them. With neither: the newest unsaved changes kept from last time if they're wanted back ("Files" below), else the home screen; a home window reopened does the same.

## Files

A document is a `.tex` file, and the app writes only what belongs next to it:

```
my-paper.tex      the document, plain LaTeX
my-paper.pdf      written by Compile
my-paper.bib      from v0.3, when it cites something
figures/          from v0.3, when it has histograms, Bloch spheres or images
```

- A paper in several files (`\input{sections/intro}`) is one document in the window, and each file is saved in its own place ("Files a document brings in").
- Each file is named after the document, so a paper can have a folder to itself and a course's homework can share one.
- LaTeX's build files (`.aux`, `.log`, `.synctex.gz`) go to the app's cache folder (`~/Library/Caches/<app id>/builds/`), not next to the document.
- The app opens any UTF-8 `.tex` file. Other encodings get a message, not a guess.
- Autosave is on: the app writes the file a moment after typing stops (one second), and when you switch to another app or close the window. Because unedited blocks are written back exactly as read (below), an autosave changes only the blocks you edited. File > Autosave turns it off (decision of 2026-12-05), as does the same tickbox in Settings (step 5); then ⌘S saves, and a recovery copy of unsaved work is kept in `~/Library/Application Support/<app id>/recovery/`, two seconds after typing stops and when you switch to another app. The app offers a recovery copy back when it starts (the newest one) and when its file is opened: Restore Changes or Throw Away. Built in step 3.
- Closing a window with unsaved changes (autosave off, or a save that failed) asks: Save, Don't Save, or Cancel. Quitting asks the same, wherever the quit comes from: ⌘Q, the Dock's menu or logging out (decision of 2026-12-05), each window in turn ("Windows" above). tao, the window layer under Tauri, doesn't answer macOS's "may the app quit?" call, so the app answers it itself (`src-tauri/src/quit.rs`): "later", then the answer to the question. Closing and quitting at once asks once. If the app is stopped without asking (a crash, a forced quit), autosave has saved all but the last second of typing, and with autosave off the recovery copy is offered at the next start.
- When the file changes on disk (VS Code, `git pull`): with no unsaved edits the app reloads it and keeps the scroll position and the cursor; with unsaved edits it asks which version to keep (Keep QuTeX's Version, Open the Changed File). The app looks at the file's stamp (when it last changed, its size and its file number) every second, when the window gets focus, and before every save, so a save never writes over a change it hasn't seen.
- A file moved or deleted, or one another app left unreadable (not UTF-8): the status bar says so in red, a notice pops up, and autosave waits; ⌘S writes the app's version there again. A save that fails also shows in red, in both; the changes stay, a recovery copy is kept, and closing asks.
- The samples, opened from the home screen, are saved nowhere: ⌘S asks where to save a copy, and from then on it is a file like any other.
- The status bar's first part says which of these holds: "Saved automatically", "Saved" or "Not saved: ⌘S saves" (with "Autosave off" beside it), "Reloaded: … was changed in another app" for six seconds (a note says it too), or the problem in a few red words, "Couldn’t save", "File moved or deleted" or "Can’t read the file", with the whole sentence under the pointer, as its notice says it whole (decision of 2026-12-05). A PDF that couldn't be put next to the file shows as "PDF not put next to the file" in red, the same way.

### Why plain `.tex` works, and what it costs

Ryan asked for papers that stay plain `.tex` and `.bib` he can open anywhere. They do. Headings, paragraphs and equations are written as ordinary LaTeX with nothing extra. The app keeps its own notes only where LaTeX alone can't hold them, and puts them in comments, which TeX ignores:

- a circuit keeps its OpenQASM in about a dozen comment lines above its figure (v0.2);
- a histogram and a Bloch sphere keep their data the same way (v0.3).

The cost: those comment lines are visible in VS Code, and a circuit's quantikz edited by hand no longer matches its OpenQASM. The app notices that and asks (see "Circuit").

### Reading a `.tex` back into blocks

This is risk 1 in `docs/RESEARCH.md`. The file is split into the preamble (up to and including `\begin{document}`), the body, and the end (`\end{document}` onward). The body becomes blocks, tried in this order:

1. `% begin circuit <id>` through `% end circuit <id>`: a circuit block when its OpenQASM reads, a `figure` or `figure*` follows it, and its caption holds only the inline markup below; otherwise one raw LaTeX block (see "Circuit"). `% begin histogram <id>` through `% end histogram <id>` is read the same way (see "Histogram"); Bloch spheres use the same kind of markers in v0.3. Other comment lines become a raw LaTeX block of their own, even between two lines of a paragraph, so the text around them stays editable.
2. `\begin{name}` through its matching `\end{name}`, nested environments counted:
   - `equation`, `equation*`, `align`, `align*`: an equation block;
   - `abstract`: an abstract block;
   - `acknowledgments`, `abstract*` and `IEEEkeywords`: the same block under its own name (v0.5 step 7);
   - `itemize`, `enumerate` or `description`, with no options or with options of enumitem's or the enumerate package's that QuTeX knows ("List"; kept as read), whose items hold the inline markup below, nested lists, labels of their own, and blocks (v0.5 step 7, "List"): a list block;
   - `figure` in exactly the shape the app writes: a figure block (v0.3);
   - anything else: a raw LaTeX block.
3. `\[ … \]`: an equation block (kept as `\[ \]` until edited).
4. `\section{…}`, `\subsection{…}`, `\subsubsection{…}` or their starred forms, with nothing after it but its `\label{…}`: a heading block. The label may also be in the title or alone on the next line, and the title may run over several lines (v0.5 step 7). A line starting with a sectioning command that doesn't fit (a short title in `[…]`, a comment after it, `\chapter`) becomes a raw LaTeX block of its own.
   `\paragraph{…}` starting a paragraph, its title on the same line and holding only the inline markup below, is a run-in title: the paragraph block keeps it and shows it in bold at the start of its first line, as LaTeX prints it (step 2). Any other `\paragraph` line becomes a raw LaTeX block of its own.
5. `\maketitle` alone on a line: the title block. `\input{…}` or `\include{…}` alone on a line: a block of its own, which shows the file in its place when it can (v0.5 step 7, "Files a document brings in").
6. Any other lines are grouped into paragraphs at blank lines. One with text in it becomes a paragraph block; a command in it beyond the inline markup below is kept in its place as a piece of LaTeX (next paragraph). One of commands only (`\newpage`), a comment line, and one with a display, a definition or a page break in it become a raw LaTeX block.

**Pieces of LaTeX in text (v0.5 step 7).** Until then one unknown command made its whole paragraph raw LaTeX. Now the command with its arguments, or a comment to the end of its line, is an inline piece (`tex`), and the text around it is text: `\SI{5}{\nano\second}`, the paper's own macros, `{\bf …}`, `\\`. The same holds in headings, captions, abstracts and list items; a table's cell is still kept whole, as it was. Whatever may be the command's argument belongs to it, past a space or a comment too (`\footnote {…}`): read as text it would lose its braces. A piece is written back as it was read. A piece shows as printed where that can be worked out (`src/latex/printed.ts`, as in a table's cell, with the preamble's macros); one that prints nothing in the line (a comment, a `\label`) is a small tag; any other shows its LaTeX. A click or ↩ opens it to type; ↩, Esc or a click elsewhere closes it, and what was typed becomes text when the editor knows all of it. A brace left open keeps the typing out of the document. A comment inside braces QuTeX reads itself (bold text, a footnote, a group) is a piece in them, so it no longer turns the whole of them into one. Accents (`\"{o}`), `\,` and `\-` are read as their characters, unless the preamble gives that name a meaning of its own (`\renewcommand{\v}` for a bold vector). An edited block writes accented letters as typed, or as commands where the preamble sets an encoding other than UTF-8 and in a chapter's own file that has none typed.

`\cref`, `\Cref` and `\autoref` are reference chips that show what cleveref and hyperref print ("eqs. (1) and (2)", "Theorem 1"), from the preamble's options, `\crefname` and `\...autorefname` (`src/latex/crossref.ts`). They follow the TeX that compiles the document: QuTeX's own has a cleveref of 2022, which names an appendix and a theorem kind on a shared counter differently from TeX Live 2026 (checked with both).

Inline markup a paragraph may hold in v0.1: text, `$…$` and `\(…\)`, `\emph{}`, `\textbf{}`, `\textit{}`, `\ref{}`, `\eqref{}`, `\cite{}` (and since v0.3, `\cite[note]{}`, natbib's `\citep` and `\citet` with one or two notes, and `\nocite{}`), `~`, `--`, `---`, ``` `` ``` and `''`, the escaped characters `\%`, `\&`, `\_`, `\#`, `\$`, `\{`, `\}`, and what the app itself writes for typed characters: `\textasciitilde{}`, `\textasciicircum{}`, `\textbackslash{}`, `\textless{}`, `\textgreater{}`, `\textbar{}`, and an empty `{}` between two characters TeX would otherwise join (`-{}-` is two hyphens, not a dash). `\ket{}` and `\bra{}` work inside math, as braket defines them only there. References and citations show as small chips with their key (v0.1); citations got their numbers, the picker and the References block in v0.3 ("Citations").

An equation's `\label{…}` is read from its own line at the end (as the app writes it) or, in `equation`, right after `\begin{equation}`; anywhere else it stays in the equation's LaTeX.

How the round trip stays exact: each block keeps the exact text it was read from, and the exact blank lines before it. Saving writes an unedited block back from that text; only a block that was edited is written fresh from its data. So opening and saving without edits gives the same bytes, and a small edit is a small change in Git.

The test, run on every build: a folder of sample papers (the app's own output, and hand-written files with hard-wrapped text, comments, `\[ \]`, unknown environments and Windows line endings) must open and save byte for byte the same. A second test writes blocks to LaTeX, reads them back and compares the blocks. If the first test can't be made to pass early in v0.1, v0.1 falls back to the code editor with live preview (decision of 2026-12-05).

### The preamble

The preamble is edited in a Document panel, opened from the file name in the toolbar, or with ↩ or a double click on the title block. `\title{}`, `\author{}` and `\date{}` show as fields when each sits alone on its line with its text on one line (the first of each); otherwise they stay in the code box. The document class and the rest of the preamble are a code box (CodeMirror), with the fields' lines left out of it. Built in step 5:

- Every change saves and compiles like any other edit, and the title block redraws as a field changes.
- Text that would break the command stays in the field, unsaved, with the reason under it: a `%` (write `\%`), a `\` at the end (it would turn the closing brace into a printed one), or braces that don't match yet. Every change must also read back as typed before it is saved, so a field never drops out of the panel.
- The Date field says that `\today` prints the day it compiles, and empty prints no date.
- The code box has its own undo (⌘Z, ⇧⌘Z while typing in it). The document's undo doesn't take back preamble changes: the preamble is kept beside the blocks, not in the editor's document, because changing that document's top node redraws every block.
- A file with no `\begin{document}` (a part meant for `\input`) has no preamble, and the panel says so.
- It is a column on the window's right; the page moves over, and in Three panes it takes the right pane's place while open (look B of three, his pick of 2026-12-05).

The app adds a line to the preamble only when a block is added or changed so that it needs a package the preamble doesn't give yet: after the last `\usepackage` or `\usetikzlibrary` line (so a TikZ library stays next to TikZ), or after `\documentclass` when there is none. A note at the bottom of the window says so ("Added \usepackage{amsmath} to the preamble"); a note from the same change (a paste that left circuits out, say) shows with it. Undo and redo add nothing, and neither does opening a file. A package counts as there when something else gives it: `mathtools`, `physics` or an `ams` class give amsmath; `physics`, or a `\ket` or `\bra` defined in the preamble, give braket. It never removes a line. Step 5 built the first three rows, v0.2 step 2 the circuits' row, v0.2 step 4 the kets' and amsmath for inline math; the others come with their blocks.

| Needed by | Line added |
| --- | --- |
| Equations; `\eqref`; a matrix, `cases` or `\text` in inline math | `\usepackage{amsmath}` |
| Kets and bras | `\usepackage{braket}` |
| Lettered lists, (a), (b), (c) | `\usepackage{enumitem}` |
| Circuits | `\usepackage{tikz}`, `\usetikzlibrary{quantikz2}` and `\usepackage{adjustbox}` |
| Image figures, Bloch spheres | `\usepackage{graphicx}` |
| Histograms | `\usepackage{pgfplots}` and `\pgfplotsset{compat=1.18}` |

A new document starts from a template (see "Home screen").

v0.4 step 3 (rounds 2 and 3; his picks of 2026-12-08):

- The title, authors and date are read wherever the file sets them: the preamble, or lines after `\begin{document}` that start with `\title` or `\author`, as IEEE's and APS's own templates have them (REVTeX allows nowhere else). Those lines are one block, the front block (see "Title"); the panel's fields change them there.
- Authors are a list when they can be read as one (`src/latex/front.ts`): every author open, one under the other (look A), each with a Name, an Affiliation box (one affiliation, or one line of IEEE's address, per line) and an Email when the class has one (not authblk). Remove and Add author change the list; after Remove, the name now in that place has the focus. One author with no affiliation or email shows as one field, Author, with Add author and "Affiliation and email" ("Affiliation" in authblk) under it; either opens the full list, which then stays open. It reads and writes five forms: article's `\author{Name \\ Place \\ \texttt{email} \and …}`, authblk's `\author[1]{…}` and `\affil[1]{…}` (numbered only when the authors' places differ), IEEE's `\IEEEauthorblockN` and `\IEEEauthorblockA`, IEEE's journal form `\author{Name\thanks{Affiliation (e-mail: email).}, Name, and Name}` (each affiliation one line, as it is one footnote), and REVTeX's `\author`, `\email` and `\affiliation` (authors at one place share one). Anything else (an optional argument, other commands among them) leaves `\author{}` as a field. Text LaTeX would misread stays in the list, unsaved, with the reason, as in the fields. Each field or action is its own step of the page's undo when the authors are in the front block.
- Layout, at the top for IEEEtran (Conference or Journal) and REVTeX (Reprint or Preprint, then Journal: the APS journals REVTeX 4.2 names; only for APS, as an APS journal beside `aip` or another society's option would break the line, so another society's journal stays as the file names it, v0.5 step 1), changes that option of the `\documentclass` line. In IEEEtran the authors follow: Journal rewrites author blocks in the journal form, the lines of an affiliation joined with commas, and Conference writes them back as blocks (the joined line stays one line). Authors the list can't read are left as they are.
- The code box leaves out the authors' lines as it does the fields'.
- A References block put in by the app gets the class's style: `IEEEtran` in IEEEtran, none in REVTeX (it picks `apsrev4-2` itself), `plain` elsewhere.

## Blocks

Each block is one Tiptap node. Every block has these fields besides its own:

```ts
interface BlockBase {
  id: string;               // for the app only, never written to the file
  before: 'paragraph' | 'join';
  // 'paragraph': a blank line before it (a new LaTeX paragraph).
  // 'join': a single line break (same LaTeX paragraph), used for an equation
  // inside a sentence so the text after it isn't indented.
  source?: string;          // exact text read from the file; dropped once the block is edited
  sourceBefore?: string;    // exact blank lines before it, as read
}
```

The samples in `mockups/src/sample.ts` use this model, and its `toLatex()` writes the LaTeX shown below. Its output (`mockups/public/sample/grover-sample.tex`, `homework-sample.tex` and the two templates) compiles with pdfLaTeX.

### Title (v0.1)

Shows the title and author as the PDF will. Its fields live in the preamble (see above). Writes `\maketitle`.

From v0.4 step 3: title and author lines after `\begin{document}` are a front block, kept as LaTeX and drawn as the title block; a `\maketitle` after one draws nothing. Each class has its look, compared with its PDF: IEEEtran's title large and not bold, author blocks side by side with no date (in journal layout one run of text, as IEEEtran sets it); REVTeX's title bold, each run of authors at one place joined over that place in italics, "(Dated: …)", and an email as a ∗ footnote under the block; authblk's groups, or its numbered affiliations when marked.

The title, author and date are read with the paragraph's inline markup, plus what title pages often hold: `\texttt{}` in typewriter type, size commands (`\tiny` to `\Huge`, `\normalsize`) drawn at their size to the end of their group, braces `{…}` as a group, `\\` as a line break, `\thanks{…}` as a footnote mark, and `\vspace{…}` not shown. A field holding anything else shows its LaTeX in a code box. Built in step 2.

### Abstract (v0.1)

Inline text, one or more paragraphs.

```latex
\begin{abstract}
This sample page shows Grover's search on two qubits: …
\end{abstract}
```

↩ on an empty last line leaves the abstract, as a theorem's does (his word, 2026-12-09): the line goes after it, past what LaTeX keeps with it, REVTeX's `\maketitle` (REVTeX's abstract comes before it, and text there would print above the title) and IEEE's keywords. On its only line, the line stays and the cursor goes below.

### Heading (v0.1)

`level` 1 to 3, `numbered`, `text` (inline), optional `label`.

Numbers and looks follow the class (v0.4 step 3, checked against each class's `.aux`): article 1, 1.1, 1.1.1; IEEEtran "I. Introduction" centred in small capitals, "A." and "1)" in italics, `\ref` I, I-A, I-A1; REVTeX "I. INTRODUCTION" in bold capitals (math in a heading keeps its case, as `\MakeTextUppercase` leaves it), "A." bold, "1." in italics, centred in reprint; Reviews of Modern Physics and AIP's journals at the left, as their PDFs print them (v0.5 step 1, checked 2026-12-08): RMP in bold sans-serif, its third level plain; AIP's in bold sans-serif in reprint and bold serif otherwise, the third level bold (bold italic out of reprint), an em after the section's number; AIP's journals print one column unless `reprint` is named, so the editor shows them so; `\ref` I, I A, I A 1 with thin spaces; Physical Review Letters numbers none, and a `\ref` to a section prints nothing: the editor shows a faint "no number" tag in its place, with the reason under the pointer, and the PDF is left as it is (his pick of 2026-12-08). IEEE's abstract and keywords run in after "Abstract—" and "Index Terms—"; REVTeX's reprint prints no "Abstract" heading.

```latex
\section{One iteration}
\subsection*{A note}
\section{Results}\label{sec:results}
```

### Paragraph (v0.1)

Inline content: text with bold and italic, inline math, reference and citation chips. An edited paragraph is written as one line. Characters LaTeX treats specially are escaped when typed as text (`%` becomes `\%`, and so on for `& # _ $ { }`; `~`, `^` and `\` become `\textasciitilde{}`, `\textasciicircum{}` and `\textbackslash{}`; `<`, `>` and `|` become `\textless{}`, `\textgreater{}` and `\textbar{}`, because pdfLaTeX's default fonts print them bare as ¡, ¿ and —). Typed double quotes become LaTeX quotes (``` ``like this'' ```); single quotes and apostrophes show as ‘ ’ and are written `` ` `` and `'`. Two hyphens typed become an en dash, written `--`, and a third makes it an em dash, `---`. The Italic button and ⌘I write `\emph{}`; a `\textit{}` read from the file is kept as it is.

```latex
We are given $N = 2^n$ items, one of which is marked.
```

A paragraph may start with a run-in title (`runIn`, inline), shown in bold like LaTeX's `\paragraph`. It is written on the paragraph's first line (step 2):

```latex
\paragraph{Setup.} We are given $N = 2^n$ items, one of which is marked.
```

### Footnotes (v0.5 step 7)

A footnote shows as its raised number in the line, with its text under the block that holds it, below a short rule (round 3, his pick of 2026-12-18). Before, it was a grey tag.

- The Footnote button in the toolbar, after Cite, puts one after the cursor or the selected text and moves the keyboard into its text. It works in paragraphs, lists, theorems, headings and the captions of figures and tables. It is off in a table's cells, equations, raw LaTeX and in a footnote itself.
- The text is edited where it stands, with everything a paragraph's text has: bold, math, cites, references, pieces of LaTeX. A click on the number, or → onto it and ↩, goes into the text. ↩ or Esc goes back to the line, after the number; ↑ and ↓ go between a block's footnotes and out of them. Pasted lines become one run of text. A footnote left empty goes.
- Backspace after a number, or Delete before one, selects the footnote first; a second press takes it out.
- Numbers are counted as the PDF prints them, across files brought in and footnotes inside raw LaTeX, as 1, 2, 3 or as `\renewcommand{\thefootnote}` says (letters, roman numbers, symbols). `\ref` to a `\label` in a footnote shows its number.
- REVTeX prints most journals' footnotes in the reference list, numbered as cites, so there the number shows as a cite does ("[2]"), grey until the first compile with a `.bib`. RMP, the rheology journals and `nofootinbib` keep them at the page's foot, raised.
- In a heading or a caption LaTeX needs more than `\footnote{…}`, so QuTeX writes it and reads it back (`src/latex/noteForms.ts`); the page shows it as anywhere else. The forms were tried in article, KOMA's scrartcl, memoir, amsart, IEEEtran and REVTeX 4.1 and 4.2, with pdfLaTeX 2026 and Tectonic, with and without hyperref and a table of contents:
  - A heading: `\section[The search]{The search\protect\footnote{…}}`, the short title keeping the footnote out of the contents. In REVTeX `\protect\NoCaseChange{\protect\footnote{…}}`, as its headings print in capitals; there the footnote shows in a table of contents too.
  - A caption: `\footnotemark` in the caption, its text in a `\footnotetext` after the figure or table, as LaTeX loses a footnote's text inside one. When LaTeX moves a figure to another page, the text can print at the foot of the page before or after.
  - REVTeX prints a caption's footnotes under the figure or table, with letters of their own (a, b), so the page shows letters there.
- A `\footnote[3]{…}`, and a `\footnotemark` or `\footnotetext` in any other form, stay pieces of LaTeX.

```latex
Each query costs one call\footnote{Counted without the check at the end.} of the oracle.
```

Code: `src/latex/footnotes.ts` (numbers), `src/editor/footnotes.ts` (the text under the block). Checks: `tests/footnotes.test.ts`, `npm run test:footnotes` (WebKit), and `npm run test:tex`, which looks for each number in the PDFs.

### Equation (v0.1)

`latex`, `numbered`, optional `label`, and `env`: `equation` (one line) or `align` (several lines). Shown with KaTeX, with the commands the paper defines itself put in (`\newcommand`, `\def`, `\DeclareMathOperator`, `\DeclarePairedDelimiter`, from the preamble and from the paper's own `.sty` and `\input` files), the commands of physics, dsfont and bbm that papers use most, and the names of the complexity package (`\BQP`, `\QAC`; 366 of them in `src/latex/complexity.ts`, in the font its options pick, with the paper's own `\newclass`, `\newlang` and `\newfunc`) (`src/latex/mathCommands.ts`; v0.5 step 7). The file keeps the paper's own commands; only the drawing has them put in. Typed in MathLive, with a LaTeX button that switches to typing the source in CodeMirror. If KaTeX can't draw it (a macro it doesn't know), the block shows the source and a note that it is drawn in the PDF (the second half left out when TeX reports an error on it).

```latex
Start from the uniform superposition
\begin{equation}
  \ket{s} = H^{\otimes n}\ket{0}^{\otimes n} = \frac{1}{\sqrt{N}} \sum_{x=0}^{N-1} \ket{x}.
  \label{eq:uniform}
\end{equation}
```

Math typed in MathLive (equations and inline math) is written as MathLive gives it, less the braces around one letter or digit after `^` or `_` (`x^n`, not `x^{n}`). An equation whose LaTeX gains a `&` or `\\` outside braces becomes an align. An equation or inline math left empty is removed.

Unnumbered equations use `equation*` or `align*`. A new equation block joins the paragraph above it (`before: 'join'`), as above, because that is what a sentence that runs into an equation needs.

### List (v0.1)

`style` (bullets; 1, 2, 3; or (a), (b), (c)) and `items`, each holding inline content and, if indented, a list of its own. The list's toolbar switches the style; Tab and Shift-Tab indent and outdent an item.

```latex
\begin{enumerate}[label=(\alph*)]
  \item Find the eigenvalues of $A$.
  \item Find an eigenvector for each eigenvalue.
\end{enumerate}
```

Bullets write `itemize`, numbers `enumerate`, letters `enumerate` with `[label=(\alph*)]` (and `\usepackage{enumitem}` in the preamble).

Since v0.5 step 7 (round 2) an item may also have:

- its own label, `\item[(i)]`, drawn in the marker's place as LaTeX prints it, and not counted by the numbers. It is changed in the list's toolbar (Item label; empty takes it off). ↩ at the end of such an item gives the new one the next label where there is one: (i) to (ii), (b) to (c), Step 1: to Step 2:.
- more than a line of text: paragraphs, equations and other blocks after it, in the order the file has them. An equation inserted with the cursor in an item goes into that item. What QuTeX can't read there is raw LaTeX inside the item, and the rest of the list stays a list.

Since v0.5's limits pass (2026-12-19):

- A list's own label format is drawn on its items and in the refs to them, as LaTeX prints it: enumitem's `label=`, `label*=`, `ref=`, `start=`, `resume`, `resume*`, `series=` and `font=`, its short labels and the enumerate package's (`[(i)]`, `[Step 1.]`), and what `\setlist` sets in the preamble (`src/latex/listLabel.ts`). The options stay as read, and in the toolbar none of the styles is pressed. Picking a style there puts QuTeX's own label in the place of the list's and keeps its spacing settings. A list with an option QuTeX doesn't know stays raw LaTeX.
- A list the preamble makes with enumitem's `\newlist{rqs}{enumerate}{2}` is a list, written under its own name. Its labels are what `\setlist[rqs,1]{…}` gives them, its numbers its own (`\arabic{rqsi}`), and picking a style in the toolbar makes it a plain list. An indented item starts a plain list.
- `description` is a list too: each item's term in bold, the text running on after it. The toolbar's Terms button makes one, and its field (Term) has the term of the item the cursor is in. ↩ gives the next item with no term yet.
- In a narrow window the list's toolbar goes on to a second or third row, and the list makes room for it.

### Raw LaTeX (v0.1)

`source`, edited in CodeMirror with LaTeX colors. Written exactly as typed; the app never changes it. Everything the app doesn't know becomes one of these (a TikZ picture, for one), so nothing in a file is lost.

### Circuit (v0.2)

`id` (the figure's label), `qasm` (OpenQASM 2, the format QSound exports), `caption` (inline), `label`, `placement`.

```latex
% begin circuit fig:grover-2q
% OPENQASM 2.0;
% include "qelib1.inc";
% qreg q[2];
% creg c[2];
% h q;
% cz q[0],q[1];
% h q;
% x q;
% cz q[0],q[1];
% x q;
% h q;
% measure q -> c;
\begin{figure}[ht]
  \centering
  \begin{adjustbox}{max width=\linewidth}
  \begin{quantikz}
    \lstick{$\ket{0}$} & \gate{H} & \ctrl{1} & \gate{H} & \gate{X} & \ctrl{1} & \gate{X} & \gate{H} & \meter{} \\
    \lstick{$\ket{0}$} & \gate{H} & \control{} & \gate{H} & \gate{X} & \control{} & \gate{X} & \gate{H} & \meter{}
  \end{quantikz}
  \end{adjustbox}
  \caption{Grover's search for $\ket{11}$ on two qubits: the oracle, then the diffusion step.}
  \label{fig:grover-2q}
\end{figure}
% end circuit fig:grover-2q
```

The marker lines don't name the app, so renaming it later breaks no files.

How the quantikz is written (our own writer, `quantikz2`):

- One row per qubit, each starting with `\lstick{$\ket{0}$}`.
- Each gate goes in the first column where all its qubits are free; a `barrier` starts a new column.
- `h x y z s sdg t tdg sx` become `\gate{H}` and so on; `rx ry rz p u` become `\gate{R_x(\pi/2)}` and so on, with their angles as the file writes them (below).
- `cx` becomes `\ctrl{k}` over `\targ{}`; `cz` becomes `\ctrl{k}` over `\control{}`; `swap` becomes `\swap{k}` over `\targX{}`; `ccx` and `cswap` get two controls.
- `measure` becomes `\meter{}`. Classical wires are not drawn in v0.2.
- The rest of `qelib1.inc` (built in step 1, kept by his pick of 2026-12-05): `sxdg` and `id` are boxes (√X†, I); `cy ch csx crx cry crz cp` are a control over the gate they control, and `c3x c4x c3sqrtx` three or four controls; `u1 u2 u3 u0 cu1 cu3 cu rxx rzz rccx rc3x` are labeled boxes with their name, as a defined gate is. `reset` is a box holding |0⟩, as Qiskit's drawer shows it: quantikz has no reset symbol.
- Several `qreg`s are numbered in the order they are declared; a whole register stands for each of its qubits in turn (`h q;`). A barrier keeps the gates after it on its wires from moving left of the gates before it, and isn't drawn.
- No padding with `\qw`: quantikz2 draws wires by itself.
- Gates the file defines (`gate name q0,q1,… { … }`) are read, and their definitions stay in the stored OpenQASM (decision of 2026-12-05). `mcx` is read by its name and drawn as controls over a target (`\ctrl{}` on each control, `\targ{}`): Qiskit 2.2.1's `qasm2.dumps` writes a multi-controlled X with three or more controls as such a definition, and QSound's harmony walk has one. Any other defined gate is a labeled box across its wires (`\gate[wires=k]{name}`, from its top wire to its bottom one).
- OpenQASM that uses `if` or `opaque` is refused with a message naming the line, and so is OpenQASM that doesn't read: a gate neither `qelib1.inc` nor the file has, the wrong number of angles or qubits, a qubit used twice or past its register's end, a missing `;`, OpenQASM 3, an include other than `qelib1.inc`. In a file, such a circuit stays raw LaTeX.
- Angles are written as the file has them: QSound's `p(0.8)` shows as P(0.8), `ry(pi/4)` as Ry(π/4), `3*pi/4` as 3π/4, `sqrt(2)/2` as √2/2.
- QSound's export, checked 2026-12-05: its harmony walk (4 qubits) uses `ry s p z x cx ccx mcx measure`; its groove, melody and glitch circuits (80, 96 and 48 qubits) use `ry rz cx measure` and are too big for a figure. Its `.qasm` download holds every circuit of a piece, each after a `// name: …` comment line.
- Every circuit sits in `\begin{adjustbox}{max width=\linewidth}`, which shrinks a circuit wider than the text to fit it and leaves one that fits at its size (decision of 2026-12-05); the block adds `\usepackage{adjustbox}` (TeX Live has it). Tried 2026-12-05: a 22-column circuit that ran 342 pt past an 11pt article's margin fits the text, a column of a two-column page and both columns, with no overfull box. In a two-column document, the figure’s settings have a Full width tickbox: it writes `figure*`, so the circuit spans both columns at the top of a page. Reading back, `figure*` ticks it.

What the block shows: the circuit compiled by TeX on its own (a `standalone` file, about 0.5 s on this Mac), kept until the circuit changes. Edit circuit, or a double click on the picture, opens the circuit editor (built in step 3).

The block in the editor (built in v0.2 step 2):

- The picture: TeX's PDF of the circuit alone (`standalone`, TikZ and its `quantikz2` library), drawn by pdf.js at 1.5 times its size, about the size it has next to the page's 17-point text, and narrower when the column is. It is compiled again 0.35 s after the circuit stops changing; the last picture stays meanwhile. Pictures are kept in the cache folder (`circuits/<hash>/`, the newest 200) and in memory (the last 60); two compile at once. A figure drawn again (undo bringing it back) keeps its size while it is redrawn, so the text under it doesn't jump. When TeX can't draw it, the block says "TeX couldn't draw this circuit:" and TeX's first error.
- Under the picture, "Figure n:" and the caption, typed like a paragraph, with `$` for math and the inline markup of paragraphs. A caption that fits one line is centred, as a table's is, and at the left in an IEEEtran journal, as its PDF has it (his yes, 2026-12-19). An empty caption says "Type a caption" and writes no `\caption`, so the figure has no number until one is typed, as in LaTeX (v0.3 step 3; "Figure", Numbers). ↩ in the caption goes to a new line after the figure, Esc selects the whole figure, and ↩ on the selected figure goes back to the end of its caption. A click on the picture selects the figure.
- In Page, the selected figure has a toolbar: Edit circuit (step 3), Copy as quantikz, Save as .tex figure, and Settings, which opens Label, Placement and (in two columns, or for a figure already `figure*`) Full width under it (decision of 2026-12-05). In Three panes those are in Selected block, Edit circuit first, with the caption as LaTeX, the circuit as OpenQASM 2 (editable: each change that reads goes into the figure; a line that doesn't read is explained under the box and the figure keeps the last circuit that read) and the quantikz it writes.
- Label: no spaces, braces, `\` or `%`; text that breaks the rule stays in the field with the reason. The marker lines follow the label while they were the same. Placement: Here or top `[ht]`, Top of page `[t]`, Bottom of page `[b]`, Own page `[p]`; a figure with none shows "LaTeX decides", and one with another (`[H]`, say) shows "[H], as in the file".
- A new circuit (the toolbar's Circuit, the insert list, the `/` menu): an empty two-qubit circuit labeled `fig:circuit-1` (or the next free number), and the three preamble lines it needs. It opens the circuit editor at once, the keys in its grid (his pick of 2026-12-06); Done then puts the cursor in its empty caption. OpenQASM pasted doesn't open it.
- A figure edited by hand shows as raw LaTeX, read-only until he picks, with the offer above it (in Three panes, in Selected block too). Keep my LaTeX also removes its marker lines, so the file opens with it as raw LaTeX next time; its OpenQASM comment lines stay. Rewrite from the circuit writes it again from the OpenQASM, caption, label and placement it was read with.

The circuit editor (round 1's look C, decision of 2026-12-05; mockup code in `mockups/src/circuit/`, pictures in `screens/v0.2-circuit-1/`; built in v0.2 step 3, pictures in `screens/v0.2-step-3/`):

- It docks along the window's foot, across the whole width, 364 points high, in Page and in Three panes. The document stays above it, and the block's picture there is compiled again about 0.35 s after each change (0.48 to 0.91 s for TeX on this Mac in the mockup). In Three panes, the right pane's OpenQASM and LaTeX follow each change.
- Its bar: Circuit and the figure's number, Qubits with − and + (− only when the last wire is empty), undo and redo, how long TeX took for the picture ("Picture compiled by TeX in 0.65 s"; "Picture kept from an earlier compile by TeX" when it came from the cache), or why a gate can't go where it is held, and Done.
- It opens from Edit circuit (the block's toolbar in Page, Selected block in Three panes, where the button then says Editing below), a double click on the picture, or a new circuit. With it open, selecting another circuit in the document switches it to that one; the cursor put in text leaves it where it is (his pick of 2026-12-06). Deleting the circuit it edits closes it. While it is open, notices sit above it.
- Done, or Esc with no gate selected, closes it and puts the keyboard back on the figure: the cursor in its caption when the caption is empty, otherwise the whole figure selected.
- On the left, the gate list in four groups: One qubit (H, X, Y, Z, S, S†, T, T†, √X), With an angle (Rx, Ry, Rz, P, U), Two or more qubits (CNOT, CZ, Swap, Toffoli, CSwap), Measure and barrier. In the app the list is one Tab stop, moved through with the arrow keys.
- In the middle, the grid: one wire per qubit, named q0, q1, … and starting at |0⟩; gates as labeled boxes, controls as dots joined by a line, a swap's ends as ×, a barrier as a dashed line. A gate goes in the first column its wires leave free, as the figure places it, so one dropped to the right of empty space slides left; one dropped on a gate goes before it, and the gates after it move right. A gate from the list takes the wire it is put on for its first qubit (a control, if it has one) and the wires below for the rest, or above when there's no room below. While a gate is dragged, the grid draws the result before the drop. A control dot can be dragged to another wire. Gates the gate list doesn't have (an `mcx` or a defined gate from a file) show and can be moved and removed the same way.
- On the right, the selected gate: its name, its qubits by role (Control, Target; Swaps, With), its angles (numbers, `pi`, `+ - * /` and brackets, as in `3*pi/4`; a wrong one stays in the field with a reason), and Remove gate.
- Keys in the grid: the arrow keys move a cursor (a dashed box) and select the gate under it; H X Y Z S T M put that gate at the cursor and C a CNOT (its control at the cursor and its target on the next wire down, or up from the bottom wire; his pick of 2026-12-06), and the cursor steps past it, so typing H H X puts three gates in a row; ⌫ and Delete remove the selected gate, and with none selected they work as in text: ⌫ removes the gate before the cursor on its wire, Delete the one at the cursor; ↩ goes to the selected gate's first setting; Esc deselects, then closes the editor; ⌘Z and ⇧⌘Z undo and redo. A click on a gate in the list, or ↩ on it, also puts it at the cursor. In an angle field, ↩ writes the angle and Esc puts it back and returns to the grid.
- Undo is the document's: each change in the editor is one step of the document's undo, however quickly the next follows, so ⌘Z in the document after Done takes the editor's changes back too, and ⌘Z in the editor takes back a caption typed before it opened.
- An edited circuit's OpenQASM is written fresh, as an edited block is: one line per gate, in the circuit's order (`h q;` becomes `h q[0];` and `h q[1];`). What it declared stays: its registers and their names, the classical bit each measure writes, and the file's own gate definitions as written. Qubits + grows the last register and − shrinks registers from the end. A measure in a circuit with no classical register adds `creg c[n]`, one bit per qubit; a barrier across a whole register names the register.

Reading back: the app reads the OpenQASM from the comments and the caption, label and placement from their lines, writes the quantikz again, and compares the figure it would write (with the file's own comment lines, caption and label) with the file's, leaving out spaces and line breaks. A figure without the `adjustbox` lines, as written before 2026-12-05, counts as the app's own and, untouched, saves byte for byte the same (decision of 2026-12-05). Any other difference means the figure was edited by hand: a changed quantikz, a line added inside the figure or after it, or OpenQASM changed without its quantikz. Then the block says so and offers "Keep my LaTeX" (the block becomes raw LaTeX) or "Rewrite from the circuit". Until he picks, the file's text is kept as it is. The reading and the check were built in step 1; the offer comes with the block in step 2.

- Copy as quantikz: puts the `quantikz` environment on the pasteboard, after a first line `% Needs \usepackage{tikz} and \usetikzlibrary{quantikz2} in the preamble.` The button says Copied for two seconds. Built in step 2.
- Save as `.tex` figure: asks where with the Save dialog, in the document's folder and named for the label (`fig:grover-2q` gives `grover-2q.tex`; no label gives `circuit.tex`), and writes the whole marked figure there, after a line naming the three packages, for `\input{}` in a paper written elsewhere. It won't write over the document itself. A note says "Saved the figure as grover-2q.tex". Built in step 2.
- Paste OpenQASM: text pasted that is OpenQASM 2 (it starts with `OPENQASM`) becomes circuit blocks, in place of the empty line holding the cursor or after its block. QSound's whole `.qasm` download makes a block for each circuit of up to 16 qubits, labeled from its name (`fig:harmony-walk-2`), with no caption; a note names the ones left out for size (decision of 2026-12-05). The cursor ends where a paste leaves it, in the last figure's caption, and stays in view while the new pictures draw and grow, until the user types, moves the cursor, scrolls or clicks (decision of 2026-12-05). OpenQASM that doesn't read pastes nothing, and a problem notice says why. Built in step 2.
- Qiskit code (v0.3 step 4): a chevron beside the toolbar's Circuit button opens a menu, From Qiskit code… and From OpenQASM… (his pick of 2026-12-06; Circuit itself still puts in an empty circuit at once). Each opens a card under the button to paste or type the code into, run with ⌘↩ or Run (Put in for OpenQASM, which takes OpenQASM 2 as pasting does). Qiskit code is run by the Python Settings picks, the user's own or QuTeX's own (`src-tauri/python/qiskit_code.py`, in a folder of its own, 60 seconds at most), and each QuantumCircuit it leaves in a variable becomes a circuit block, written as OpenQASM 2 by Qiskit's `qasm2.dumps`, labelled from the variable's name (`qc` gives `fig:qc`), in the order the variables were set; a circuit held by two variables comes once; one over 16 qubits is left out and a note names it (his pick of 2026-12-06). Code that stops says where in the card ("The code stopped at line 4: CircuitError: …"), and the card stays. ⌘V of text that imports Qiskit asks first, in a notice: "This is Qiskit code. Run it to put in its circuits?", with Run and Paste as text (his pick of 2026-12-06: pasted code can do anything Python can); Run puts the circuits where the code was pasted; the card puts them after the block the cursor is in (or in place of an empty paragraph there), as every insert button does, even when that is the title block (his pick of 2026-12-07). They come with no caption, so they have no figure number until one is typed, as in LaTeX (his pick of 2026-12-07). With no Python, the card says so and offers Choose Python… and How to install Qiskit; Run in ⌘V's notice with no Python shows a note that says so, with Open Settings, which opens Settings at Python (2026-12-08). Since v0.5 step 5 both offer QuTeX's own Python first, as a sphere's place does ("Without Python" under "Bloch sphere"): the card with Download Python on a row of its own over Cancel and Run, the note with Download Python beside Open Settings.

### Notation helpers (v0.2)

Built in v0.2 step 4. Pictures: `screens/v0.2-step-4/`.

- Typing `|psi>` in text makes inline math, `$\ket{\psi}$`, as the `>` is typed; `<psi|` makes `$\bra{\psi}$` as its `|` is typed, and `<a|b>` makes one `$\braket{a|b}$`. In math (an equation or inline math) they become `\ket{\psi}`, `\bra{\psi}` and `\braket{a|b}` in place. ⌘Z straight after gives back what was typed.
- A name is short and has no spaces: letters, digits, `+ - _ ^ ' ,`, a command and braces, as in `|0>`, `|01>`, `|psi_1>`, `|\phi'>`. A Greek letter's name becomes the letter (`psi` is `\psi`, `Phi` is `\Phi`; only those LaTeX has, so `Alpha` stays as typed), and a `+` or `-` after a letter is raised, as the Bell states are written: `|Phi+>` is `\ket{\Phi^+}`.
- What stays as typed: a `|` and a `>` with a space between them, `||`, and in math an absolute value or a norm before a `>` (`|x|>0`, `\|x>`) and a plain `a>b`. MathLive turns `->` and `|->` into arrows as they are typed; a `>` that ends `|->` or `|Phi->` is read as the minus it was.
- In MathLive a ket, bra or braket is one unit: the arrow keys step over it and ⌫ deletes it whole. Its name is changed by typing it again, or in the equation's LaTeX. (MathLive keeps a `\ket`'s LaTeX as it was read and would drop what is typed into it.) The menu's Ket and Bra put in one that can be typed into, written back as `\ket{}` and `\bra{}`.
- The |ψ⟩ button in the toolbar, after Circuit, opens a menu (his pick of 2026-12-06): Ket and Bra, each with what to type for it; the states |0⟩, |1⟩, |+⟩, |−⟩ and the four Bell states |Φ⁺⟩, |Φ⁻⟩, |Ψ⁺⟩, |Ψ⁻⟩; the gates H, X, Y, Z and CNOT. Its foot draws what the item pointed at puts in, and says whether that is the definition or the symbol alone, with Settings… to change it, which opens Settings at General.
- A state or gate puts in its definition: `\ket{+} = \frac{1}{\sqrt{2}}(\ket{0} + \ket{1})`, |0⟩ and |1⟩ as column vectors, `\ket{\Phi^+} = \frac{1}{\sqrt{2}}(\ket{00} + \ket{11})` and the other Bell states alike, a gate as its name and matrix (`pmatrix`). With Settings' "Put in the symbol alone" a state puts in its ket and a gate its matrix (his pick of 2026-12-06, the switch his own addition).
- Where it goes: while typing math (an equation, inline math, an equation's LaTeX or a raw LaTeX block), at the caret. Otherwise Ket and Bra start inline math at the cursor, the caret in the ket for its name (a new equation when no text has the cursor); a state's symbol goes in the sentence as inline math; a definition or a gate's matrix goes in as a new equation under the block holding the cursor, open for typing.
- Opened with the pointer, the menu leaves the keyboard where it was, so a pick goes in at the caret. Opened from the keyboard (Return, Space or ↓ on the button), it takes the keyboard: the arrow keys move, Return picks, Esc goes back to the button, Tab leaves.
- They write `\ket{}`, `\bra{}` and `\braket{}` and add `\usepackage{braket}`; a matrix in inline math adds amsmath. `\braket{a|b}` is written in braket's one-argument form, which KaTeX also draws. quantikz2 defines `\braket` with two arguments, but only when nothing defined it first, so the app loads braket before TikZ.

### Figure (v0.3)

An image in `figures/`, with its width, caption, label and placement. Built in v0.3 step 3. As the app writes it:

```latex
\begin{figure}[ht]
  \centering
  \includegraphics[width=0.8\linewidth]{figures/setup.pdf}
  \caption{…}
  \label{fig:setup}
\end{figure}
```

**What is read as an image figure.** A `figure` or `figure*` holding one `\includegraphics`, with `width=<share>\linewidth`, `\textwidth` or `\columnwidth`, `scale=` (drawn at that size; a width picked takes its place), or no options at all (the image at its own size), an optional `\centering`, an optional `\caption` and an optional `\label`, in the order image, caption, label or caption, label, image (the caption above); a label in the caption is the figure's. The unit is kept as read, `figure*` is Full width, and a figure that is read but not edited is written back byte for byte. Anything else (two images, `height=`, `angle=`, `trim=`, a comment, a label before its caption, subfigures) stays a raw LaTeX block.

**Finding the file.** In the document's folder, then in the folders `\graphicspath` names, trying `.pdf`, `.png`, `.jpg` and `.jpeg` (and the capitals) when the name has no extension, then in TeX's own tree with `kpsewhich` (`example-image-a` and the like). A file over 64 MB isn't drawn. A file that isn't there shows "figures/x.png isn’t there. Use Replace… to pick it again." in the figure's place, and the files are read again when the window comes back to the front, so an image fixed in another app shows without reopening.

**Putting one in.** Three ways (his pick of 2026-12-06):

- The toolbar's Figure button opens a menu of Image… and Bloch sphere (his pick, look A of `screens/v0.3-round-1/`; built in step 4); Image…, and Image in the insert list and the slash menu, open the Open dialog.
- Image files dragged in from Finder: a line shows where they will land, between the top-level blocks nearest the pointer by height, anywhere over the page's area, its grey margins included.
- A copied image pasted with ⌘V.

PDF, PNG and JPG go in as they are; HEIC, TIFF, GIF, BMP and WebP are made into a PNG by macOS's own `sips`; SVG is refused with a note to export it as PDF, and anything else with a note naming what is taken. A file already in the document's folder (`figures/` included) is used where it is. Others are copied into `figures/` beside the `.tex` under their own name, tidied: lower case, anything but letters and digits made `-` ("Plot One.png" becomes `plot-one.png`). A pasted image is `pasted-1.png` (or `.jpg`). A name taken by a different file gets `-2`, `-3` and on, and the very same image is used again. The sample has no folder, so putting an image in it asks to save it first (the Save dialog); Cancel puts nothing in.

A new figure goes after the cursor's block (where it is dropped, for a drop), at 80% of the line width, labelled from the file's name (`fig:plot-one`, `fig:plot-one-2` when taken), with an empty caption and the cursor in it; `graphicx` is added to the preamble. An empty caption writes no `\caption{}`.

**Numbers.** As LaTeX numbers a figure at its `\caption`, a figure with no caption has no number (his pick of 2026-12-06): its block shows "Type a caption" with no "Figure n:", the Outline lists it as "Image, no caption", and the figures after it keep the PDF's numbers. A label in it takes the number from before the figure, as does any label after a figure (pdfLaTeX's `.aux`, checked). The same goes for circuits and histograms, and raw figures and tables count their `\caption`s.

**Notices.** What happened on disk shows at the bottom of the window: "Copied Plot One.png into figures/ as plot-one.png", "Made photo.heic into a PNG: figures/photo.png", "Saved the pasted image as figures/pasted-1.png", and "Used the existing figures/plot-one.png" when the very same image was already there (his wording). Nothing shows for a file used where it is. Refusals and failures are problems, in red, and stay until closed; plain notes leave after 6 seconds. At most three show; when there are more, the oldest plain notes go first, so a refused SVG stays up while the three images of the same drop come in.

**Selected.** The figure's toolbar has Replace…, its width as Half, 80% and Full (shares of the line), and Settings: label, placement, a slider for any other width (10 to 100% in steps of 5) and the file's name, plus Full width in a two-column document, which makes it a `figure*` (his pick, look A of `screens/v0.3-round-1/`; no drag handles). Replace… keeps the width, its unit and the caption. Three panes shows the same settings in the Selected block tab. ⌘Z takes a figure out again; its file stays in `figures/`.

### Citations (v0.3)

Built in v0.3 step 5 (pictures in `screens/v0.3-step-5/`).

**The References block.** A document's references are one block, read in either of two forms:

- A `.bib` beside the document: `\bibliographystyle{plain}` and `\bibliography{paper}`, each line alone, in either order, or the `\bibliography` line alone with the style set elsewhere (the preamble, say). `paper` is `paper.bib` in the document's folder. Several files are read too, `\bibliography{refs,more}` (his answer of 2026-12-07). latexmk runs BibTeX by itself, and again when a `.bib` changes.
- A `thebibliography` written in the file (decision of 2026-12-06), also inside a group that sets its type size, as his paper's is (`{\footnotesize …}`). Each `\bibitem`'s key, label and text are read; an item changed is written fresh, and every other one stays byte for byte with the line breaks around it.

The block shows the list as the PDF prints it, under the heading the class gives it (References in an article, Bibliography in a report or book), numbered as the PDF numbers it, with italics, bold, accents, dashes and links drawn as text. For a `.bib` that is BibTeX's `.bbl` from the last compile, so only cited entries show, in the style's order; for a written list, its items, numbered as LaTeX numbers them (an item with a `[label]` shows it and doesn't step the number). With natbib printing authors and years, the list has no numbers, each entry hanging. Until there is a list it says why, in place: "Save the document to keep its references in a .bib file beside it." (the sample), "paper.bib isn’t beside the document yet. Add references in References, and QuTeX makes it.", "more.bib isn’t beside the document, so BibTeX stops. …" (the second of two files), "The list shows here once the document has compiled.", "BibTeX made no list. The compile’s errors say why.", "Nothing is cited yet, so the PDF lists nothing. Type [@ in the text to cite a reference."

Selected in Page, the block's toolbar has Edit references, the Style menu (for a `.bib`) and where the references are ("paper.bib, 5 references", "refs.bib and more.bib, 12 references", "paper.bib, no references yet", "3 references written in this file"). A double click or ↩ opens the panel. Three panes shows the same in the Selected block tab, with the LaTeX it writes. The block is in the insert list and the `/` menu as References ("/bib" finds it). Putting it in when the document has one selects that one; otherwise it goes at the document's end with `plain` and the document's own name (`paper.tex` gives `paper.bib`, made empty beside it, with the notice "Made paper.bib beside the document for its references"), and an empty line holding the cursor goes, as for other blocks. The panel opens either way. Its Outline row is References.

**Style** (his pick of 2026-12-07). A segmented pick of plain (by author, numbered [1], [2], …; the default) and unsrt (in the order first cited), plus a style the file already had (`abbrvnat`, say), kept and shown. A style set in the preamble is changed there, not added to the block.

**The References panel.** On the window's right, like the Document panel, and never both at once (his pick of 2026-12-06, look A of `screens/v0.3-round-1/`); Esc closes it. It opens from Edit references, the block's double click or ↩, the insert list when the block is there, and the cite picker's Open References. At its top, where the references are, then Paste BibTeX and Import .bib… (a written list has Add a reference instead), and a search by author, title, year or key. Each row: authors and year, title, key, the number the PDF gives it and how often the document cites it ("Not cited yet", "Cited once", "Cited twice", "Cited 4 times", or "Listed, not cited" for one a `\nocite` names), in the PDF's order, then the rest in the file's. With two `.bib` files or more, a row names its file, and a key both files have says which one BibTeX takes ("refs.bib has this key too, and BibTeX takes it from there."); the panel names a file that isn't there ("more.bib isn’t there, so BibTeX stops."). An opened row shows its BibTeX in a code box, with Cite here and Remove; a written list's item shows Key and Text, as LaTeX.

- Every change is written to the `.bib` at once, whatever Autosave says, so the next compile uses it (his pick of 2026-12-07). The BibTeX box writes 400 ms after the last key, and only BibTeX it can read: one entry, nothing outside it, braces that match ("Not saved: Its braces don’t match, so BibTeX couldn’t read it."). The rest of the file (comments, `@string` lines, other entries, their spacing) stays byte for byte. The document's ⌘Z doesn't take these changes back; the box has its own undo. A key changed in the box is followed, so its row stays open where it is and the box keeps the keys.
- A key changed (in the BibTeX box, or a written list's Key) is changed in the document's cites too, `\nocite` included, in the same change, with a note saying how many: "Renamed grover1996 to grover96 in 2 cites" (his answer of 2026-12-07). Each cite keeps its spacing and notes; a cite that already has the new key loses the old one. While the key is typed, the cites renamed so far are followed, so a key passed through on the way that another cite uses doesn't take that cite along; the note counts from the key it started as, and says "Renamed grover1996 back in 2 cites" when it returns. For a written list the item and its cites are one change to the document, one ⌘Z; for a `.bib` the file is written at once, as above, and the cites are a change to the document.
- Paste BibTeX adds what is pasted at once, or shows why it can't, and holds typed text until Add (or ⌘↩); with two `.bib` files or more it has an Into pick, the first file by default. Import .bib… adds a file's entries (to the first file). Keys already in any of the files are left out, and the notice says so ("Added 3 references from old.bib to paper.bib; one was there already and left out", "grover1996 is already in paper.bib", "They are all in paper.bib already"). With no block yet, the first reference added makes the `.bib` and the block.
- Remove on a reference the document still cites asks in place, "Cited twice. Remove it anyway?" with Remove and Keep; an uncited one goes at once (his pick of 2026-12-07).
- A key can't hold spaces, commas, braces or `\ % # ~`, nor be one already taken; the field says so.
- The sample has no folder, so its panel says adding the first reference asks where to save the document.
- Looking entries up by DOI would need the internet, which the app doesn't use.

**Citing.** Typing `[@` in text, or the Cite button beside Inline math (it types the `[@`), opens a list of the references at the cursor (moved left when it would run past the window's edge); letters after it narrow it by author, title, year or key. ↑ and ↓ pick; ↩, Tab or a click puts in `\cite{key}` where the `[@…` was. Esc closes it, and takes the `[@` away when Cite typed it and nothing followed. With no references it says "No references yet." with Open References, which takes the `[@` away and opens the panel; with none matching, "No reference matches. Add it in References."

A reference picked with the cursor just after a cite chip goes into that `\cite` (or `\citep`, `\citet`), keeping its spacing (`\cite{a, b}` stays spaced), and a key it already has isn't added twice (his pick of 2026-12-07). It doesn't go into a cite with a note, which would then cover both, nor a `\nocite`.

**Cite chips.** A `\cite` shows what the PDF prints, [3], or [1, 2] for one with several keys (his pick of 2026-12-07), with its keys under the pointer: the numbers from the last compile's `.bbl`, or a written list's own numbers and labels at once. A key with no number yet shows as the key, in grey ([grover1996]), as does a key the list doesn't hold.

Read and shown as chips too, not raw LaTeX (his answer of 2026-12-07; `src/latex/cites.ts`):

- A note: `\cite[p.~3]{key}` shows [1, p. 3], and `\cite[]{key}` [1, ], as LaTeX prints them.
- natbib's `\citep` and `\citet`, with one note or two (`\citep[see][p.~3]{a,b}`), and `\cite`, which natbib makes a `\citet` for authors and years and a `\citep` for numbers (or with a note). Each shows what natbib 8.31b prints: its options taken in natbib's own order, then the preamble's `\setcitestyle`, `\bibpunct` and `\citestyle`, then the bibliography style's own punctuation (plainnat gives [ ] and commas) unless an option or one of those came first; numbers or authors and years ("Nielsen and Chuang [2010]", "[Nielsen and Chuang, 2010, p. 3]"); one author's years run together ("[Grover, 1996, 1997]", "[Shor, 1994a,b]"); "et al." from BibTeX; `sort` and `compress` ("[2–4]"); "(author?)" where the style gives no author. `super` raises the whole chip; its notes aren't placed exactly as the PDF places them. `\citep` and `\citet` without natbib, which LaTeX can't print, show their keys in grey.
- `\nocite{key}`, which prints nothing and puts the reference in the list, is a quiet dashed tag, "listed: deutsch"; `\nocite{*}` says "lists every reference".
- natbib's other commands (v0.4 step 1): `\citealt`, `\citealp`, `\citeauthor`, `\citeyear`, `\citeyearpar`, `\citenum`, `\citefullauthor`, starred for the full author lists (`\citet*`, `\citep*`, `\citealt*`, `\citealp*`, `\citeauthor*`) and capitalised to start a sentence (`\Citet`, `\Citep`, `\Citealt`, `\Citealp`, `\Citeauthor`, "Van Dam [1998]"), each with its notes, as natbib 8.31b prints them in both modes.
- A class that loads natbib itself (v0.4 step 1): REVTeX 4.2 and 4.1, whose journal style sets the punctuation (APS: [1, 2], sorted and compressed, [3–5]; AIP and 4.1's `prb`: raised numbers; RMP and J. Rheol.: authors and years, where `\cite` is `\citep`), and elsarticle (numbers, or authors and years with `authoryear`; `\biboptions`; `nonatbib` leaves LaTeX's own `\cite`). REVTeX's other societies and `author-numerical` show as without natbib. The list's own text also reads REVTeX's and elsarticle's macros (`\Eprint`, `\href@noop`, `\enquote`, `\BibitemShut`, `\urlprefix`), and a `\natexlab` letter (1994a) shows where the PDF prints it.
- natbib's names for references (2026-12-19): `\citetalias{key}` and `\citepalias[see][p.~3]{key}` show the name `\defcitealias{key}{Paper~I}` gives, wherever that line is, or "(alias?)" where none does. They are in the cite popup's More forms. `\citetext{…}` stays a piece of LaTeX, drawn in the brackets the document's cites have.
- Still raw LaTeX: `\cite*`, `\citeyear*` and `\Citeyear`, which natbib doesn't have, `\citenum` with a note, and more than two notes. Other classes that load natbib (aastex701, achemso, acmart, jmlr) aren't read: their `\cite` shows [n].
- Not as the PDF, known: a raised cite with a note is raised whole (the PDF raises the number only); AIP's and 4.1 `prb`'s `\citet` and `\citealt` show their number on the line; and J. Rheol.'s style runs "M. A.and Chuang" together, as the PDF does. natbib's `super` option with the new commands has no fixture yet.
- Checked against pdfLaTeX on 2026-12-07: `npm run test:tex` finds every chip of the fixtures in the compiled PDF's text (natbib with authors and years, with numbers sorted and compressed, with plain, set by `\setcitestyle`, LaTeX's own `\cite` with notes and two `.bib` files, and since v0.4 step 1 natbib's other commands in both modes, REVTeX 4.2 APS, AIP, RMP and J. Rheol., REVTeX 4.1 APS and `prb`, and elsarticle with numbers and with authors and years), and every entry of the References block in the PDF's list.

**The cite chip's popup (v0.4 step 1; his picks of 2026-12-07).** A cite chip selected, by a click or the arrow keys, shows a soft blue band and a card under it (`src/view/CitePopup.tsx`; its changes to the document in `src/editor/citePopup.ts`), to change the citation's form, its notes and its references. The card stays in the editor's view: under the chip where it fits, else above it, else on the roomier side, scrolling inside; at a window's edge it moves left. Each form shows what the PDF would print, in the paper's type, with its command: with natbib, in brackets (`\citep`) and in the sentence (`\citet`), then natbib's other commands under More forms, leaving out any that would print the same as one above; without natbib, LaTeX's `\cite` alone. A natbib `\cite` counts as the form it prints as. Before and After are natbib's two notes; LaTeX's `\cite` has one, Note; `\citenum` takes none, and picking it drops them. A note shows as it prints (`p.~3` as "p. 3"), and a full stop, a space and a number typed get LaTeX's tie (`p.~5`); a note with other LaTeX in it shows as written. Each reference has a row, with Open in References, and × to take it out when there are two or more; Add a reference puts the cursor after the chip and opens the cite picker, which joins the cite; the bin takes the citation out. ↩ on the chip goes into the card, Esc back to the text; the card goes when the chip isn't selected. Round 1 showed a second look, a bar (`screens/v0.4-round-1/`); he picked the card.

Without natbib the card says author forms need it, and where the list is a `.bib` whose style has a natbib version (plain, unsrt, abbrv), it has Use natbib: it adds `\usepackage[numbers]{natbib}` to the preamble, so the numbers print as before, and changes the list's style to natbib's version (plainnat, unsrtnat, abbrvnat), in the block or in the preamble, wherever the style line is, with a notice saying both. Not offered for a written list or another style (alpha, ieeetr …), where natbib's author forms would print "(author?)".

The References block's heading follows the PDF: REVTeX's APS journals (all but RMP) print none, only a short rule across the middle (aps4-2.rtx's `\bibsection`), and the block draws that rule in its place; RMP, AIP's journals and J. Rheol. keep a heading (checked in the PDFs of the REVTeX fixtures, 2026-12-07), except AIP's in reprint, which print the list under no heading and no rule (checked 2026-12-08). The heading is set as the class sets an unnumbered section (v0.5 step 1): REVTeX's in capitals, REFERENCES (RMP's and AIP's at the left, RMP's in bold sans-serif), IEEE's centred in small capitals. The list's numbers print as the class prints them (REVTeX's `\place@bibnumber`): raised in AIP's journals (Conference Proceedings: "1."), SOR's and AAPM's, REVTeX 4.1's `prb` and with the `superbib` option; in brackets elsewhere. TeX's quotes in the list show as the PDF prints them (``…'' as “…”, `…' as ‘…’, an apostrophe as ’), and the cite picker's search finds them typed straight. A raised cite takes the space before it away, as natbib's and REVTeX's `\unskip` does, so "algorithm \cite{x}" shows algorithm¹.

**Numbers for `\ref`.** Counted as LaTeX counts them, from the blocks and the preamble (`src/latex/numbering.ts`):

- Theorem-like environments from the preamble's `\newtheorem` lines: each with its own counter, one shared (`\newtheorem{lemma}[theorem]{Lemma}`), one within a section (`[section]` gives 1.1), and no number for `\newtheorem*`. `\numberwithin{equation}{section}` (or `\counterwithin`) numbers equations within sections.
- A `\label` takes the number of the last thing numbered, and an environment is a group: once it ends, a label takes the number from before it again. So a label after an equation, a figure or a theorem gets the section's number, as pdfLaTeX's `.aux` shows. A row's `\tag{…}` is its number; `\nonumber` and `\notag` give none.
- Raw LaTeX counts its own `equation`, `multline`, `align`, `gather`, `eqnarray`, `flalign` and `alignat` rows, floats' `\caption`s and theorem-like environments; nothing in a `%` comment counts.
- Checked against pdfLaTeX's `.aux` on 2026-12-07: the fixtures (126 labels, 20 cites) and his paper (16 of 16 labels, 33 of 33 cites).

**A label renamed** (a theorem's, in its heading or Selected block; a figure's Label) is renamed in the document's refs to it in the same change, one ⌘Z, with a note saying how many: "Renamed lem:rotation to lem:turn in 2 refs" (v0.5 step 2, `src/editor/labels.ts`). The refs: the `\ref` and `\eqref` in text, captions and lists, and the `\ref`-like commands (`\pageref`, `\autoref`, `\nameref`, `\vref`, cleveref's `\cref` and `\Cref` and their lists) in raw LaTeX, equations, inline math and a theorem's note. As for a cite key, while a label is typed in a field that writes each key (Selected block's Label, a figure's Label in Page) the refs renamed so far are followed: a label passed on the way that another block has keeps that block's refs, one emptied on the way leaves its refs as they were until the next, and the note says "Renamed fig:grover back in 2 refs" when it comes back. Any other change to the document in between starts afresh. Undo and redo take a label and its refs back together and rename nothing more. A new label that another block has already is taken, as LaTeX takes it, warning that it is defined twice.

### Histogram (v0.3)

Run, on a circuit block's toolbar, runs our TypeScript simulator (`shots`, `seed`) and adds a histogram block linked to the circuit, under it (his pick of 2026-12-06, look A of `screens/v0.3-round-1/`). The counts are written into the `.tex` as text and drawn by TeX with pgfplots, and the caption starts by saying they are simulated. With the sample circuit, 1000 shots give 1000 counts of `11` (Qiskit Aer gave the same on this Mac). As the app writes it (v0.3 step 1):

```latex
% begin histogram fig:grover-2q-counts from fig:grover-2q shots=1000 seed=1
\begin{figure}[ht]
  \centering
  \begin{tikzpicture}
    \begin{axis}[ybar, symbolic x coords={00,01,10,11}, xtick=data,
        xlabel={Outcome ($q_1q_0$)}, ylabel={Counts}, ymin=0,
        width={min(\linewidth,210pt)}, height=5cm, bar width=13pt,
        axis lines*=left, ymajorgrids, grid style={black!12},
        nodes near coords, nodes near coords style={font=\footnotesize},
        enlarge x limits=0.25,
        enlarge y limits={upper, value=0.12}]
      \addplot[fill=black!25, draw=black] coordinates {(00,0) (01,0) (10,0) (11,1000)};
    \end{axis}
  \end{tikzpicture}
  \caption{Simulated measurement counts for Figure~\ref{fig:grover-2q}, 1000 shots.}
  \label{fig:grover-2q-counts}
\end{figure}
% end histogram fig:grover-2q-counts
```

Why pgfplots and not matplotlib (decided 2026-12-05):

- No Python: the counts come from the TypeScript simulator, so histograms work in v0.3 without the user's Python.
- The fonts and sizes match the paper's, because TeX draws it.
- The numbers stay readable in the `.tex`, so a reviewer or Git can see them, and they can be changed by hand.
- pgfplots 1.18.2 is in TeX Live 2026 here, and a page with this histogram compiled in 0.44 s per pass on this Mac.
- Cost: pgfplots' look is set by its options rather than matplotlib's styles, and a histogram for many qubits (dozens of outcomes) needs care with the axis labels.

The drawing is style B of round 1 (his pick of 2026-12-06): the count on each bar, a light grid, no box, plain grey bars, and outcomes in Qiskit's order, the last qubit first ($q_1q_0$, $q_2q_1q_0$), with that order written on the axis. Outcomes are kept as lists in that order, never as an object's keys (JavaScript lists `100` before `000` there).

What the file holds (built in v0.3 step 1; pictures in `screens/v0.3-step-1/`):

- The begin line: `% begin histogram <label> from <circuit's label> shots=N seed=S`, then `chances` or `exact` when the bars show chances, and `reversed` when the outcomes are written the other way round ($q_0q_1q_2$). An exact histogram has no shots or seed. The end line: `% end histogram <label>`. The marker names the histogram as a circuit's does, and follows its label the same way (step 2).
- Bars as counts (the default), chances or exact chances (his pick of 2026-12-06, the choice his own addition). Chances are each count over the shots: the coordinates stay the counts and `y filter/.expression={y/N}` divides them, so the file's numbers are still counts. Exact chances are worked out from the circuit's state, written to six decimals. Both put Probability on the axis and a number on each bar with the decimals the histogram's Settings ask for: 1 to 4, 2 by default (his pick of 2026-12-06). The setting is pgfplots' own `precision=` on the bars, so a number changed there by hand is read as the setting.
- Every outcome has a bar, a count of 0 included (his pick of 2026-12-06).
- The outcomes are the classical bits some measurement writes, the highest first. Each is named on the axis by the qubit measured into it ($q_1$, $q_{10}$), or by its own name when measurements of different qubits write it (`c_0`, `\mathrm{meas}_1`).
- The caption it starts with: "Simulated measurement counts for Figure~\ref{fig:grover-2q}, 1000 shots."; "Simulated measurement probabilities for Figure~\ref{…}, from 1000 shots."; "Exact measurement probabilities for Figure~\ref{…}." A circuit with no label leaves out "for Figure …". Shots from 10,000 have their digits grouped (100,000 shots), as the axis groups them; 1000 stays as it is.
- Its size follows the number of bits measured, m (checked with every size compiled, in one column and in a two-column page's column):

| m | Bars | Size | On the bars and axis |
| --- | --- | --- | --- |
| 1 to 3 | 2 to 8 | 210 pt wide, or the line's width when it is less; 5 cm high; bars 13 pt | the count on each bar; at 8 bars it turns upright with 3 or 4 decimals, or with counts from 2000 shots |
| 4 | 16 | the axis the line's width less 6em (room for the numbers at its left); 4 cm high; bars 9 pt | outcomes and counts turned upright, counts in `\scriptsize` |
| 5 | 32 | as for 16; bars 5 pt | outcomes and counts upright, counts in `\tiny` |
| 6 | 64 | as for 16; bars 3 pt | no counts, every fourth outcome named |

- At every size the axis ends three quarters of a bar's space from the first and last bar (`enlarge x limits`, a share of the axis: pgfplots takes no length there when outcomes are names, and left to itself it put the last of 4 bars on the axis's end). From a count of 10,000 the axis gives whole numbers (`scaled y ticks=false`), not "·10^4". Bar widths are in points, as pgfplots reads a bare number as an outcome's name here.
- Whether the numbers on the bars turn upright is decided from the settings (bars, decimals, shots), never from the counts, so a count changed by hand doesn't turn them. Flat, 8 bars with 3 decimals and 16 bars with 2 ran together in a two-column page's column.
- In a two-column page's column, up to 16 bars fit; 32 and 64 run together, so Run ticks Full width (`figure*`) by itself for those in a two-column document (his pick of 2026-12-06; built in step 2).
- A histogram shows up to 6 measured bits, 64 bars (his pick of 2026-12-06, with step 1's pictures). A circuit that measures more is refused: "The circuit measures 7 bits, so it has 128 outcomes; a histogram shows up to 6 bits (64 bars)."

The simulator (`src/sim/`, built in v0.3 step 1):

- A state vector of up to 24 qubits (his pick of 2026-12-06), every gate of `qelib1.inc` with Qiskit's matrices, the file's own gates run by their bodies (as Qiskit runs QSound's `mcx`), `reset`, measurements mid-circuit and a bit written twice. Angles take numbers, `pi`, `+ - * / ^`, brackets and `sin cos tan exp ln sqrt`, as OpenQASM 2 does.
- Exact chances: the run splits at each measurement or reset that something later depends on, and measurements at the end are read from the final state.
- Shots are drawn from the exact chances with a seeded generator (sfc32, seeded through splitmix32). The same seed gives the same counts in the app and in the tests on any machine, but not Qiskit Aer's counts for that seed; they are not made to match (his pick of 2026-12-06). Shots: 1 to 1,000,000. Seed: 0 to 4294967295.
- Refused, with the reason in place of a histogram: a circuit with no measurement ("The circuit has no measurement, so there is nothing to count. Add one first.", his pick of 2026-12-06); more than 24 qubits; one that would need more than 2^24 amplitudes at once (24 qubits with a measurement in the middle); a gate definition that can't run.
- Checked on 2026-12-06 against Qiskit 2.2.1 and Qiskit Aer 0.17.2 (`scripts/sim/make_reference.py` writes `tests/fixtures/sim/reference.json`): 56 states (each gate of `qelib1.inc`, angle forms, defined gates) the same to 1e-12 up to a global phase; 16 runs' exact chances the same to 1e-12; our counts for every run within what chance allows of the exact chances (a chi-squared test that fails by chance 1 time in 1000), and Aer's for all but one. Aer's counts for the run with a reset in the middle sit 3.9 standard deviations off the exact chances at its seeds 1, 7, 8 and 9 (81.56% against 81.08%), and fit with 1,000,000 shots or no seed, so the test allows more for that one.
- Time in WebKit on this Mac (10 layers of gates, 1000 shots, `scripts/sim-speed.ts`): 20 qubits 0.28 s, 22 qubits 1.15 s, 24 qubits 7.1 s. It runs off the page's thread in step 2, so typing doesn't wait.

Reading back (built in v0.3 step 1): the app reads the begin line, the outcomes and their names from the axis, the values, the caption, label and placement, writes the histogram again, and compares it with the file's, leaving out spaces and line breaks. Any other difference (a height changed, an outcome taken out) means it was edited by hand, and the block offers the same choice as a circuit. A begin line with a word the app doesn't know, coordinates it can't read, a count that isn't a whole number (in counts or chances), or more than 6 bits make it raw LaTeX. So does the form this spec showed before v0.3 (no qubits named on the axis). From step 2, a histogram the app can read opens as a histogram block; one edited by hand opens as raw LaTeX marked "Histogram, edited by hand", with Keep my LaTeX and Rewrite from the counts.

The block (built in v0.3 step 2; pictures in `screens/v0.3-step-2/`):

- Run is on a selected circuit's toolbar in Page and in the Selected block pane in Three panes. It runs the circuit with 1000 shots and seed 1 and puts the histogram right under the circuit, labelled `<circuit's label>-counts` (`fig:histogram-1` when the circuit has no label), with the caption above, and leaves the cursor at the caption's end. pgfplots and its `compat` line go into the preamble when they are missing, with a notice. If the circuit changes while the run is going, it runs again on the circuit as it is now (up to 5 times).
- Run on a circuit that already has a histogram runs that one again, with its own shots and seed; it never makes a second (his pick of 2026-12-06). If that histogram was edited by hand, Run makes nothing and says "Figure n, this circuit's histogram, was changed by hand. Pick Keep my LaTeX or Rewrite from the counts on it first."
- Refused, with a notice and no histogram: a circuit with no measurement, more than 6 measured bits, more than 24 qubits.
- The block shows the picture drawn by TeX (compiled on its own, as a circuit's is), then "Figure n:" and the caption, typed in place. Selected in Page it has a toolbar: Run again, Copy as pgfplots, Save as .tex figure, Settings. Settings: Label and Placement; Shots and Seed (not for exact chances); Bars show (Counts, Chances (count over shots), Exact chances) and Outcomes written; Decimals on the bars (not for counts); Full width in a two-column document, or when it is ticked; and Counts of, when its circuit isn't in the document.
- Shots and Seed take effect on Return or on leaving the box, since each new value is a run. Going to exact chances or back runs again; counts and chances share one run. Counts of runs it on the circuit picked.
- The caption follows a change of shots or bars only while it is still the one the app gave it; a caption typed by hand stays as typed.
- Its marker follows its label while they are the same, as a circuit's does. A circuit's new label goes with its histogram (`from` on the begin line) and with `\ref` in the histogram's caption, as with every ref to it ("A label renamed", under Citations).
- In Three panes the Selected block pane has Run again, Copy as pgfplots and Save as .tex figure; the out-of-date note; Counts of, Shots and Seed; the counts as a table with each one's share; Caption; Label and Placement; Bars show and Outcomes written; Decimals; Full width; and the LaTeX it writes.
- Out of date (his pick of 2026-12-06): when the file opens and whenever its circuit changes, the app runs the histogram again with its own shots and seed (or works out its exact chances), off the typing thread, and compares. Nothing new is written in the file. When they differ, the picture fades and a note above it says why, with Run again:
  - "Figure n changed after this run, so these counts are out of date." (its circuit changed after the histogram matched it); for exact chances, "Figure n changed after these chances were worked out, so they are out of date."
  - "These counts aren't what Figure n gives with N shots and seed S." (on opening, or counts changed by hand); for exact chances, "These chances aren't what Figure n gives."
  - "This histogram was run from a circuit marked X, which isn't in the document. Pick its circuit under Counts of."
  - "Figure n can't be run now." and the reason (its circuit lost its measurement, say).
  - A circuit with no caption has no number, so these say "its circuit" in its place (v0.3 step 3).
- The circuit editor's Outcomes column (look B, his pick): "Outcomes of Figure n", the exact chance of each outcome as a bar and a percent, worked out off the typing thread as gates change (the last bars stay until the next are ready); then Shots and Seed (its histogram's, or 1000 and 1), used by its button, "Run into Figure n" or "Run into a histogram". A circuit with no measurement shows "Add a measurement (M) to see the outcomes." and the button is greyed (his pick of 2026-12-06). Below 1100 points wide, the selected gate and the outcomes share one column with two tabs, Gate and Outcomes, and selecting a gate shows Gate (his pick of 2026-12-06).
- ⌘Z takes a run's histogram away.
- The simulator runs in one Web Worker (`src/sim/worker.ts`), jobs in the order asked. The last 200 results are kept, so the same circuit with the same settings never runs twice. If the worker can't start, runs go on in the page and the console says so.

### Bloch sphere (v0.3)

Needs Python with Qiskit: the user's own (decision of 2026-12-05; Qiskit only, his pick of 2026-12-06), or since v0.5 step 5 QuTeX's own, downloaded when asked ("QuTeX's own Python" below). Built in v0.3 step 4. The state comes from one of two places, picked by two tabs on the block's State panel (his pick, look A of `screens/v0.3-round-1/`):

- **Type a state**: a single-qubit state typed as a ket, such as `(|0> + e^(i pi/4)|1>)/sqrt(2)`, read when Return is pressed or the box is left, and shown as math while it is typed; or one of six common states, |0⟩ |1⟩ |+⟩ |−⟩ |+i⟩ |−i⟩, as buttons. A state the app can't read says why under the box and changes nothing.
- **From a circuit**: a circuit of the document, one of its qubits, and a gate, picked with a slider or the gates' chips (up to 60); the sphere shows that qubit's reduced state after that gate, worked out by QuTeX's own simulator, measurements left out. A qubit entangled with others has its vector inside the sphere (at the centre when fully entangled), and the panel says so.

Under either, the panel gives θ, φ and the Bloch vector, and says which Qiskit and which Python draw it. The block's Settings panel has Label, Placement, the width (45% of the line width for a new sphere) and the file. In Three panes, the Selected block pane has the same fields, the caption and the LaTeX the block writes.

The file keeps the state in marker comments around a plain figure:

```latex
% begin bloch fig:bloch vector=0.707107,0.707107,0
% state (|0> + e^(i pi/4)|1>)/sqrt(2)
\begin{figure}[ht]
  \centering
  \includegraphics[width=0.45\linewidth]{figures/bloch.pdf}
  \caption{The state $(\ket{0} + e^{i\pi/4}\ket{1})/\sqrt{2}$, on the equator.}
  \label{fig:bloch}
\end{figure}
% end bloch fig:bloch
```

A sphere taken from a circuit has `from <circuit's label> qubit=<n> after=<gates>` before `vector=` and no `% state` line. The vector is written to six places. The marker follows the label while they are the same; a circuit's new label carries over to the spheres taken from it.

**Drawing it.** The app runs Qiskit's `plot_bloch_vector` (`src-tauri/python/bloch.py`) and saves `figures/bloch.pdf` beside the document (`bloch-2.pdf` and so on when taken); the label is `fig:bloch`, `fig:bloch-2`, the same way. The labels are drawn at font size 20 (Qiskit's `plot_bloch_vector` leaves them at matplotlib's 10, about 4.5 pt in the paper), and none may be cut off (his pick). Checked on 2026-12-06 with Qiskit 2.2.1: matplotlib's tight crop measures 3D text before placing it, so it cuts the top of $|0\rangle$ at 24 and above. So the sphere is drawn smaller inside the figure (axes at 0.12 to 0.88 of the figure), the figure is drawn once as a picture, and the PDF is saved cropped to where that picture has ink, with 4 pt to spare (no `pdfcrop`, so no Ghostscript is needed). At 0.45 of the line width the labels are then about the size of 11 pt text. The PDF's Subject holds the vector (`QuTeX Bloch vector 0.707107 0.707107 0`) and the PDF has no date, so the same vector makes the same bytes. The arrow keeps Qiskit's own colour (pink), not the block's magenta: the picture is Qiskit's, unchanged (his pick of 2026-12-07).

A sphere is drawn when its PDF isn't there, when the PDF's vector isn't the marker's, or when its state changes; drawings of the same file wait their turn. A PDF without QuTeX's Subject (made elsewhere) is shown as it is and not drawn over. A PDF taken away is drawn again when the window comes back to the front. Once a sphere is drawn, the document compiles again at once, as the PDF TeX made may have lacked it. A new sphere in the sample asks to save it first, as an image does.

**A circuit that changed.** A sphere taken from a circuit whose qubit now gives another vector fades and says "Figure 2 changed after this sphere was drawn, so it no longer shows q1 after gate 3", with Draw again; it isn't drawn again by itself (his pick of 2026-12-06). When the qubit or gate isn't in the circuit any more, the note says why; when the circuit is gone, it says so and to pick another under State.

**Finding Python.** Settings' Python pane chooses, as the TeX pane does (his pick of 2026-12-09): Automatic (the default: the user's own Python with Qiskit when QuTeX finds or was given one, else QuTeX's own), Your Python (only the user's own) or QuTeX's own Python (only that one). The user's own is the Python picked in Settings, if there is one; else the first of these with Qiskit and matplotlib: the environments of Anaconda, Miniconda, Miniforge, Mambaforge and micromamba in the home folder and in `/opt`, `/opt/homebrew` and `/usr/local`, then their base Pythons, pyenv's versions, `~/.venv`, `~/venv` and `~/.virtualenvs`, Homebrew's and python.org's `python3`. Those whose packages are on disk are tried first; each is run once to check (60 seconds at most, as for drawing and Qiskit code). The search is made once a session; with none found and none picked, it is made again when the window comes back to the front. Settings' Python pane has "Python, for Bloch spheres and Qiskit code", three choices: Automatic, which says which Python it uses; Your Python, which says which Qiskit and Python and whether QuTeX found it or it was picked there, with Choose Python… (the Open dialog), and Look again, or Use the one QuTeX finds once one is picked; and QuTeX's own Python, with its versions and sizes and Download now, Stop, Remove or Download again. A choice clicked shows at once, and every window uses it from then on. Choose Python… while the choice is QuTeX's own Python moves it to Your Python, as the pick is meant to be used. A pick that isn't a Python with Qiskit isn't kept, and a notice says why in plain words, naming the file, in Settings as in a document's window ("Couldn’t use ~/miniforge3/bin/python3: it has no qiskit package", "… it didn't run as Python does, so it may not be one"; the file named since v0.5 step 1).

**Without Python.** The block still goes in, its state in the file. In the sphere's place: "Bloch spheres are drawn by Python, with Qiskit.", then, unless Settings says Your Python, QuTeX's own offered first: "QuTeX found no Python with Qiskit on this Mac. It can download its own: Python with Qiskit and matplotlib, about 82 MB, once." (with QuTeX's own picked in Settings: "Settings uses QuTeX’s own Python, which isn’t downloaded yet: …"), with Download Python, then Choose Python… and How to install Qiskit (Qiskit's install guide in the browser), and that the sphere is drawn once Python is there. With Your Python chosen, or a picked Python that can't be used, the box is as before v0.5: what QuTeX looked for (or why the pick can't be used), Choose Python… and How to install Qiskit. The State panel's last line says the same in a few words. Until its PDF is there, LaTeX's own error ("File `figures/bloch.pdf' not found") shows on the block like any other; it goes when the sphere is drawn, which on opening a document is about a second (his pick of 2026-12-07).

**QuTeX's own Python** (v0.5 step 5; his picks of 2026-12-09, measured in `docs/research-python.md`). Python 3.14 from python-build-standalone (Astral's relocatable CPython) with Qiskit, Qiskit Aer, matplotlib and what they need: 20 files, 82 MB, listed with their addresses, sizes and SHA-256 in `src-tauri/python/own.json` (written by `scripts/own-python.ts`). Nothing ships inside the app and nothing is downloaded until asked: Download Python in a sphere's place, in the Qiskit card or on the note for pasted Qiskit code, or Download now in Settings. The Python comes from python-build-standalone's GitHub releases and the packages from PyPI, four files at a time, through macOS's own curl; a file whose size or SHA-256 isn't the listed one stops the download. It is unpacked with tar and unzip into `python/` in the app's data folder (`~/Library/Application Support/io.github.rryann0.qutex/`), trimmed (Tk, IDLE, pip and every package's `tests` folder go), then set up once: Qiskit Aer is loaded and a sphere drawn, so matplotlib lists the Mac's fonts and Python compiles what it runs now rather than at the first sphere. That run takes 16 to 18 seconds here; the interface says about 15 seconds. It then takes 233 MB. Each sphere after takes about half a second, Qiskit code about 0.2 s. QuTeX's own Python runs with matplotlib's settings in its own folder and reads nothing of the user's Python setup (`PYTHONNOUSERSITE`; `PYTHONPATH` and `PYTHONHOME` unset). It needs an Apple chip and macOS 14 or later (numpy's and scipy's wheels), and says so when the Mac is older.

While it comes, every sphere's place, its State panel, the Qiskit card and Settings say "Downloading QuTeX’s own Python: 35 of 82 MB." with a bar and Stop, then "Setting up QuTeX’s own Python, once: about 15 seconds."; from the paste note, a note says the same, then "QuTeX’s own Python is ready. Paste the Qiskit code again to run it." Every window hears the progress, and every sphere waiting is drawn once it is ready. Stop keeps nothing of it. A download that fails (no internet, a stalled or refused file, a full disk) keeps nothing either and says why, with Download again. Remove in Settings takes the folder away; spheres already drawn stay, as their PDFs are in the document's folder. What a download cut short by quitting left is taken away at the next start.

**Its update** (his answer of 2026-12-10: "it should auto-update"). `qutex-own.json` also keeps which list it was made from (the SHA-256 of the listed files' SHA-256s; one made before this counts by its Python and Qiskit versions). When QuTeX starts and the list it has isn't that one, as after a QuTeX with newer versions is installed, it fetches the whole list again without asking, as for Download Python. Until the new one is unpacked, the one downloaded before is used; it is moved aside (`python.old/`) only for the new one's setup, 16 to 18 seconds, as matplotlib's font list holds the paths of its files, and is put back if the setup fails or QuTeX quits during it. Settings says "Updating: 35 of 82 MB. Until it’s set up, the one downloaded before is used." with Stop; a sphere waiting for Python in the setup says "Setting up the update to QuTeX’s own Python: about 15 seconds." Stopped, the update waits for the next start ("An update came with this version of QuTeX: it downloads at QuTeX’s next start."); failed, Settings says why and that QuTeX tries again at its next start. Either way the one before stays in use, and Update now, beside Remove, fetches it at once. Nothing else is asked or shown.

### Theorem (v0.5)

`env` (the environment: any one a `\newtheorem` line in the preamble makes, amsthm's `proof`, or IEEEtran's `IEEEproof`), an optional `note` (what goes in the brackets, kept as LaTeX), an optional `label`, and `blocks`: the paragraphs, equations, lists and raw LaTeX blocks inside it, each keeping its own source, so a change to one leaves the others' bytes as they were.

```latex
\begin{theorem}[Grover]\label{thm:grover}
After about $\frac{\pi}{4}\sqrt{N}$ iterations the marked item is measured with probability close to $1$.
\end{theorem}
```

Read back: the note when it is on the `\begin` line, and a `\label` straight after it (on that line or the next) as the block's label. Kinds made by thmtools' `\declaretheorem` and keytheorems' `\newkeytheorem` are read from the preamble with their title, counter and style; their options in the brackets (`[name=Grover, label=thm:grover]`, keytheorems' `note=`) are read as the note and the label, and a note typed in the heading changes only its own option (2026-12-19). The common names (`theorem`, `thm`, `lemma`, `definition` and the like) are read without a `\newtheorem` line too, as a `.sty` file or thmtools' `\declaretheorem` may make them; their name and look are then the usual ones. What inside one isn't a paragraph, equation or list stays as raw LaTeX blocks inside it; a note that doesn't close, or holds a blank line or `%`, keeps the whole environment raw.

Drawn as the PDF prints it (checked against pdfLaTeX on 2026-12-09), its heading run in before the first line:

- amsthm (loaded, or by thmtools or an AMS class): "**Theorem 1.1** (Grover)**.**", the body in italics for the plain style; definition style upright; remark style "*Remark* 1." with the body upright. A proof is "*Proof.*" and ends with □ at the right of its last line; its own title (`\begin{proof}[Proof of Lemma~\ref{x}]`) replaces "Proof", a `\ref` or `\cite` in it drawn as the PDF prints it.
- Plain LaTeX (no amsthm; REVTeX without amsthm too): "**Theorem 1 (Grover)**", all bold, no full stop, every body in italics.
- IEEEtran without amsthm: "*Theorem 1 (Grover):*" in italics, indented, the body upright; IEEEproof is "*Proof:*", indented further, and ends with ■.

A theorem is text under a heading, so it stays ink: no kind colour, as the abstract has none; the equations and lists in it keep theirs.

Numbered as LaTeX numbers it, from its `\newtheorem` line: its own counter, one it shares (`[theorem]`), or one within a section (`[section]`); a `\newtheorem*` kind and a proof have no number. A `\ref` to its label shows the same number. The outline lists each kind but proofs, "Lemma 2.1 (note)", under its section, with the numbered equations inside it.

Put in from the `/` menu (Theorem, Lemma, Proposition, Corollary, Definition, Example, Remark, Proof), the Text style menu and the insert list in Three panes (Theorem, Proof). The kinds offered are the seven used in 50 recent quant-ph sources from arXiv (fetched 2026-12-09, `scripts/arxiv/`; all seven his pick of 2026-12-09): Theorem in 16 papers, Lemma 14, Corollary 11, Definition 10, Proposition 10, Example 2, Remark 2. The file's own other kinds follow, then Proof; a file whose own name for a kind differs (`thm`) gets its own name. A kind the file doesn't define gets its `\newtheorem` line after the file's last `\newtheorem` or `\theoremstyle` line (else after the last `\usepackage`), sharing the counter the file's own lines share most, else with its own counter, as plain `\newtheorem` does. Under amsthm, Definition and Example go in definition style and Remark in remark style, as the papers that set a style for them do, with the `\theoremstyle` line each needs; plain LaTeX has one style, so no line. `\usepackage{amsthm}` is added for a proof in a file without it (IEEEtran's IEEEproof needs nothing, and a file's own `\newenvironment{proof}` is left alone) and for the first kind in a file that has none, so it prints as most papers print theorems. A notice says what was added.

↩ on an empty last line leaves the theorem, as on an empty list item (his word, 2026-12-09): the line goes after it, or the cursor onto the empty line already there; on a theorem's only line, the line stays (a theorem holds a line at least) and the cursor goes below. ↩ elsewhere in it makes a new line in it.

Changed in place, with the cursor in it (round 1's look B, his pick of 2026-12-09; the other look, a toolbar as figures have, is gone): the heading's name is a menu of the kinds, the note is typed in its brackets and the label after the heading, where `\label` sits in the source, each in the heading's own type and punctuation (IEEE's italics and colon, plain LaTeX's bold). A note or label is written when ↩ or a click leaves its field; Esc puts the old one back. One that can't be written (a note with a ] outside braces or an unclosed brace, a label with a space or `{ } \ %`) stays in its field, edged in red with the reason as its tooltip, until it is fixed or Esc drops it, as Selected block's fields keep it with the reason under them. A heading too long for its line breaks only between its parts: the kind's menu stays with its number, the note's field with its brackets and what follows them. The kinds are also in the title bar's Text style menu, under "Theorem": picked in a paragraph, it becomes that kind (on an empty line, an empty one); in a theorem, the kind changes, and Paragraph takes the theorem apart, its blocks kept. Three panes' Selected block has the same Kind, Note and Label, and the LaTeX it writes.

Not as the PDF, known: `\qedhere` (3 of the 50 papers) puts the box on an equation's line in the PDF; the editor keeps the box at the end. A theorem's first line re-wraps when its fields show; where they don't fit on one line (a window 735 wide, Three panes), the heading takes two lines and the text starts under it. A heading that wraps (a long note) is drawn as whole lines with the text after it, where LaTeX would go on beside the heading's last line.

### Table (v0.5)

A `table` or `table*` holding one `tabular` (or `tabular*`, or `tabularx`), edited as a grid: `columns` (l, c, r, or a paragraph `p{width}`, `m{width}`, `b{width}` or X), `seps` (what sits between them: `|`, `||`, `@{…}`), `rows` of cells, each over one column and row or more, `rules` (the rules above each row and under the last), the caption and label, the placement, and `frame`, what sits around the tabular in the file's order. Built in v0.5 step 4. As the app writes one:

```latex
\begin{table}[ht]
  \centering
  \caption{Gates and the qubits they act on.}
  \label{tab:gates}
  \begin{tabular}{lcc}
    \toprule
    Gate & Qubits & Depth \\
    \midrule
    $H$  & 1      & 1     \\
    CNOT & 2      & 1     \\
    \bottomrule
  \end{tabular}
\end{table}
```

**What is read as a table.** Any table of this shape, with no marker lines, so the tables in papers written elsewhere become table blocks: an optional `\centering`, the caption and label above or below the tabular (a label inside the caption's text too, as papers put it), a size (`\small`) and the spacing lines papers set (`\setlength{\tabcolsep}{4pt}`, `\renewcommand{\arraystretch}{1.2}`), kept as read and in their order, and REVTeX's `ruledtabular` around the tabular. Columns l, c, r and `p{…}`, with `|` and `@{…}` between them (`*{3}{c}` spelled out), and since 2026-12-19 `m{…}`, `b{…}`, tabularx's X, and array's `>{\raggedright\arraybackslash}` before a column. Rules: `\hline`, `\cline`, and booktabs' `\toprule`, `\midrule`, `\bottomrule`, `\cmidrule` and `\addlinespace`; a row's `\\[4pt]` is kept. A cell holding what a paragraph's inline markup covers (text, bold, italics, inline math, `\ref`, `\cite`) is edited as text; one holding more (`\texttt`, `\,`, siunitx's `\SI`) keeps its LaTeX, written as typed ("A cell kept as LaTeX" below).

Since 2026-12-20 (the step after the speed step, his "typing speed + raw tables, then release") also what papers put around the tabular, kept as written and not shown on the page:

- A `center` around the whole table, and space after `\end{table}` on its line (`\vspace*{-2mm}`, `\smallskip`, `\\`).
- `\fontsize{8}{10}\selectfont` and a group's braces around it, `\arrayrulecolor{…}`, and a `\newcommand` the table defines for its cells (cells that use it keep their LaTeX).
- A size or spacing line inside a box that scales the tabular. Written fresh, it stands before the box, which sets the same.
- A row ended by `\\*`, read as `\\` (the star only keeps a page break out, and a tabular has none).
- A line end with no `%` inside a box, beside the tabular: TeX prints it as a space, which the box scales with the table. It is kept, so the table prints at the same size when written fresh (before, the writer hid it with `%`).

Since 2026-12-19 (his "yes you can implement those features") also:

- **Merged cells**: `\multicolumn` with its own alignment and bars, `\multirow` with its width, position and shift. A `\multirow` whose cells under it aren't empty stays LaTeX in its cell.
- **Comments**, on lines of their own or at the end of one, inside the tabular and around it. They are kept where they are and not shown on the page.
- **A width of its own**: `tabular*`, `tabularx`, and a box that scales the table (`\resizebox`, `\scalebox`, `\adjustbox` and its environment).
- **Rows in another file**: `\input{tables/gates}` in the place of the tabular, when that file holds the tabular and nothing more than comments. The rows are edited in the document, and a change to them is saved to that file alone. The block's toolbar and Selected block say which file it is. Copied and pasted, or duplicated, the table takes its rows with it into the document.

Since 2026-12-21 (his "for 1-6, build all of them. my goal is to have the least raw latex as i can") also:

- **A note under the tabular**: a line of text after it, on a line of its own (after a blank line, `\par`, or a box as wide as the line), with what papers put before it (`\par`, `\smallskip`, `\footnotesize`, `\raggedright`). It is edited as text under the grid, drawn small as printed. Settings has Note: None or Under it. A note after a caption that is under the tabular stays raw, as it would print under the caption.
- **Two tabulars or more** in one table, one under another on lines of their own: one table block with a grid for each. The toolbar, Settings and Selected block act on the grid the cursor is in; Tab and ↩ go on from one grid's last cell to the next grid. Tabulars side by side stay raw, as do two whose rows come from files.
- **Tables inside a list's item or a theorem**, as table blocks there, with their own toolbar in Page, their settings in Selected block, their row in the Outline and their name in the title bar's block menu, as a table at the top level has.
- **A picture in a `table` float** (`\includegraphics` in place of the tabular): an image block numbered and named as a table ("Table 8" in the block, the Outline and Selected block), written back as a `table`.
- **A column type the preamble makes** with `\newcolumntype{C}{…}` (no arguments, one column): drawn as the column it stands for and written back as its letter.
- **A label with braces** (`tab_{BH}_qcm`, one level of them).
- **A box the paper defines** around the tabular (`\fitwidth{…}`), kept and drawn at the table's own width.
- **Spaces at a caption's or heading's ends**, kept when written fresh: with hyperref a caption that opens with a line end prints a second space after "Table 1:", and a space at a centred caption's end moves it by half a space. A label inside a heading's title stays there, with a space after it if it had one.
- **A `~` at a cell's end** is taken away when read: TeX takes away a cell's last space, so it printed nothing.
- **`\arrayrulecolor`** draws the rules in its colour on the page.
- **A stray mark after the caption** (`\caption{…}.`, one run of `.,;:` before the tabular), kept as written and not shown. Written fresh, it stands on a line of its own, which prints the same: TeX is between paragraphs there.

A caption moved Above or Below takes its label with it, past the lines that stay between them (a size, a stray mark).

Anything else keeps the whole table raw LaTeX: text beside the tabular on the same line, a note under a caption that is below the tabular, tabulars side by side, a command that isn't in the lists above. So writing a table fresh never changes what the PDF shows. A table read but not edited is written back byte for byte; an edited one is written fresh, its cells padded so a column's `&`s line up (unless a cell is over 40 characters).

In 50 recent quant-ph sources from arXiv (`scripts/arxiv/`, fetched 2026-12-09), opened as the app opens them, with their files in place, 93 of 123 tables show as table blocks (2026-12-19; 38 before merged cells, comments, widths and files were read). 23 of them have merged cells and 13 their rows in another file. Of their 3,726 cells 305 are kept as LaTeX, and 269 of those are drawn as printed. Counted again on 2026-12-20 over each paper's main file and the files it brings in (`scripts/arxiv/`, a scratch count): 114 tables, 7 of them commented out; 97 show as table blocks, 83 before that day's step. The 10 left that aren't commented out: a note under the tabular (3, one paper), a table in a list's item (2), and one each of two tabulars, a picture in a table, a column type the paper defines, a label with braces, and a box the paper defines around an `\input`. On 2026-12-21, after the list above: 106 show as table blocks and the picture as an image block; the other 7 are commented out.

**Drawn as the PDF prints it** (checked against pdfLaTeX on 2026-12-09): the columns aligned as their letters say, `p{…}` columns wrapping at their width, a merged cell over its columns and rows, `|` and `||` as bars, a `tabular*` or `tabularx` as wide as it says, a table in a box with its type made smaller or larger as the box makes it, the rules as lines (booktabs' top and bottom heavier than its mid rule, a `\cmidrule` under its columns only, `\addlinespace` as space), the size line, `\tabcolsep` and `\arraystretch` applied, math in cells set as math, rules in the colour `\arrayrulecolor` sets, a note under the grid at its size, two grids one under another. The caption by class: "Table 1:" in article; "TABLE I." in REVTeX, its contents a size smaller and `ruledtabular` as double rules at the top and foot, as wide as the column; "TABLE I" on its own line over a caption in small capitals in IEEEtran, its contents in `\footnotesize`. A table keeps no kind colour, as text has none.

**Numbers.** As figures: a table with a caption is numbered, one with none is not, and its block shows "Type a caption" in the caption's place. A `\ref` to its label shows the same number. The Outline lists "Table 1" or "Table, no caption" under its section, and a click there selects the table.

**Putting one in.** The toolbar's Table button (after Figure), Table in Three panes' insert list, and "/table" (also found by "tabular" and "grid"). A new table goes after the cursor's block, or in place of an empty line: three columns, left aligned, a header row over two empty rows, booktabs' rules, the caption above (as tables have it), `[ht]`, no label until one is typed, the cursor in the first cell. `\usepackage{booktabs}` is added to the preamble when a table uses its rules, with a notice.

**Keys in a cell.** → at a cell's end and ← at its start go to the next or last cell. Tab goes to the next cell, and from the last cell makes a new row under it (a table in one of the Lines menu's styles keeps it, so booktabs' bottom rule stays at the foot); Shift-Tab goes back. ↩ goes to the cell below, and from the last row to a line after the table (the empty line already there, else a new one). In a caption above the table ↩ goes to the first cell; below it, to the line after. With two grids, Tab from a grid's last cell and ↩ from its last row go to the next grid's first cell; ↩ in a note goes to the line after the table. Esc selects the whole table, ↩ on a selected table puts the cursor in its first cell, and Backspace or Delete takes it out. A drag across cells selects them, shaded, and so does ⇧ with an arrow key from a cell's edge, cell by cell; Tab then goes to Merge cells.

**A cell kept as LaTeX** is drawn as the PDF prints it, and shows its LaTeX, in the raw LaTeX block's type and colour, while the cursor is in it, to be edited there (his ask, 2026-12-09); a click anywhere in it puts the cursor at its end, Tab, ↩ or an arrow key puts the cursor in it, and it is drawn again once the cursor leaves. Under the pointer a drawn cell is tinted faintly, its tooltip "LaTeX, drawn as printed. Click to edit it." What is drawn: text with its accents (`Pad\'{e}`), quotes, dashes and named letters (`\AA`, `\textmu`); `\textbf`, `\emph`, `\texttt`, `\textsc` and their kin, the declarations (`{\bfseries …}`) and sizes (`\small`); `\,`, `\quad`, `\hspace`, struts and `\rule`, `\phantom`, `\llap` and `\rlap`; lines stacked by a one-column `tabular`, `\shortstack` or `\makecell`, and `\newline`; a `minipage` as wide as its cell, which Pandoc writes round its headers; `\textcolor` by name; siunitx's `\num`, `\si`, `\SI`, `\qty`, `\unit`, `\SIrange`, `\numrange` and `\ang`, as siunitx prints them by default (digits in threes from five, `1.2+-0.3` as 1.2(3), a thin space before a unit but none before a degree; checked against pdfLaTeX), with the paper's own units from `\DeclareSIUnit`; the file's own `\newcommand`, `\def` and `\DeclareMathOperator` macros, with their arguments; math by KaTeX; `\ref` and `\cite` as their numbers. Anything else (a package's command the app doesn't know, math KaTeX can't draw) keeps the cell showing its LaTeX.

**Changed with the cursor in it**, from the block's toolbar, as a figure has one (round 1's look A, his pick of 2026-12-09; look B, bars on the grid's edges, is gone): Row ▾, Column ▾, Merge cells (an icon), the alignment as three icons, Lines ▾ and Settings. Where it doesn't fit on one line (it needs about 580 points, so in Page below about 1030 wide) it takes two, breaking after the alignment. Rows and columns: Insert row above or below, Delete row 2 (not the last one left), Insert column left or right, Delete column B (columns are named by letter); a new column takes its neighbour's alignment (left beside a `p{…}` column). The cursor's column aligned Left, Center or Right; a merged cell with its own alignment is aligned by itself, and a paragraph column stays a paragraph of its width, its lines set that way. Merge cells: select two cells or more, and the button makes them one, centred over its columns, with what they held one after the other (a selection that cuts through a merged cell takes in all of it); in a merged cell the button is Split cell, which gives its cells back, the text in the first. A row or column put in through a merged cell makes it longer, one taken out makes it shorter. `\usepackage{multirow}` is added when a cell goes over rows. Lines: Booktabs (`\toprule`, `\midrule` under the header, `\bottomrule`), Lines (`\hline` at the top, under the header and at the foot), Grid (`\hline` under every row and `|` between every column) or No lines, none of them through a merged cell; a table whose rules are its own says "Lines: own" and ticks none until one is picked, which replaces them all. Settings: Label and Placement as a figure has them, Full width (`table*`) in a two-column document, the caption Above or Below the table, its label going with it, Note (None or Under it), and Width: Its cells, Spread (a `tabular*` as wide as the column, the room shared between the columns) or Scaled (a `\resizebox` as wide as the column); none is ticked for a width the file sets some other way. A renamed label is renamed in every `\ref` to it, as for other blocks.

Three panes' Selected block has "Table n", the cursor's row and column, Row ▾, Column ▾, Merge or Split, the alignment, Lines ▾, the settings and the LaTeX it writes.

The title bar's toolbar makes room for the Table button: its buttons are 23 px wide when it shows icons only (were 26), and the second row's buttons show icons only below about 790 wide (before, they kept their words down to 720, the window's narrowest). At 1470 the sample keeps its one row, with 10 px to spare as before. For the Footnote button (step 7) the toolbar's parts sit 4 px apart then (were 6), and the second row's buttons sit closer from about 915 wide down (were from 836); its words still show down to about 790.

## Files a document brings in

Built in v0.5 step 7, round 2 (his "do #4 as well"). A paper split over files, its main file full of `\input{sections/intro}` lines, opens as one document: each file's blocks stand where its `\input` line is, files in files too. Sections, equations, figures, theorems and citations are numbered across all of them, and the outline and the references menu list the whole. Files loaded in the preamble, and the paper's own `.sty` files beside it, are read for the commands, theorem kinds and packages they give, and never written.

- Each block belongs to one file. Typing in it changes and saves that file alone; the others aren't touched, down to their dates. An unedited file is written back byte for byte, as a document is.
- Where a file starts and ends is marked by a line across the page with its name (look A of round 2, his pick of 2026-12-18). A file inside another says so: "sections/algorithm.tex › sections/oracle.tex" where it starts, "End of sections/oracle.tex, back in sections/algorithm.tex" where it ends. A file that ends right where another starts, or where the outer one ends, has no end line of its own unless it is selected. The mark's ⋯ and right-click menu have Take File Out of Document (the `\input` line goes, the file stays on disk), Move Up, Move Down and Copy LaTeX.
- A file's two ends stay together. A cut or deletion across one of them alone is refused, with a note saying why; one that covers the whole file takes the `\input` line out, and the file stays on disk.
- TeX compiles what is in the window: text not saved yet goes to a copy of each file in the build folder, read before the document's own folder. Errors land on their block and name the file and its line ("sections/algorithm.tex, line 16"). Going between the PDF and the text works in every file.
- A change by another app to any of the files is taken in as for the document itself, and the note or the question names the file. It is asked about only when the same file has unsaved changes here: changes in different files are both kept (2026-12-19). So a chapter can be open in a window of its own and in its main document's at once.
- Git sync sends all of them. A clash inside a brought-in file is settled block by block, as in the main one.

What stays a plain `\input` line: a file outside the document's folder (`../`, or a full path), one that isn't a `.tex` (`.bbl`, `.tikz`), one with its own `\begin{document}`, a missing one, and an `\input` inside an environment other than a table's ("Table", rows in another file). An empty file shows as an empty line to type in.

- An `\input{…}` typed or pasted as a raw LaTeX block of its own shows its file as soon as the keyboard leaves the block (round 3), with the files that file brings in. ⌘Z gives the line back. Several such lines in one block show all their files.
- A new file: Another file, in the insert list (Add, More…, or "/"; in Panes, the Insert list), puts in `\input{}` with the cursor between the braces. A line that names a file that isn't there says "sections/new.tex isn't there yet." with a button, Make this file. That makes the file (and its folder) beside the document, shows it as an empty line with the cursor in it, and saves what is typed to it. It never writes over a file. A document saved nowhere yet is saved first. A file another app makes shows as soon as it is there.
- A file used a second time shows its text the first time only, as one text can't be edited in two places. Its second line reads "sections/intro.tex again, the same text" (round 3); a click on it opens the LaTeX.

**A chapter opened by itself** (a `.tex` with no `\begin{document}`) is shown with its main document's commands, theorem kinds and style. The main document is the one named in a `% !TEX root = ../main.tex` line at the top of the chapter, or else a whole document in the chapter's folder or the two above it that brings the chapter in; QuTeX looks no higher than the home folder or a Git project's folder. A notice names it, with a button that opens it in its own window.

- The files, pictures and `.bib` files a chapter names are found from the main document's folder, as TeX finds them, and new ones go there.
- The PDF is of the chapter's pages alone, made with the main document's preamble, so sections and equations count from 1 and a `\ref` to another chapter prints "??". It isn't put next to the chapter.
- The main document's preamble is looked at every second, as the chapter's own file is, with the files it brings in. A change there is drawn in the chapter and compiled at once; ⌘Z still works after it, unless the text now reads as other blocks (a theorem kind added or taken out), where the page is made again as by a reload.
- A block that needs a package or a theorem kind the main document doesn't have puts up a notice: "This needs \usepackage{booktabs}, which paper.tex doesn't have.", with a button, Add to paper.tex. That writes the line into the main document's preamble and nothing else in it. Without a press the main document isn't touched. The cite popup's Use natbib writes there too.

**A chapter of the subfiles package** (`\documentclass[../main]{subfiles}`, with its own `\begin{document}`) opened by itself is shown the same way, with its main document's preamble and its own. TeX compiles it as it is, from its own folder, so its files and pictures are found from there, and its PDF goes next to it. What its blocks need is offered for the main document, as the package leaves a chapter's own preamble out when the whole paper is compiled.

In the main document (2026-12-19) a `\subfile{sections/queries}` line shows the chapter in its place, between the same two lines as an `\input` file, its own preamble and `\end{document}` kept and not shown. What the chapter names, files and pictures, is looked for in the chapter's folder first and then in the main document's, as the package does. A picture put into the chapter there is copied to `figures/` beside the main document, so the chapter opened by itself doesn't find it.

How it works (`src/latex/inputs.ts`, `src/file/inputs.ts`): the document and its files travel between disk and window as one text, so saving, undo, recovery copies and Git compare one thing. Line numbers are counted as if each file's text stood where its `\input` is, so the PDF's record and the errors needed a map and nothing else.

## Compiling

- v0.1 runs `latexmk -pdf` with the installed TeX (pdfLaTeX). A Mac app doesn't get the terminal's PATH, so the app also looks in `/Library/TeX/texbin`, `/opt/homebrew/bin`, `/usr/local/bin` and `/usr/texbin`. Built in step 4.
- It runs in the document's folder, so `\input` and figures beside the `.tex` are found; build files go to the cache folder (`~/Library/Caches/<app id>/builds/<name>-<hash>/`). `-norc`: a `latexmkrc` in the folder is not run, as it is a Perl script. A compile that runs for two minutes is stopped, with everything it started.
- When: as the document opens, a second after typing stops, and at once on ⌘↩, File > Compile or the toolbar's Compile. One compile at a time; one asked for during a compile starts when it ends.
- The PDF is copied next to the `.tex` once the text it was made from is the text in the file: at once with autosave, at ⌘S with autosave off. The sample (not a file) gets no PDF beside it.
- The toolbar says where the PDF stands: Compiling…, PDF up to date, PDF out of date (edited since), N errors, Couldn't compile (TeX stopped without an error in its log; pressing it says why) or No TeX found. The status bar names TeX ("pdfLaTeX, TeX Live 2026"), the last compile's time, the error count and the PDF's pages.
- Errors: the log is read (`-file-line-error`, long lines), and each error is put on the block whose lines it names, from where each block sits in the file the app wrote. An error on the blank line after a block belongs to that block. The block gets a red outline, the same shape as the selected block's blue one, and TeX's message under it with the command it didn't know and the line (decision of 2026-12-05). Errors in the preamble, at `\end{document}`, in a file that isn't shown in the document, or with no line are listed only in the toolbar: pressing the error count lists every error with where it is, and picking one goes to its block. The last PDF made without errors stays in view; before there is one, the PDF pane says "The PDF appears once TeX’s errors are fixed."
- Without TeX (since v0.4 step 2, only when Settings picks the installed TeX and there is none): the toolbar and the PDF pane say so, and pressing either asks whether to open MacTeX's page (https://www.tug.org/mactex/) in the browser.
- The PDF: drawn by pdf.js, fit to the pane's width (zoom 50% to 200% at the top right), with the page shown. A new PDF replaces each page once drawn, so the pane doesn't flash, and the scroll position stays. In Page it opens in its own window (Open PDF), which follows the file shown and each new PDF.
- Circuits compile on their own for their picture in the block, kept until they change, so typing never waits on TikZ (see "Circuit"; built in v0.2 step 2).
- QuTeX's own TeX (v0.4 step 2): Tectonic 0.17.0 inside the app (`Contents/MacOS/tectonic`, a program of its own; Apple chips), so someone without TeX can use the app. Settings' TeX pane has "TeX, for the PDF": Automatic (the installed TeX when there is one, else QuTeX's own), The installed TeX, or QuTeX's own TeX (his picks of 2026-12-07). Tectonic runs XeLaTeX, with BibTeX and the reruns built in, in the document's folder; its cache is `~/Library/Caches/<app id>/tectonic`. The status bar says "XeLaTeX, Tectonic 0.17.0".
- It downloads each TeX file the first time a document needs it (TeX Live 2022, from the Tectonic Project's server) and keeps it; the app goes online for nothing else. The first compile fetches about 25 MB in about 18 seconds (measured 2026-12-07), from a list of files fetched ahead that ships with the app (`src-tauri/tex/prefetch.txt`); after it a compile takes well under a second. Tectonic's weekly check of its server is kept from coming due, so the app is quiet offline.
- While it downloads, the toolbar says "Downloading…" (his pick of 2026-12-07: it fits beside Save… at 1470, where "Getting TeX files…" didn't) and the PDF pane says the first PDF takes longer. The first time, a note at the bottom right says what is happening (about 23 MB, once); it stays until the PDF is there. Later downloads show only in the toolbar. With no internet: "Couldn't get TeX files", and the PDF pane names the files and says to connect and press Compile; no TeX errors are listed then, as they are only what the missing file left undefined.
- Tectonic's TeX files are from 2022 and have only quantikz's first version, so QuTeX ships quantikz 1.0.1's `tikzlibraryquantikz2.code.tex` (CC BY 4.0, Alastair Kay) and points Tectonic at it. Every error is listed, as with pdfLaTeX: Tectonic is run to carry on past errors, its error lines name the file and line, and its log gives the context. A compile that has fetched nothing for two minutes is stopped.
- Exported `.tex` is tested under both: `npm run test:tex` compiles every fixture with pdfLaTeX and with Tectonic and checks the numbers, cites and errors against each PDF and log (decision of 2026-12-05).
- Two downloads, one app (his ask of 2026-12-07): with Tectonic inside (65.9 MiB, a 25.8 MiB zip) and without it (14.4 MiB, a 5.9 MiB zip), for Macs that have TeX. Both are QuTeX, the same name and bundle id, so either replaces the other with its settings kept. `npm run apps` builds both into `release/`; the smaller one is built with `src-tauri/tauri.no-tex.conf.json`. Named `QuTeX-<version>.zip` and `QuTeX-<version>-with-TeX.zip` (his pick). In the smaller one Settings' TeX pane has nothing to choose and says which TeX compiles, or that none is installed (MacTeX, or the larger download); once the downloads are on GitHub's releases page, its no-TeX note links the larger one too (his pick, at release time); a choice of QuTeX's own TeX carried over from the larger one uses the installed TeX.
- Credits and licenses for Tectonic and quantikz2 are in `docs/CREDITS.md`, inside the app as `Contents/Resources/CREDITS.md`. Tectonic's PDF output is GPL 2.0 or later, so it ships as a separate program with a link to its source.

## Going between the PDF and the text

v0.5 step 3 (2026-12-09): a click in the PDF reaches the block it came from, and the block the cursor is in is shown in the PDF. It works wherever the PDF is drawn: the PDF tab of Three panes' right pane, and Page's PDF window (Open PDF). Round 1 offered two looks; he picked B, the PDF kept in step with the cursor, and round 2 took look A out. Pictures: `screens/v0.5-step-3-round-2/index.html` (`node scripts/shoot.ts v0.5-step-3-round-2 sync`); round 1's, with both looks, in `screens/v0.5-step-3-round-1/`.

- A click on the PDF puts the cursor in the block it came from, at the word clicked, and scrolls the text to it. The pointer over the pages is a hand, and the block under it gets a light tint of its kind's colour on the PDF, so where a click goes is seen before it.
- A bar 3 px wide, in the block's kind's colour (blue for text, headings and theorems), sits in the PDF's margin beside the block the cursor is in, and the PDF scrolls to it when it isn't in view: as the cursor moves, as the text changes, and when a new PDF comes. Page's PDF window opens at it.
- In a list, the bar stands left of the items' labels and terms, which hang out of their lines' boxes.
- Follow cursor, a button in the PDF's header (pressed when on), turns the bar and the scrolling off and on. It is one setting for every document (on until turned off): switched in one window, every window follows, and QuTeX keeps it in its settings file (`follow_cursor`; in a plain browser, `localStorage['qutex-follow-cursor']`). No bar is drawn until the setting is read.
- ↩ on the pages (Tab to them) goes to the text at the part of the PDF a third of the way down the view.
- The block reached in the text is tinted pale yellow (#fef3c7) for 1.3 s, as a decoration (ProseMirror redraws a block's own classes). An equation, a circuit, a figure, raw LaTeX and the other blocks without text of their own are selected whole, as a click on them selects them; a block inside a theorem is reached inside it.
- A click from Page's PDF window brings the document's window forward.
- A part of the PDF whose block has been deleted since: "That part of the PDF is no longer in the document". A block put in since the PDF was made is shown at the place of the block before it.
- The PDF's header, narrow: Follow cursor keeps its words while the pane is over 560 px wide; at 560 and under it is an icon (its words in the tooltip) and the zoom menu narrows to 100 px; at 390 and under the PDF's name goes (the title bar or the PDF window's title says it). The name keeps a few letters (3.5 em) before then.
- The record: TeX writes SyncTeX's record of where each piece of the PDF came from (`latexmk -synctex=1`, Tectonic `--synctex`; both write `<name>.synctex.gz`). A compile without errors copies it beside `view.pdf` as `view.synctex.gz`, so the record is always the shown PDF's (a run with errors writes one that no longer matches). A build folder from before this step has an up-to-date PDF and no record, so latexmk is run once with `-g` there. The page reads it through `read_synctex`, which reads only the record of a `view.pdf` in the app's build folders (in development, `/__qutex/synctex`). It is read as soon as a PDF comes, so the first click goes at once; the two newest are kept.
- Which block: the record gives lines of the build copy, and the layout kept with each PDF (where each block, and each block inside a theorem, starts in the file it was made from) turns a line into a block. A block edited since is still found, by its id.
- The rules, measured on six fixtures compiled with pdfLaTeX and with Tectonic (`src/sync/synctex.ts`):
  - A click goes to the innermost line box holding it (or the nearest), then to the nearest word left of it in that box; when there is none, or the click is past the box's last word, to the box's own line. Words from other files (the `.bbl`, the class) don't count.
  - A box's line is the one most of its own words were read from. TeX records a box's last pieces (the glue that ends it, and words it rebuilt while hyphenating) on the line where it broke the paragraph, so those don't count when others are there, and aren't picked as the word left of a click; they still count for where the line ends.
  - A box scaled by `adjustbox` or `\resizebox` (a circuit, recorded about three times its printed size) sticks out of the box around it. A box that sticks out by more than 10 pt and more than a quarter of that box's size, either way, is left out both ways.
  - A paragraph's last line, set alone before a displayed equation, a list or a theorem, is recorded on that block's first line; SyncTeX can't tell it apart. So when the block isn't text and the one before it is, the PDF's text on the first box of the block's first line (pdf.js, `textIn`) is checked against the text block's end: when it runs to that end (and doesn't start the block), the line is the text block's, both ways: a click anywhere across it goes there, its bar takes it in, and the block's own bar leaves it out (`src/sync/boxes.ts`, round 2). Pdf.js reads the PDF in the document's window too for this, once a PDF and only when such a line is asked about. A click on that line's words that the record gives to the block is still checked by the words right of it (`textBefore`, `src/editor/sync.ts`). Only a line of plain words is given away: a last line led by a formula ("θ-rotation.") stays its paragraph's in the record, as the formula's own pieces carry the paragraph's line, so the PDF's symbols never need matching here (measured with both TeXs, round 2).
- Where in the block: the word clicked, found by the PDF's text either side of the click in the block's text (ligatures, hyphens and accents folded alike; `src/sync/match.ts`). A click on a word goes to the word's start; a click past a line's last word, however far, goes to the line's end (`src/sync/pdfText.ts`), and past a block's last word to the block's end, after its full stop (round 2). A piece of text counts only when the click is on it, past its end, or within 40 pt before its start (the margin, or a display's fraction reaching up beside the line), and the nearest of those is taken. Failing that (a click well clear of any word), the cursor goes as far into the block as the line clicked is down its lines in the PDF, at a word's start.
- On the PDF: the record's boxes whose line is one of the block's, a box standing for the boxes inside it (`rectsFor`), with a text block's last line put right as above.
- Not done: marks are whole blocks, not words.
- Tests: `tests/sync.test.ts` reads records stored in `tests/fixtures/sync/` (eight fixtures, each by pdfLaTeX and by Tectonic, their paths made neutral; remade by `node scripts/sync-fixtures.ts`) and checks every body word of each PDF lands in a block whose lines hold it, that each such word is inside one of its block's boxes and not the record's other block's, and that the PDF's boxes for each block come back to that block. `npm run test:sync` (`node scripts/sync-check.ts [tectonic]`) clicks words in WebKit, in Three panes and in Page's PDF window, and checks the block and the word the cursor reaches, the bar, and Follow cursor kept across documents.

## Git sync (v0.5 step 6)

All three parts are built (see "Part (a) as built", "Part (b) as built" and "Part (c) as built" below). His OAuth app's Client ID is in (2026-12-17), so GitHub's buttons show. Round 1 (2026-12-15, his picks on all of it) was pictures only: `screens/v0.5-step-6-round-1/index.html`, made from the real interface code in sample states by a development look (`?git=<scene>`, `src/looks/git.ts`); nothing synced in it. His picks of 2026-12-15 are in `docs/DECISIONS.md`; the research and sizes are in `docs/research-git.md`. What follows is round 1 as pictured, with his picks of 2026-12-15.

- What it syncs with: any Git address. A link pasted is read as it is typed (`src/git/remote.ts`): an Overleaf project's page or its `git.overleaf.com` address (Overleaf's Git needs the project owner's paid plan, and the field says so), GitHub and GitLab addresses (https or SSH), and any other Git URL. A sign-in button for GitHub (GitHub's device flow: the person types a code QuTeX shows on github.com) lists their repositories and puts a document on GitHub as a new repository, private or public.
- Where: Open from Git… on the home screen (a card with the address, the folder in Documents it goes to, and the GitHub list when signed in); the Document panel's Sync part (off: Put on GitHub… and Sync with a Git address…; on: where it syncs, the branch, when it last synced, Sync now and Open on GitHub or Overleaf); the status bar's Sync button and a line saying where the document stands ("Synced with Overleaf 2 min ago", "Your changes aren’t on Overleaf yet", "Overleaf has new changes", "Syncing with Overleaf…", "Pick a version: 1 paragraph", "Couldn’t sync"; `src/git/status.ts`); Settings' Sync pane (GitHub signed in or not, the name and email the history records, and the logins kept in macOS's Keychain, each with Forget).
- When: Sync sends this Mac's changes and brings in the other side's. QuTeX also looks (without merging) when the document opens and every 5 minutes, and the status bar says when there are changes there.
- What came in: after a sync, a notice says what changed there ("Synced with Overleaf. Changed there: a paragraph in “One iteration” and Figure 1, marked in the margin. Yours are sent."), and each block changed there has a green "Changed on Overleaf" tag in the margin. How long the tags stay is not settled.
- Clashes: a block changed on both sides is outlined, with "Yours" on it, the other version under it with the words that differ marked (`src/git/words.ts`, word by word), and Keep yours or Keep Overleaf’s.
- How: Git inside QuTeX, through libgit2 (the `git2` crate), which adds about 4.7 MB to the app; logins go in macOS's Keychain.
- What Sync sends: the `.tex`, its `.bib` files and figures, and changes to files Git already tracks; never Compile's PDF or other new files in the folder. Each commit's message is written from the blocks that changed. Only the current branch is synced. Sync is also File > Sync in the menu bar.
- A document in a Git folder that already has a remote shows Sync, and QuTeX goes online for it only after the first press. A clash is settled block by block; raw LaTeX blocks and the preamble are shown as LaTeX, and images are picked whole.
- Built in three parts, each with its own STOP: (a) any address, (b) clashes, (c) GitHub's sign-in (with the `repo` scope, so private repositories work), the repository list and Put on GitHub.

### Part (a) as built (2026-12-15)

Any Git address, for real. Pictures: `screens/v0.5-step-6-part-a/index.html` (22 from WebKit against a Git server on this Mac, 16 of the real app, 6 of them from the second round after his try). The development look (`?git=`) stays for the screens of parts (b) and (c).

- Git is in the Rust back end: `src-tauri/src/git.rs` (clone, state, look, sync, connect, through `git2` 0.20.4), `gitapp.rs` (the calls as the window makes them: logins kept once a server takes them, each document's last sync in the settings, the name for the history) and `keychain.rs` (logins). One Git call runs at a time. The window's side is `src/git/` (`api.ts`, `docSync.ts`, `changes.ts`, `files.ts`, `problems.ts`) and the cards in `src/view/`.
- Open from Git… (home screen, beside Open…; and File > Open from Git… under Open…, which brings the home window forward with the card open, or opens one): the card reads the link as it's typed, offers `~/Documents/<name>` (Choose… for another folder), and Open gets the project with a line saying how much has come (KB, then MB) and Stop. A folder that already has files is refused ("~/Documents/paper already has files in it. Pick another name."). The document that opens is the one with `\documentclass` named `main.tex`, else the one nearest the top folder (first by name), two folders down at most.
- Logins: a server that asks who it is gets the login card (User name and Password or token; for Overleaf, its Git token). A login the server takes is kept in macOS's Keychain, one item per server under "QuTeX Git login"; a refused one says so and keeps the user name. Settings' Sync pane lists them with Forget. SSH addresses use ssh-agent's keys, then the keys in `~/.ssh` without a passphrase.
- The name and email each commit is saved under come from Settings' Sync pane, else from Git's own settings; with neither, Sync says so and points to the pane.
- Sync (status bar, Document panel's Sync now, File > Sync): saves, commits the document's files with a message written from the blocks that changed ("Changed the abstract"; "Started grover.tex" for the first), fetches, merges and pushes. A notice says what came in, and each block changed there gets a green bar and a "Changed on <where>" tag in the page's margin until it is edited here or Sync is pressed again, whatever comes of that press. The tag wraps inside the margin; where the margin is too narrow for it (the page's area under 820 wide in Page, the column under 496 in Three panes; a 735-wide window, say), it sits above the block at the right, as the selected block's name does.
- The first Sync of a document in a folder QuTeX hasn't synced (one cloned with Git on the command line, say) asks once, in macOS's own dialog: "Sync grover.tex with github.com/rryann0/QuTeX?", saying that Sync puts the changes in that project's history and sends them there. Cancel sends nothing. After Sync it isn't asked again while the document is open, and never once a sync has worked.
- The status bar's line: synced and when, changes here not sent, changes there, syncing, or what went wrong (`src/git/problems.ts`): the server asks who you are, refused the login, can't be reached (changes stay saved here), has no repository there, a clash, a file there that is here but not in Git. A clash is settled as part (b) says below.
- Sync with a Git address… (Document panel, for a document not syncing yet): makes the repository in the document's own folder, never in the home folder, Documents, Desktop, Downloads or `/` (a document right in one of those is asked to move into a folder of its own: "Documents holds other files too. Move the document into a folder of its own first: Git syncs a whole folder."). If the repository there already has files, a card lists them and offers Put beside them; a file with the same name as one there is not replaced.
- Looks: a document QuTeX has synced before is looked at (fetched, not merged) when it opens and every 5 minutes. One in a Git folder QuTeX hasn't synced shows Sync and goes online only when it is pressed.
- Checks: `cargo test` (bare repositories on disk, the Keychain in a file), `tests/git.test.ts`, and `npm run test:git` (`scripts/git-check.ts`), which drives the dev page in WebKit against `scripts/git-server.ts`, a Git server on this Mac with a password. The dev server runs the same Rust through `src-tauri/examples/git_cli.rs` (`scripts/dev-git.ts`), only on documents in its own home folder.

### Part (b) as built (2026-12-15)

Clashes settled block by block. Pictures: `screens/v0.5-step-6-part-b/index.html` (10 from WebKit against the Git server on this Mac, sample changes on the sample page).

- When Git can't merge a sync line by line, the merge waits in Git's own merge state: every file that merged cleanly is put in, the files that didn't keep this side's version, and nothing is sent. QuTeX then merges those files itself (`src/git/merge.ts`). A `.tex` is merged block by block, each block with the text before it, so the result is the two files' own text byte for byte: a block changed on one side takes that side's version, and one changed on both is merged line by line when the lines differ, else asked. The preamble and the text after the last block are merged line by line. A `.bib` is merged reference by reference (references added on either side all go in, theirs right after the reference before them there); any other text file line by line; a picture or another file that isn't text is picked whole.
- What is asked: something changed on both sides (Keep yours, Keep Overleaf’s); added on both sides at the same spot (Keep yours, Keep Overleaf’s, Keep both, which puts theirs first); changed on one side and deleted on the other (Keep it, Delete it). Until it is picked, this side's version stays in the file (theirs, for something deleted here), so the document reads whole and compiles.
- Where: the document's blocks on the page, outlined, with "Yours" in the margin ("From Overleaf" for one deleted here), and the other version in a dashed box under the last of them: as the PDF prints it for a paragraph (its `\ref`s numbered as the editor numbers them), as LaTeX for any other block, with the words that differ marked in both (not for paragraphs added on both sides that share fewer than half their words), who changed it there and when, and the buttons. Once outlined, the blocks are followed by their ids, so an edit inside one keeps the outline. A picture changed on both sides has theirs under its figure, at the figure's width. The preamble and other files are in the Document panel's Sync part, which lists every pick: both versions as LaTeX with the words that differ marked, who changed it there and when, and the buttons. The ones on the page have Show on the page there too, and the ones picked say what was kept. Where the margin is too narrow for the "Yours" tag (735 wide), it sits above the block at the right.
- "Who and when" is the commit there that made it as it is there now: the oldest of the newest run of their commits whose file has their version (for something deleted there, whose file lacks it).
- A notice says what waits ("A paragraph was changed both here and on Overleaf. Their other changes are in. Pick the version to keep, and Sync sends the result.") with Show it, which brings the first one waiting on the page, in reading order, to the top of the page area (with none left on the page, it opens the panel's list); the notice goes once Show it has brought one into view, or once every version is picked. What came in without a clash has its "Changed on" tag. The status bar counts what is left ("Pick a version: the preamble, 2 paragraphs and 1 reference") and Sync waits. That line is a button: each press shows the next one waiting after the one shown last, in the same order (the page first, then the panel's list), and goes round to the first. Once every version is picked it says "Picked: Sync sends the result", and Sync commits the merge with both sides as its parents ("Merged the changes from Overleaf") and sends it.
- A merge left waiting (the window closed before every pick) is kept: Git's merge state and a record of the picks made (`.git/QUTEX_PICKS`; their pictures in `.git/qutex-theirs/`). Opening the document again shows what is left.
- A pick whose text has changed here since (on the page, its blocks deleted) leaves the text as it is now and says so.
- A pick on the page isn't in the editor's undo: ⌘Z after Keep Overleaf’s leaves their version, as the panel says. A typed edit after it is undone as usual.
- Code: `src-tauri/src/git.rs` (the merge waiting, `clash`, `write_file`, `take`, `keep_picks`, and Sync with `resolved`), `src/git/merge.ts`, `src/git/docSync.ts` (the picks), `src/editor/picks.ts` (finding and changing the blocks on the page), `src/editor/gitMarks.ts` (the outline and box), `src/view/SyncSection.tsx` (the panel's list). Checks: `tests/merge.test.ts`, `tests/picks.test.ts`, `cargo test`, and `npm run test:git`'s part (b): a paragraph clash with Keep theirs sent as a merge; then the preamble, a paragraph deleted there, paragraphs added at the same spot, a `.bib` reference and a picture at once, with the window closed and opened again in the middle.

### Part (c) as built (2026-12-17)

GitHub's sign-in, the repository list and Put on GitHub. Pictures: `screens/v0.5-step-6-part-c/index.html` (12 from WebKit and 3 of the real app, against a server on this Mac standing in for GitHub). On github.com itself only the start has been tried (2026-12-17): GitHub gave a code for QuTeX's Client ID, and nobody typed it.

- The Client ID is in `src-tauri/src/github.rs` (`CLIENT_ID`). A copy built without one doesn't show the GitHub buttons in the three places below; with `QUTEX_GITHUB=<address>` set (the checks), QuTeX talks to that address in GitHub's place with a test ID.
- Sign in with GitHub… (Open from Git…'s card, Put on GitHub… when not signed in, and Settings' Sync pane): QuTeX asks GitHub for a code (scope `repo`), opens GitHub's page in the browser and shows the code with Copy and Open the page again, then waits. Cancel stops the wait. GitHub's "no", a code that ran out and an unreachable GitHub each say so in the card. Signed in, the token is kept in macOS's Keychain as the `github.com` login, with its refresh token, and refreshed when it has under 5 minutes left; Sync with any GitHub address uses it.
- Signed in, the history records the GitHub name and GitHub's private noreply email (`12345678+login@users.noreply.github.com`); Settings shows that email and doesn't let you change it. Settings' GitHub part says who is signed in, with Sign out, which forgets the sign-in on this Mac.
- Open from Git…: signed in, the card lists every repository, the ones pushed to last first (name, Private, when it was last updated) under Find. The list is one Tab stop: ↑, ↓, Home and End pick, Return or a double click opens. Picking one names the folder after it.
- Put on GitHub… (the Document panel's Sync part, for a document not syncing yet): a card with the name (from the file), Private (on) and what it sends ("Sends grover.tex and the files it uses. Compile’s PDF stays on this Mac."). It checks the folder and the history's name first, then makes the repository, then syncs the document's folder with it as Sync with a Git address… does. A name with characters GitHub doesn't take says so as it's typed; one taken by a repository with files says "a-student/thesis is already on GitHub. Pick another name."; an empty one of yours is used. When GitHub's Git refuses the sign-in (an organization can ask for a login of its own), the login card opens and what is typed there is used.
- Code: `src-tauri/src/github.rs` (the device flow, the token, the list and the new repository, through macOS's `curl` with its settings on its input), `gitapp.rs`, `src/view/useGithubSignIn.ts`, `GitCard.tsx` (`CodeCard`, `RepoList`, `PutCard`), `OpenFromGit.tsx`, `SyncSection.tsx`, `SyncSettings.tsx`, `src/git/docSync.ts` (`putOnGithub`). Checks: `cargo test`, and `npm run test:git`'s part (c) against `scripts/git-server.ts --github`, which stands in for GitHub's sign-in, its API and its Git, with tokens that run out after 3 seconds.

## Raw LaTeX and headings as printed (2026-12-17)

His ask: "can we have the raw latex blocks render in the app as well". His pick: each raw LaTeX block shows the piece of the compiled PDF it made, found with the SyncTeX record, over compiling each block on its own (`docs/DECISIONS.md`). Round 1 showed two looks; he picked look B, and round 2 turned it on for every document. Pictures: `screens/v0.5-raw-print-round-3/index.html` (10 from WebKit), and round 2's `screens/v0.5-raw-print-round-2/index.html` (9 from WebKit, 3 of the real app), on the resume layout from his template (`scripts/looks/raw/resume-layout.tex`, Sourabh Bajaj's, MIT, every entry a [slot]), a theorem holding a table (`scripts/looks/raw/theorem.tex`, sample content) and `hand-written.tex`.

- After each compile, each raw block's boxes on the PDF (`boxesOf`, as for going between the PDF and the text), a theorem's own raw blocks included, are cut out of the page (`src/sync/cut.ts`): as wide as the page's lines, or its column's on a page of two, with 3 pt more on the left and 12 pt on the right for what TeX sets past them, 2 pt above and below, less where another line is closer (footnotes' lines touch). Each run of boxes is one piece: a block going on in the next column or on the next page, a footnote's text at the page's foot and a float TeX set elsewhere are pieces of their own, one under the other, with nothing of what lies between them (v0.5 step 7, round 3; before, a two-column page's piece showed the other column's text too). A column's piece is centred in the page. Each page is drawn once per compile and every piece on it cut from that drawing. Only what lies in the page's text area is kept: the record files the header and footer under the line TeX was reading when it finished the page, so a block before a page break would take the page number along. The box around a page's two columns is filed the same way, and is left out too.
- A paragraph's last line set alone before a raw block goes with the paragraph, even when it is one short word ("it."): the record files it under the raw block's first line, and the PDF's text on it is the paragraph's end (`endOfBefore`, `src/sync/match.ts`).
- Pieces show at circuit pictures' scale (1.5 px a point). In Page they are made narrower when the document's lines are wider than the page's column. In Panes they keep that scale, so their text is QuTeX's size, and when one is wider than the pane the whole column scrolls sideways, with one bar at the pane's foot that stays (his pick, 2026-12-18). Picking a block doesn't move the column sideways; a click on a piece while it is scrolled right brings it back to the left, where the text opens. The column's upright bar shows while the pointer is over it. They sit bare on the page; under the pointer the raw box's edge comes back.
- A block shows its piece while its LaTeX is the LaTeX compiled (the editor's document is kept with each PDF, `ShownPdf.doc`) and isn't being edited. A click on it, or the arrow keys into it, shows the LaTeX with the cursor at its start; Esc or a click elsewhere shows the piece again once the compile with the new text is done. With a TeX error it shows its LaTeX and the error; the other blocks keep the pieces of the last PDF made without errors.
- `\tableofcontents`, `\listoffigures`, `\listoftables` and `\printindex` show their lines as well as their title (2026-12-19; `listsIn`, `src/sync/lines.ts`): TeX's record files those lines under the files TeX wrote them to.
- A block that prints nothing (a comment, `\label`, `\newcommand`) shows as a thin grey line of its text, in the code font. A click on it shows the LaTeX.
- Headings: when the preamble changes how headings look, the headings of that level show their pieces too, number and all, while the cursor isn't in them (`src/editor/printedHeadings.ts`). Changing the look means titlesec loaded with options, `\titleformat` of a level, sectsty's `\sectionfont` and the like or `\allsectionsfont`, or `\section` defined anew; `\titlespacing` alone doesn't count (`src/latex/headingStyle.ts`). A click on a printed heading puts the cursor at its start and shows QuTeX's own heading to edit, as before; once it is left and compiled, its piece again. Other documents' headings are QuTeX's own, as before. A level the document prints with no number (titlesec's `\titleformat` with an empty label, as in the resume) shows none in QuTeX either, in the page and the Outline; `\ref` to it keeps its number (`unnumberedHeadings`, `src/latex/numbering.ts`).
- Code: `src/sync/cut.ts` (the text area, the lines' span, the cutting), `src/editor/printed.ts` (the pieces, by block), `src/view/useSync.ts` (cut for each new PDF), `src/editor/views/RawView.tsx` (raw blocks shown or edited), `src/editor/printedHeadings.ts` (headings). Checks: `tests/sync.test.ts` (the text area, the lines' span, the columns and the pieces on the stored records, with both TeXs; a short last line), `tests/headingStyle.test.ts`, and `npm run test:raw` (WebKit).

## The block menu, clicking away, and the bug pass (2026-12-17)

His report: no right-click menu to delete a block, no cursor in raw LaTeX, no way to click out of a block, and nothing marked for adding at the end. His picks: macOS's own menu from a right-click and from a ⋯ button on the block's tag; a click beside the text just deselects; a pass over the whole app for bugs. His answers to round 1 (2026-12-18): a click into a block starts the cursor at its beginning, showing; adding at the end is look B; the ⋯ button for everyone; the other bugs fixed; pasted LaTeX read as LaTeX. Pictures: `screens/v0.5-bug-pass/index.html`.

- A right-click on any block selects it and opens macOS's own menu, as on Home's Recent rows: Delete Block, Duplicate, Move Up, Move Down, Copy LaTeX (Move Up is left out on the first block, Move Down on the last). A copy's labels are as under "Labels" below. Copy LaTeX copies the block's LaTeX as the file has it (`src/view/BlockMenu.tsx`, `src/editor/blockMenu.ts`).
- A click on the grey around the page, or on the page's margins, deselects: no outline and no cursor until a click in the text.
- Raw LaTeX draws its own cursor (CodeMirror's `drawSelection`): WebKit didn't always draw its own in a field focused by a click on the printed piece. Undo in raw LaTeX is the document's undo, so ⌘Z there and outside it take back the same steps; the block's own undo history is gone.
- When an equation or a raw block's field has the keyboard, the document's selection is on that block too (`setFocusBlock`): a block inserted then goes right after it, and ⌘Z comes back to it.
- Backspace at the start of a line, or Delete at its end, beside an equation, a raw LaTeX block or the title from `\maketitle` selects that block first, as for figures. The next press deletes it.
- Delete at the end of a list item joins the next item's text to it.
- Esc in an equation leaves it selected; Enter opens it again.
- A figure's "Figure n:" is drawn by its caption's class (`data-num`), as a table's is, so ⌘← and ⇧⌘← stop at the caption's start. ⌘⌫ in a figure's caption deletes back to the line's start through the document (`deleteLineInCaption`).
- The insert list ("/"): typing more starts again at its first row, and Esc keeps it closed until the "/" line is gone.
- The selected block's tag in the left margin (its kind) has a ⋯ button that opens the same menu. Where the window has no margin for it, the tag sits on the outline's top edge. ⇧Tab from the text reaches it.
- Under the last block, past a thin rule, a row adds a block at the end of the document: Paragraph, Heading, Equation, Raw LaTeX, Circuit, Table, and More… for the insert list (`src/view/AddAtEnd.tsx`).
- A click into raw LaTeX shown as printed, an equation or a heading shown as printed opens it with the cursor at the very start, drawn. Plain text puts the cursor where it is clicked. Changing an equation between the typeset view and its LaTeX goes on from the end.
- Pasted text with `$…$`, `\(…\)`, a display, an environment, `\section`, `\textbf` and the like is read as LaTeX, as opening a file does (`src/editor/pasteLatex.ts`). Dollar amounts ("$5 and $10") stay text. What the editor has no block for comes in as raw LaTeX, and a whole document pasted leaves its preamble out, with a note. ⌘Z takes it back, and text copied in QuTeX itself is left as it is.
- Labels: a copied or duplicated block loses a label another block has; a copied figure with settings of its own gets the next free name and label, and a copied Bloch sphere its own picture file (`src/editor/copies.ts`), with a name no file in the folder has (2026-12-19). A label typed in Settings or a theorem's heading that another block has is refused with "Another block has the label X."
- ↑ and ↓ go from one equation, figure or raw block straight to the next. ⌘A then ⌫ clears the document. ⌫ in an empty inline equation closes it.
- A pick in the Outline, in the error list or in the PDF takes the keyboard to the text first and then scrolls, so the block picked is the one in view. An error in the preamble is in the list too: it opens the Document panel at its line, with TeX's message under it. The error list and the Open from Git card close when the keyboard leaves them.
- After `\appendix`, headings and equations are numbered as the document's class prints them: A and A.1 in `article`, "Appendix A" with A-A and A-A1 in IEEE's, "Appendix A:" with references like A 1 in APS's, and `\appendix*` and PRL's unnumbered ones (checked against pdfLaTeX's `.aux` files; `src/latex/numbering.ts`).
- A proof or theorem whose printed raw piece holds the heading or the □ doesn't draw it again; a theorem that starts with an equation has its heading on a line of its own; printed pieces line up with the text beside them.
- The PDF keeps the spot a third of the way down when the zoom changes. The toolbar's right-pane button hides whatever is there, the Document and References panels included. The Outline draws the math in headings. Recent drops a file deleted by another app. The template tiles say "Today's date".
- Backspace on an empty item in the middle of a numbered list splits the list, as Google Docs does (his pick).

## Roadmap

v0.1, the block editor:

- The home screen, with the Paper and Homework templates, Open and Recent.
- Open, edit and save `.tex`, byte for byte the same when nothing changed; autosave, with the close dialog when it's off; reload when the file changes on disk.
- Blocks: title, abstract, heading, paragraph (with an optional run-in title), equation, list, raw LaTeX.
- The Document panel for the preamble.
- Compile with the installed TeX, the PDF in view (pdf.js), errors on their blocks.
- The main window in Page and Three panes, with the toggle; keyboard use with visible focus.
- Not in v0.1: circuits (they show as raw LaTeX), notation helpers, figures, citation editing, theorems and proofs (raw LaTeX).

v0.2, circuits:

- The circuit block: the circuit editor docked at the window's foot (mocked up in round 1, look C), OpenQASM stored in the file (QSound's included), the `quantikz2` writer, circuits shrunk to the text width and Full width in two columns, its own compile for the picture, hand-edit check, copy as quantikz, save as `.tex` figure, paste OpenQASM.
- Built in four steps (decision of 2026-12-05): circuits in the `.tex`, the circuit block in the editor, the circuit editor, the notation helpers.
- Notation helpers: typing `|psi>`, `<psi|` and `<a|b>`, and the |ψ⟩ menu of states and gates.

v0.3, the rest of a paper:

- Citations with a `.bib` file, image figures, histograms (pgfplots), Bloch spheres and pasting Qiskit code (the user's Python).

Before anyone else tries it: Tectonic bundled, whatever version that falls in.

After v0.1, version to be picked: a theorem block for `theorem`, `lemma`, `proposition`, `corollary` and `proof` (decision of 2026-12-05); built in v0.5 step 2 for every `\newtheorem` environment and proof ("Theorem" above).

In v0.4 (his order of 2026-12-07, `docs/PLAN.md`): citations finished, a bundled Tectonic, templates (arXiv, IEEE, APS), a window for each document (built in step 4, "Windows" above; in v0.1 ⌘N showed the home screen in the same window, decision of 2026-12-05). In v0.5 (his order of 2026-12-08, `docs/PLAN.md`), before the first release: loose ends, theorem blocks, clicking in the PDF to reach the block and back, tables as blocks, Python inside the app, Git sync, and more of other people's `.tex` read as blocks (v0.1 already opens any `.tex`, but much of it lands in raw LaTeX blocks). Later, not scheduled: Windows and Linux.

## Not planned

Its own file format, a cloud service, accounts, AI features, real-time collaboration.
