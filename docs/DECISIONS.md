# Decisions

One dated line per decision Ryan makes, oldest first. Don't reopen these.

- 2026-12-05: `CLAUDE.md` approved from the Phase 0 draft, with his answers to its twelve open questions (the lines below).
- 2026-12-05: The app's interface text is not lowercase. cue's lowercase rule doesn't carry over.
- 2026-12-05: The circuit builder's editing grid (wires as lines, gates as labeled boxes) counts as interface and can be built in code. Every circuit shown in the document or exported is real quantikz output compiled by TeX, or Qiskit's drawer.
- 2026-12-05: Bloch sphere figures in a paper come from real plotting code run on the real state (Qiskit's or QuTiP's Bloch plot, saved as PDF). bloch-sphere-sim is reused for its state math only. An interactive 3D view is decided later.
- 2026-12-05: No SF Symbols. The icon set is Lucide or another openly licensed set, picked in Phase 1 with the stack.
- 2026-12-05: Reading the web and installing open-source packages are fine inside a step he approved, and get named in the report. Uploading his files, signing up for anything or using his accounts asks first. Whether the app itself may go online is a Phase 1 question.
- 2026-12-05: Decisions are kept here, in `docs/DECISIONS.md`, so `HANDOFF.md` stays short.
- 2026-12-05: `screens/` stays out of git. Screenshots he picks for the README go in `docs/`.
- 2026-12-05: personal-webs' wording rules and its list of AI-default looks carry over, plus the patterns on Wikipedia's "Signs of AI writing" page (https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing).
- 2026-12-05: Keyboard use with visible focus is part of "done". Reduced motion isn't required for this project.
- 2026-12-05: Mockups use a generic sample page on a public topic (Grover's search), marked as sample, unless he puts his own draft's text in `assets-inbox/`.
- 2026-12-05: No AI disclosure in the README.
- 2026-12-05: GitHub's initial commit keeps the author address it has. No history rewrite.
- 2026-12-05: The stack is the one in `docs/RESEARCH.md`: Tauri 2 as the app shell with React and TypeScript, Tiptap 3 as the editor, KaTeX to show math, MathLive to type it, CodeMirror 6 in the raw LaTeX block, our own `quantikz2` writer and our own TypeScript simulator tested against Qiskit Aer.
- 2026-12-05: v0.1 is the block editor. If opening and saving a `.tex` without edits can't give a byte-identical file within the first build steps, v0.1 falls back to a LaTeX code editor with live preview.
- 2026-12-05: v0.1 compiles with the TeX already installed (`latexmk` with pdfLaTeX). A bundled Tectonic comes before anyone without TeX tries the app. Exported `.tex` is tested under both.
- 2026-12-05: The app goes online only for Tectonic's first download of TeX files, with a note in the app the first time. No accounts, analytics or update checks.
- 2026-12-05: The icon set is Lucide (ISC; its Feather-derived icons MIT).
- 2026-12-05: v0.2's circuit block also gets "copy as quantikz" and "save as a `.tex` figure", for use in papers written outside the app.
- 2026-12-05: The circuit block stores its circuit as OpenQASM 2, the format QSound exports.
- 2026-12-05: No Python before v0.3. From v0.3 the app uses the user's own Python, for Bloch sphere figures and pasting Qiskit code. Whether to ship Python inside the app is decided later.
- 2026-12-05: The main window has two layouts, A (Page) and C (Three panes) from `screens/phase2/`, switched by a toggle. By default the app picks by document: no circuit opens as Page, a circuit opens in Three panes. A document remembers a manual switch.
- 2026-12-05: `docs/SPEC.md` approved, with the changes in the lines below.
- 2026-12-05: Autosave is on, with a setting to turn it off. Closing with unsaved changes asks Save, Don't Save or Cancel.
- 2026-12-05: Title and abstract blocks are in v0.1.
- 2026-12-05: Notation helpers (typing `|psi>` and the like) are in v0.2, with circuits.
- 2026-12-05: Histograms are drawn by TeX with pgfplots, from the simulator's counts written into the `.tex`.
- 2026-12-05: pdf.js (Apache-2.0) shows the PDF.
- 2026-12-05: Phases 0 to 2 are committed on the branch `phase-2-spec`.
- 2026-12-05: The app is for LaTeX in general (homework and the like), not only quantum papers. Don't overinvest in the quantum path.
- 2026-12-05: Lists (`itemize`, `enumerate`) are blocks in v0.1.
- 2026-12-05: A new document starts from a Paper or a Homework template (v0.1). The app has a home screen, mocked up before it's built.
- 2026-12-05: Round 2 of the Phase 2 mockups approved: the home screen, the Page and Three panes toggle, the list block and its toolbar (`screens/phase2/round-2/`). Phase 2 is done.
- 2026-12-05: v0.1 is built in five steps, in this order: (1) the Tauri app and the `.tex` reader and writer with the byte-for-byte test, (2) the editor in Page with the v0.1 blocks, (3) saving: autosave, the close dialog, reloading on outside changes, (4) compiling, the PDF pane, errors on blocks, then Three panes and the toggle, (5) the home screen, templates, Open and Recent, and the Document panel.
