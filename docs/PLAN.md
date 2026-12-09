# Plan

Ryan's brief from 2026-12-05, kept here so each phase's steps carry over between sessions. The rules are in `CLAUDE.md`. Where `docs/DECISIONS.md` changes something below, the decision wins.

## The idea

- A structured document editor (blocks, like Word or Notion), not a code editor with a preview. Blocks: headings, paragraphs, equations, figures, citations, and a raw LaTeX block for anything unusual. Each block exports itself to clean LaTeX, and the app compiles to PDF.
- Fallback: if research shows WYSIWYG is too difficult or too risky for v0.1, a LaTeX code editor with a side-by-side live preview is acceptable, as long as the quantum features work in it. The quantum features matter more than WYSIWYG. Keep the design open to adding the visual editor later. The call is made at the end of Phase 1.
- Quantum features, in Ryan's rough priority order:
  1. A circuit block: build a circuit (drag and drop, or paste Qiskit code) that shows live in the document and exports to quantikz.
  2. Notation helpers: typing `|psi>` gives `\ket{\psi}`, plus quick insertion of common states and gates.
  3. Run a circuit in the document and insert its measurement histogram as a figure.
  4. Bloch sphere figures generated from a state (`~/Documents/GitHub/bloch-sphere-sim` may help).
  5. A QSound tie-in: link a circuit to the music it generates (`~/Documents/GitHub/qsound`). Dropped 2026-12-07: QuTeX is a general app, and most people won't use QSound (his words).
- Open source, like QSound. For students and researchers who find LaTeX and quantum notation painful.
- First real user: Ryan, writing a ~4-page paper on quantum algorithms and music harmony, for now in VS Code with LaTeX Workshop. Typesetting its circuit figures with this app is a goal; the paper won't wait on the app.
- Name: QuTeX (picked 2026-12-05 from the shortlist LaTeQ, Coherent, Superpose, Kettle, QuTeX).

## Phase 0: rules (done 2026-12-05)

Rules gathered from `~/.claude/CLAUDE.md`, cue (`~/Documents/GitHub/claude-progress`) and his other repos, then `CLAUDE.md` written from his answers.

## Phase 1: research (done 2026-12-05)

Research online and in docs, then write `docs/RESEARCH.md`. Keep it short and cite sources.

1. Prior art and why it stalls: LyX, TeXmacs, Overleaf's Visual Editor, Curvenote/MyST, Typst, and anything newer. What did they get right, and where did WYSIWYG-for-LaTeX break down?
2. Quantum typesetting: quantikz vs qcircuit, Qiskit's LaTeX/quantikz export and its limits, and what researchers complain about.
3. App shell: Tauri vs Electron vs native SwiftUI with an embedded web editor. Weigh size, Ryan's skills (React/TypeScript, Swift from cue), Mac feel, and whether it should ever run on Windows or Linux.
4. Editor core: TipTap/ProseMirror, Lexical, or alternatives, for custom blocks and math (KaTeX for display, MathLive for input).
5. Compiling: Tectonic vs a full TeX install, bundling, speed, licenses.
6. Running circuits: a Python/Qiskit sidecar vs a TypeScript simulator for small circuits.

End with a recommended stack, a clear call on WYSIWYG blocks vs code editor with live preview for v0.1, the two or three biggest risks, and anything that changes the plan. STOP.

Also settled in Phase 1, from Phase 0's decisions: the icon set (not SF Symbols), and whether the app itself may go online (Tectonic downloads TeX packages the first time they're used).

## Phase 2: spec and mockups (done 2026-12-05)

1. Write `docs/SPEC.md`: who it's for, the block types and their data model, the LaTeX each block exports, the file format (Ryan wants papers to stay plain `.tex` + `.bib` he can open anywhere, or to be told why not), and a scoped roadmap:
   - v0.1: paragraphs, headings, equations, raw LaTeX block, export to `.tex`, compile to PDF
   - v0.2: circuit block with quantikz export
   - v0.3: citations (BibTeX), figures, simulation and Bloch sphere blocks
   - later: templates (arXiv, IEEE, APS), Git sync, importing existing `.tex`
2. Make 2 or 3 layout options for the main editor window as real mockups at 1470×956 (layout only, placeholder boxes for any graphic), plus a pick. Save them under `screens/`.
3. Finish the "done means" list in `CLAUDE.md` for the chosen stack (added in Phase 0).
4. STOP. Nothing gets built until Ryan picks a layout and approves the spec.

## Phase 3 onward: build

v0.1 is built in small steps once Ryan approves. Each step ends with: tests run, pictures of the app if anything visible changed, `HANDOFF.md` updated, and a STOP.

The spec is `docs/SPEC.md`; the approved pictures are in `screens/phase2/round-2/`, and their code in `mockups/` is meant to be copied in. v0.1's steps, in the order Ryan approved on 2026-12-05:

1. The Tauri 2 app (React and TypeScript), plus reading and writing `.tex` for the v0.1 blocks, with the byte-for-byte test on a folder of sample files. If that test can't pass, v0.1 falls back to the code editor with live preview (`docs/DECISIONS.md`): stop and tell Ryan. Built and committed 2026-12-05 on the branch `v0.1-step-1`; the test passes, so no fallback. Step 2 starts when Ryan says so.
2. The editor in Page: title, abstract, heading, paragraph, equation (KaTeX to show, MathLive to type), list, and raw LaTeX (CodeMirror). Also, from Ryan's paper: the title block draws its fields as the PDF does, and `\paragraph{…}` run-in titles are read into paragraphs (`docs/SPEC.md`). Built and committed 2026-12-05 on the branch `v0.1-step-2`; edits aren't saved until step 3.
3. Saving: autosave, the Save / Don't Save / Cancel dialog when autosave is off, reloading when the file changes on disk. Built 2026-12-05 on the branch `v0.1-step-3`, with the switch in the File menu (his pick). He tried it in the real app; committed.
4. Compiling with the installed TeX, the PDF pane (pdf.js), errors shown on their blocks, then Three panes and the toggle. Built 2026-12-05 on the branch `v0.1-step-4`: errors as a red outline round the block, and Three panes' Selected block tab showing the block's LaTeX, read-only (his picks). He tried it in the real app; committed.
5. The home screen, the Paper and Homework templates, Open and Recent, and the Document panel for the preamble. Beside it, Settings' "Layout for documents" (by document, always Page, always Three panes; his pick of 2026-12-05). Built 2026-12-05 on the branch `v0.1-step-5`: the Document panel as a column on the window's right, the wordmark on the home screen, Autosave also in Settings (his picks). He tried it in the real app; committed, with Settings also reachable from a gear on the home screen and the sidebar's foot (his ask). All five v0.1 steps are done, merged into `main` and pushed to GitHub (2026-12-05).

v0.2, circuits, began with round 1 of the circuit editor's mockups (`screens/v0.2-circuit-1/`): he picked look C, docked along the window's foot. Its steps, in the order Ryan approved on 2026-12-05, each on a branch off `main`:

1. Circuits in the `.tex`: reading OpenQASM (QSound's export included, with its `mcx` definition), the `quantikz2` writer with the `adjustbox` that shrinks a wide circuit, reading a circuit figure back and the hand-edit check, with byte-for-byte tests and every written figure compiled by latexmk. Built and committed 2026-12-05 on the branch `v0.2-step-1` (`src/circuit/`, `src/latex/circuit.ts`); until step 2 the editor shows a circuit as the raw LaTeX it was read from. Step 2 starts when Ryan says so.
2. The circuit block in the editor: its picture compiled on its own and kept, Selected block's caption, label, placement, Full width, OpenQASM and LaTeX, the Circuit button and insert list, copy as quantikz, save as `.tex` figure, paste OpenQASM. Built 2026-12-05 on the branch `v0.2-step-2` (made from `v0.2-step-1`), not committed: in Page the caption is typed under the picture and the settings open from the block's toolbar; `scripts/circuit-check.ts` (`npm run test:circuit`) checks it in WebKit. Step 3 starts when Ryan says so.
3. The circuit editor from round 1's look C, with its keyboard check. Built and committed 2026-12-06 on the branch `v0.2-step-3` (made from `v0.2-step-2`), tried in the real app by script: docked at the window's foot in Page and Three panes, opened from Edit circuit, a double click on the picture or a new circuit (his pick), following the circuit selected (his pick); its changes are steps of the document's undo, and an edited circuit's OpenQASM is written fresh (`src/circuit/write.ts`). `scripts/circuit-editor-check.ts` (`npm run test:circuit-editor`) checks it in WebKit; `scripts/keyboard-check.ts` covers its keys. Step 4 starts when Ryan says so.
4. The notation helpers: `|psi>` to `\ket{\psi}`, and the insert list of common states and gates. Built and committed 2026-12-06 on the branch `v0.2-step-4` (made from `v0.2-step-3`): typing `|psi>`, `<psi|` and `<a|b>` in text and in math (`src/editor/notation.ts`), the toolbar's |ψ⟩ menu with Ket, Bra, eight states and five gates (his pick: a menu; a pick puts in the definition, or with his Settings switch the symbol alone), and the toolbar's second step for a window it doesn't fit. `scripts/notation-check.ts` (`npm run test:notation`) checks it in WebKit; `scripts/keyboard-check.ts` covers the menu's keys. v0.2 is done; it goes into `main` once Ryan has used it.

After v0.2, narrow windows (his ask after step 4): round 1 of pictures (`screens/narrow-1/`), then his picks of 2026-12-06 built on the branch `narrow-windows` (made from `v0.2-step-4`): the toolbar's second row, the page narrowed to fit, Three panes starting with the sidebar hidden under 1000 wide, and punctuation kept with inline math. `scripts/narrow-check.ts` (`npm run test:narrow`) checks it in WebKit.

v0.3, the rest of a paper, began with round 1 of pictures of all of it (`screens/v0.3-round-1/`, his picks in `docs/DECISIONS.md`). Its steps, in the order Ryan approved on 2026-12-06:

1. The simulator and histograms in the `.tex`, checked against Qiskit Aer. Built and committed 2026-12-06 on the branch `v0.3-step-1` (made from `main` at 98da3ee): the TypeScript simulator (`src/sim/`), checked against Qiskit 2.2.1 and Aer 0.17.2 (`scripts/sim/make_reference.py` writes `tests/fixtures/sim/reference.json`; `tests/sim.test.ts`), and the histogram figure's writer, reader and hand-edit check (`src/latex/histogram.ts`). Until step 2 the editor shows a histogram as the raw LaTeX it was read from. Step 2 starts when Ryan says so.
2. Run and the histogram block: Run on the circuit's toolbar, the block with its settings, the circuit editor's Outcomes column, "out of date" when the circuit changes. Built and committed 2026-12-06 on the branch `v0.3-step-2` (made from `v0.3-step-1`); he tried it in the real app: the simulator in a Web Worker (`src/sim/client.ts`, `worker.ts`, `job.ts`), Run, Run again and the settings (`src/editor/histograms.ts`), the block (`src/editor/views/HistogramView.tsx`), its fields and the out-of-date note (`src/view/HistogramFields.tsx`), the Three panes pane (`src/view/HistogramInspector.tsx`) and the Outcomes column (`src/view/OutcomesColumn.tsx`). `tests/histogram-commands.test.ts` checks the commands; `scripts/histogram-check.ts` (`npm run test:histogram`) checks it in WebKit. Step 3 starts when Ryan says so.
3. Image figures. Built and committed 2026-12-06 on the branch `v0.3-step-3` (made from `v0.3-step-2`); he tried it in the real app: the figure read and written (`src/latex/image.ts`), its files found, copied and converted by the back end (`src-tauri/src/images.rs`; `scripts/dev-images.ts` for the checks), putting images in by the Figure button, a drop from Finder and ⌘V (`src/editor/images.ts`, `src/view/Window.tsx`), the block (`src/editor/views/ImageView.tsx`, `ImagePicture.tsx`), its fields (`src/view/ImageFields.tsx`) and the Three panes pane (`src/view/ImageInspector.tsx`). `tests/image.test.ts` checks the reading and writing; `scripts/image-check.ts` (`npm run test:image`) checks it in WebKit. Step 4 starts when Ryan says so.
4. Bloch spheres and pasting Qiskit code (the user's Python). Built and committed 2026-12-07 on the branch `v0.3-step-4` (made from `v0.3-step-3`; his word), tried in the real app by script: the marked figure read and written (`src/latex/bloch.ts`), a state typed as a ket (`src/bloch/state.ts`) or taken from a circuit's qubit after some of its gates (`src/sim/bloch.ts`, checked against Qiskit's partial trace), the sphere drawn by Qiskit's `plot_bloch_vector` in the user's own Python (`src-tauri/python/bloch.py`; finding, checking and running Python in `src-tauri/src/python.rs`, `scripts/dev-python.ts` for the checks, `src/file/python.ts` on the page), the block (`src/editor/views/BlochView.tsx`, `blochDrawing.ts`), its panel and the changed-circuit note (`src/view/BlochFields.tsx`, `src/editor/bloch.ts`), the Three panes pane (`src/view/BlochInspector.tsx`), the Figure menu and Circuit's chevron with From Qiskit code… and From OpenQASM… (`src/view/InsertMenus.tsx`), Qiskit code run for its circuits (`src-tauri/python/qiskit_code.py`, `src/circuit/qiskit.ts`), ⌘V of Qiskit code asking first (`src/view/Window.tsx`), and Settings' Python group. A drawn sphere's file makes the document compile again at once (`filesChanged` in `src/compile/compiler.ts`). `tests/bloch.test.ts` checks the reading, writing and vectors; `scripts/bloch-check.ts` (`npm run test:bloch`) checks it in WebKit with the real Qiskit. Step 5 starts when Ryan says so.
5. Citations. With it, the numbers of theorem-like environments for `\ref`, and a label after an equation, counted as LaTeX does (his pick of 2026-12-06; `HANDOFF.md`, open threads). Built 2026-12-07 on the branch `v0.3-step-5` (made from `v0.3-step-4`), committed (db14320), then his answers built on it: a key renamed renames the document's cites, and `\cite[note]{}`, natbib's `\citep` and `\citet`, `\nocite` and two `.bib` files are read and shown (`src/latex/cites.ts`; fixtures `natbib-*.tex` and `cite-notes.tex`, `tests/cites.test.ts`). The `.bib` and `.bbl` read and changed (`src/latex/bib.ts`), the References block's two forms read and written (`src/latex/references.ts`), the numbers (`src/latex/numbering.ts`, theorem-like environments and labels after an environment), the `.bib` on disk (`src/file/bib.ts`, `src/view/useBib.ts`), the block (`src/editor/views/ReferencesView.tsx`, `src/view/BibText.tsx`), the panel (`src/view/ReferencesPanel.tsx`), the cite picker and Cite button (`src/view/CitePicker.tsx`), Three panes' pane (`src/view/ReferencesInspector.tsx`), citing and putting the block in (`src/editor/references.ts`), the chips' numbers (`numbersPlugin` in `src/editor/plugins.ts`). Round 1's looks (`src/looks/v03/`) are gone. `tests/references.test.ts` and `tests/cite-editor.test.ts` check the reading, writing and numbers; `scripts/cite-check.ts` (`npm run test:cite`) checks it in WebKit with BibTeX. With it, v0.3 is merged into `main` and pushed (his answer of 2026-12-07).

v0.4 makes QuTeX ready for people other than Ryan. Its steps, in the order Ryan approved on 2026-12-07, each on a branch off `main` and each with pictures first for anything new to look at:

1. Citations finished: a popup on a cite chip to change its note or switch between `\cite`, `\citep` and `\citet`; natbib's other commands (`\citeauthor`, `\citeyear`, `\citealt`, `\citet*`, `\citep*`) and classes that load natbib themselves, such as REVTeX, read and shown; and another try at macOS's Writing Tools button, in the editor.
   Status (2026-12-07): on `v0.4-step-1`. Round 1 committed (6c40772): natbib's other commands, REVTeX 4.2 and 4.1 and elsarticle read and shown, and a selected block leaving no text selected, so Writing Tools put no button over it (checked in the real app). His picks built and committed after it: the popup as a card for everyone, Use natbib, and no heading over REVTeX APS lists. Merged into `main` and pushed (2026-12-07). Done.
2. A bundled Tectonic, so someone without TeX can use the app (decision of 2026-12-05: the app goes online only for its first download of TeX files, with a note the first time).
   Status (2026-12-07): built on `v0.4-step-2` with his picks of 2026-12-07 (`docs/DECISIONS.md`), not committed. Tectonic 0.17.0 inside the app (`src-tauri/src/tectonic.rs`, `scripts/tectonic.ts`), Settings' "TeX, for the PDF", the states while it fetches (`src/compile/tectonic.ts`, `status.ts`), quantikz2 and the prefetch list shipped (`src-tauri/tex/`), credits (`docs/CREDITS.md`). Pictures: `screens/v0.4-step-2/index.html`. Tried in the real app (release build, 65.9 MiB). Committed (8f91b3e, his yes). Then his ask: two downloads, with and without Tectonic (`npm run apps`; 25.8 and 5.9 MiB zipped), built and tried in the real app; his picks after it ("Downloading…", the downloads' names, GitHub releases) built and committed (82598b1). He looked: "looks good" (2026-12-07). Merged into `main` and pushed (his yes). Done.
3. Templates for arXiv, IEEE and APS papers on the home screen.
   Status (2026-12-07): round 1 on `v0.4-step-3`, not committed: the three templates (`tests/fixtures/template-arxiv.tex`, `template-ieee.tex`, `template-aps.tex`), five tiles in two looks, pictures in `screens/v0.4-step-3-round-1/`. IEEE's and APS's front matter sits after `\begin{document}`, which the editor doesn't read yet; stopped to re-plan with Ryan.
   Re-planned with him the same day (`docs/DECISIONS.md`): the editor reads the title and authors after `\begin{document}`, with an Authors list in the Document panel and each class's headings and `\ref` numbers; IEEE's conference or journal and APS's reprint or preprint are the person's choice. Round 2 (2026-12-08) built that behind two looks to pick from, pictures in `screens/v0.4-step-3-round-2/`; not committed. He took my five picks the same day; round 3 (2026-12-08) built them: Authors look A, the layout choice in the panel only, IEEE's journal form for the authors when Journal is picked, a "no number" tag for PRL's empty `\ref`, and one author as one field. Pictures in `screens/v0.4-step-3-round-3/`; not committed.
4. A window for each document (⌘N opens a new window; until now it shows the home screen in the same window).

## Ryan's notes on running the sessions

- Each later session starts with: "Read CLAUDE.md and HANDOFF.md, tell me where we left off, then continue with the next phase."
- He runs `/clear` between phases to keep sessions short. `HANDOFF.md` carries the context forward.
- An app icon or splash screen is a Blender job (or his own design), not code.
