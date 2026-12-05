# Handoff

Each Claude Code session writes this for the next one. `CLAUDE.md` says when and how to update it. Keep the sections below current, and add a new entry at the top of the session log.

## State right now (2026-12-05)

- Phases 0 to 2 are done (decisions in `docs/DECISIONS.md`, spec in `docs/SPEC.md`, approved mockup code in `mockups/`).
- The app is called QuTeX (`docs/DECISIONS.md`). Code, package names and the app id (`io.github.rryann0.qutex`) use `qutex`. The GitHub repo is `rryann0/QuTeX` (he renamed it) and the folder `~/Documents/GitHub/QuTeX` (renamed at the end of the 2026-12-05 session; open VS Code there). The remote points at the new address.
- v0.1 step 1 is built and committed: the Tauri app at the repo root (`src/`, `src-tauri/`), the `.tex` reader and writer (`src/latex/`), tests (`tests/`, fixtures in `tests/fixtures/`), scripts (`scripts/`). The window shows a document read into blocks, read-only, in the approved Page look; File > Open… (⌘O) opens any `.tex`. Pictures, including the real window: `screens/v0.1-step-1/index.html`.
- The byte-for-byte test passes on the 16 fixtures, on all 12,337 UTF-8 `.tex` files in TeX Live's documentation and on his own paper, so v0.1 stays the block editor (no fallback).
- Logo and app icon are placed (his picks of 2026-12-05: icon option 1, wordmark A). Masters in `docs/brand/`, the icon files in `src-tauri/icons/`, all rebuilt by `node scripts/brand/build.ts`. Pictures, including the real Dock: `screens/brand-round-1/index.html`. Next: step 2 (the editor in Page) when he says so.
- Git: branch `v0.1-step-1` off `phase-2-spec`: step 1, then his picks, the rename and the logo and icon, committed. Nothing pushed; `main` untouched.

## How Ryan works

Carried over from cue's `HANDOFF.md` (claude-progress), where these were learned, plus what this project has shown.

- He answers a numbered list in one message, by number. Often he takes the pick ("ill take your pick"), sometimes with a twist or his own idea (2026-12-05: "anything that is not SF Symbols"; "yes carry both over" plus a Wikipedia page to follow). Build what he said.
- He sees only the last message of a turn, so every answer and question goes there.
- He answers the question dialog too, and may tuck a new ask into a free-text answer (2026-12-05: "also, there is some version of a home screen right?"). Treat it as part of the step.
- His messages are short and lowercase, often with a screenshot of what went wrong. Read the screenshot closely.
- Anything visual is shown before it's built, even when he says "just make it": in cue, a look built straight in from guesses was "even worse". Expect rounds. His reactions are blunt and exact, and they're the brief for the next round.
- A live demo settles what a picture can't. In cue he picked a waveform's timing by watching a page that played each option.
- When something is ambiguous he wants to be asked, not to have it guessed quietly.
- He reports symptoms, not causes. Ask, then find each one's cause before fixing. What he did just before a fault went away may not be what fixed it.
- Read his test results word by word, and quote his words back when a result decides what gets built.
- Approval comes whole ("i approve all of them", "go ahead"): build all of what he approved for that step at once.
- Fewer steps and less waiting win.
- Nothing gets taken away unless he says so. When he says he doesn't use something, take it out whole.
- He adds small asks mid-build. Take them into the same step.
- Asked for ideas, he wants some that are new, not only extensions of what exists. He'd rather an idea is built only once Claude knows what he means and judges it good.
- Unfamiliar words need saying plainly, as what he'll see and what it changes.
- He tests things himself and reports back. Give him exact steps.
- He's a student, often works late at night, and keeps VS Code on a second screen.

## What helps

- His screen is 1470×956 points. Pictures: Playwright's WebKit at that size. Playwright is in `~/Documents/GitHub/personal-webs/node_modules` (checked 2026-12-05).
- TeX: TeX Live 2026 is installed (`/Library/TeX/texbin`: pdflatex, lualatex, latexmk, biber, bibtex), with `quantikz.sty` and `qcircuit.sty`. Tectonic and Typst are not installed (checked 2026-12-05).
- Python: conda in `~/anaconda3`. Its `qiskit_jupyter` environment has Qiskit 2.2.1 and Qiskit Aer 0.17.2 on Python 3.10.4 (checked 2026-12-05). The system `python3` is also 3.10.4.
- Node v25.1.0 through nvm (checked 2026-12-05). Homebrew is the Apple-chip one in `/opt/homebrew`; `gh` is signed in as rryann0.
- macOS 27.2.1 and Xcode 27.2 (checked 2026-12-05). After a macOS update Xcode may want its license accepted again (`sudo xcodebuild -license accept`), which only Ryan can run.
- This shell has no sudo. A step that needs an admin can put macOS's own password box up: `osascript -e 'do shell script "…" with prompt "…" with administrator privileges'`, run in the background. Say in the reply what the box is for.
- Blender 4.5.15 LTS is at `/Applications/Blender.app` but not on the PATH: run `/Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/<name>.py -- <args>`. QSound's `scripts/make_logo.py` renders its logo this way.
- A Mac app under test: every build that runs lands on macOS's list of apps for its bundle id, and macOS may open any of them. Take scratch builds off the list with `lsregister -u`. Anything run from VS Code's terminal counts as VS Code in macOS privacy prompts.
- Helpers: worktrees start from HEAD without uncommitted work, so hand them a `git diff HEAD --binary` to apply first. A sleeping Mac stalls them, so a long run wants the lid open. A workflow stopped by the usage limit can be resumed with its run id once the limit resets.
- Committing on `main` from this shell: Claude Code's auto mode refuses it without his word. Branch first anyway.
- Commits here use his GitHub noreply address (git config). GitHub's own initial commit carries a personal address; he chose to leave it (docs/DECISIONS.md).
- Fetching pages: tug.org and npmjs.com refuse the web-fetch helper (HTTP 403), and quantinuum.com's docs come back without their body. Use the search results' text or another copy (jsDelivr for npm READMEs). Auto mode refused `curl` with a browser user agent (2026-12-05).
- Compile times for pdfLaTeX on this Mac (M4) are in `docs/RESEARCH.md`, section 2. Phase 2 added: the sample page 0.51 s per pass, the 2-qubit circuit as `standalone` 0.50 to 0.53 s, a page with one pgfplots histogram 0.42 to 0.47 s (pgfplots 1.18.2).
- Rust 1.100.0 with cargo (rustup 1.29.3) and Xcode 27.2 work with Tauri. Clippy was missing from the stable toolchain and was added on 2026-12-05 (`rustup component add clippy`).
- Mockups: `mockups/` runs on Vite at port 5191 (`npm run dev`, then `?layout=a|b|c|c-pdf`). `node scripts/shoot.mjs` starts its own Vite server, takes the pictures in Playwright's WebKit (the engine Tauri uses on a Mac) at 1470×956 @2x into `screens/phase2/`, and stops the server. Library notes: pdf.js 6 wants `getDocument({ url })`, not a bare string; `npm i typescript` now gives TypeScript 7 (the Go one), whose `tsc --noEmit` works as before; Node 25 runs `.ts` scripts directly.
- Ghostscript (`gs`, in `/usr/local/bin`) turns a PDF page into a PNG for a quick look: `gs -q -dNOPAUSE -dBATCH -sDEVICE=png16m -r110 -dTextAlphaBits=4 -dGraphicsAlphaBits=4 -sOutputFile=out.png in.pdf`.
- VS Code has Screen Recording permission (he granted it 2026-12-05), so `screencapture` works from this shell. Take only the app's own window (`-l <window number>`), never the whole screen. The quantikz manual's source is at `$(kpsewhich -var-value TEXMFDIST)/doc/latex/quantikz/quantikz.tex`, easy to grep. There's no `pdftotext` here.
- pytket isn't installed. Phase 1 used a throwaway venv in the session scratchpad to check its output.
- Related repos, read only as needed: `qsound` (Flask and Qiskit Aer, exports circuits as OpenQASM 2, MIT), `bloch-sphere-sim` (plain JavaScript with three.js 0.160; reuse its state math only), `personal-webs` (where the asset table and decision log formats came from). `oyl` is for ideas only.

- The app's checks, from the repo root: `npm test` (Vitest, 93 tests, under 1 s), `npm run typecheck`, `npm run lint`, `npm run test:tex` (latexmk on every fixture, saved unchanged and written fresh, about 20 s), `npm run test:corpus` (TeX Live's 12,997 documentation `.tex` files, about 9 s), `npm run test:keyboard`, `npm run test:csp` (the built page under the app's security policy in WebKit), `npm run shoot -- <folder>` (pictures into `screens/<folder>/`). Rust: `cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings`. `npm run roundtrip -- file.tex` reports how any file reads; it never writes.
- `npx tauri build` makes `src-tauri/target/release/bundle/macos/QuTeX.app` (11.4 MiB; 15 to 45 s after the first build). The app id is `io.github.rryann0.qutex`.
- Starting the built app: run its binary (`…/QuTeX.app/Contents/MacOS/qutex`) in the background, list it with `ps`, then `kill` that exact ID in a separate command (auto mode refuses a kill whose ID is looked up in the same command). Launching puts it on macOS's app list; take it off with `lsregister -u` on the `.app`. The window's number comes from `CGWindowListCopyWindowInfo` through `osascript -l JavaScript` (the array needs `CFArrayGetCount` and `ObjC.castRefToObject`; `deepUnwrap` on the whole list fails). Then `screencapture -x -o -l <number> screens/<folder>/real-window.png`: 1280×821 pixels on his second screen, double that on the laptop's.
- His paper is in `assets-inbox/paper.tex` (2026-12-05). Its `\thanks` holds his email, so never copy its text into the repo, a commit or a report; report counts and command names only.
- TypeScript in the app is 6.0.3, not 7: typescript-eslint 8.74 takes TypeScript below 6.1 (or a 7.1 beta). The mockups keep TypeScript 7.
- Playwright 1.64.1 is a dev dependency of the app and uses the WebKit already in `~/Library/Caches/ms-playwright`. A focus ring drawn outside an element that fills the window can't be seen; `npm run test:keyboard` checks that each ring falls inside the window.
- pdfLaTeX's default fonts print a bare `<`, `>` and `|` in text as ¡, ¿ and — (checked 2026-12-05); the writer escapes them. braket's `\ket` works only in math (in text: "Missing $ inserted").
- Literal no-break spaces can slip into source files when written through tools; `grep -rn $'\xc2\xa0' src tests scripts` finds them. Write `\u00a0` instead.
- Logo and icon: `node scripts/brand/build.ts` rebuilds everything (about 1 min). Its parts: `scripts/brand/typeset.ts` typesets the pieces (latex, then dvisvgm 3.6 with `--no-fonts=1`, so glyphs are plain paths Blender's SVG import reads), and `scripts/brand/icon.py` renders an icon in Blender, 10 to 20 s on the Mac's GPU (`--full-bleed` for the macOS `.icns`, `--no-shadow`). Lighting is set so the tile shows exactly its colour (#2563EB renders as 37, 99, 235); Blender's specular reflection lightened it until turned off. WebKit doesn't draw 16-bit PNGs, so renders are 8-bit. Latin Modern is under the GUST Font License (`$(kpsewhich -var-value TEXMFDIST)/doc/fonts/lm/`).
- macOS 27 puts an app icon that arrives already rounded, with transparent margins, on a gray plate at about two-thirds size, with or without a shadow; a full-bleed square is rounded by macOS and shown at full size (checked 2026-12-05). To see what macOS draws: `osascript -l JavaScript` with `$.NSWorkspace.sharedWorkspace.iconForFile(path).TIFFRepresentation.writeToFileAtomically(out, true)`, then `sips -s format png`. The Dock is a window of its own (owner "Dock") that `screencapture -l` can take; crop to the app's icon, as the rest is his other apps.
- Auto mode refuses `rm -rf` on a path built from a shell variable (it could expand to `/`). Write literal absolute paths.
- The shell is zsh: an unquoted `$var` holding several words is not split into arguments, so loops over argument strings fail silently. Write each command out.

## Open threads

- Asked 2026-12-05, waiting for his answer (my pick in brackets): macOS 15 and earlier don't round app icons, so the full-bleed `.icns` shows there as a square with sharp corners [leave it until someone on an older macOS tries the app; then try an Icon Composer `.icon` in an asset catalog with the rounded `.icns` kept for older systems, which reports say current Xcode may not honour].
- Step 2 also does two things from his paper (decided 2026-12-05, in `docs/SPEC.md`): the title block draws its fields as the PDF does, and `\paragraph{…}` run-in titles are read into paragraphs. Theorems and proofs stay raw until a theorem block after v0.1.
- His paper read by step 1: byte for byte the same; 34 raw, 23 paragraph, 9 heading, 2 equation, 1 title block. Raw because of: 6 `\paragraph`, 12 theorem-like environments, 5 text paragraphs (`\dots`, `\ss`, `\textsuperscript`, `\textdagger`, `\todo`), 2 tables, 2 `figure*`, 2 `\vspace`, and one each of `\twocolumn[`, `onecolabstract`, `description`, `thebibliography`, `\ifdraftmarks`. His screen recording showed ⌘O, the file dialog and the window title working in the real app.
- In TeX Live's manuals the commands that most often keep a text paragraph raw are `\texttt`, `\verb`, `\TeX`, `\LaTeX`, `\footnote` and `\url`. Manuals use far more macros than papers or homework, so this says little about Ryan's files; `npm run roundtrip` on his own files would.
- The wordmark isn't on any screen yet: the home screen (step 5), the About box and the README use it when they're built.
- Lucide and KaTeX's fonts need a credit in the README when the README is written (rows in `docs/ASSETS.md`).
- The circuit editing grid gets its own mockup round at the start of v0.2.
- Sample content for mockups is a generic Grover's search page and a generic linear algebra homework, unless Ryan puts his own text in `assets-inbox/`.

## Session log

### 2026-12-05: logo and icon placed

He picked icon 1 (asked again with the question dialog, as he'd written "A" for a numbered list) and wordmark A, and said yes to committing. Logged three decisions. Wrote `scripts/brand/build.ts` and placed the icon; removed the placeholder icon script. macOS 27 showed the icon on a gray plate at two-thirds size; tested a version without the shadow (still on the plate) and a full-bleed one (rounded by macOS, full size), so the `.icns` is now full-bleed and the rounded render stays for the README, `.ico` and PNGs. Checked with macOS's own icon drawing and a picture of the real Dock. Type check, lint, 93 tests and clippy pass; the app builds and starts; builds taken off the app list, including a stale entry under the old folder name. Committed on `v0.1-step-1`.

### 2026-12-05: names, picks 1 to 4, logo and icon round 1

He said to rename the repo and folder to QuTeX (he had already renamed the GitHub repo), took my picks for 1 to 4, and asked for a logo and an app icon. Deleted the old app id's leftovers in `~/Library`; logged six decision lines; wrote the title-block and `\paragraph` rules into `docs/SPEC.md`, the theorem block into its roadmap and both into step 2 of `docs/PLAN.md`. Pointed the git remote at `rryann0/QuTeX` (`git ls-remote` answers) and changed the repo URL in `Cargo.toml` and the folder path in the mockups' home screen. Made `scripts/brand/`: TeX typesets the wordmark (`Qu\TeX`) and kets, Blender renders icon tiles on Apple's grid. Rendered eight icons and kept four (dropped TeX's 5 pt designs, which ran into the tile's edges, and the upright Q, which looked less like math), fixed blank pictures (16-bit PNGs) and a hard shadow edge, looked at every picture at 128 to 16 px on light and dark. Type check, lint and 93 tests pass. Renamed the folder last; tests pass from the new path (93 Vitest, 6 cargo).

### 2026-12-05: v0.1, step 1 answers and the name

He said yes to committing, sent a screen recording and his paper (`assets-inbox/`), gave VS Code Screen Recording permission, asked to pick the name now and took my pick for the window size. Watched the recording: ⌘O opened his paper in the real app; the title block showed his title and author as raw LaTeX. Ran `npm run roundtrip` on his paper: byte for byte the same. Took a picture of the real window. Searched the five names for clashes (LaTeQ none; QuTeX two small unrelated code projects; SuperPose a protein tool; Pentaho Kettle; Coherent Corp.) and asked with the question dialog: he picked QuTeX. Renamed the app, the window, the app id, the packages and the mockups' home screen; logged three decisions. Reran every check under the new name: 93 Vitest tests, 6 cargo tests, clippy, tsc and ESLint clean, 30 latexmk compiles, 12,337 of 12,337 TeX Live files byte for byte, keyboard and security-policy checks. Rebuilt as `QuTeX.app`, took the window picture again, took both builds off macOS's app list. Committed step 1 on `v0.1-step-1`.

### 2026-12-05: v0.1, step 1

He asked to continue with the next phase. Branched `v0.1-step-1` off `phase-2-spec`. Built the Tauri 2 app at the repo root: React and TypeScript in `src/`, a thin Rust back end in `src-tauri/` (strict UTF-8 reading, saving through a temporary file, File > Open… in the standard menus), a plain gray placeholder icon instead of Tauri's logo. Wrote the reader and writer in `src/latex/` to the spec's rules, plus numbering and preamble fields for display. The window shows the approved Page sheet read-only. 16 fixtures in `tests/fixtures/` (the app's own output, hand-written files, CRLF, mixed line endings, a byte order mark, no final newline, a fragment, a broken file). Checked: 93 Vitest tests; byte for byte on all 12,337 UTF-8 files of TeX Live's documentation; 30 compiles with latexmk; 6 cargo tests, clippy, tsc and ESLint clean; the release app built and started; keyboard and security-policy checks in WebKit. Looked at five pictures and fixed two faults (an align row numbered by KaTeX on its own; a focus ring drawn outside the window), then a writer bug found while checking (bare `< > |` print as ¡ ¿ —). Clarified the spec's reading rules to match. Nothing committed.

### 2026-12-05: Phase 2 closed

He approved round 2 and took my pick for v0.1's build order (five steps). Logged both, marked Phase 2 done and wrote the steps into `docs/PLAN.md`, checked that Rust and Xcode are ready for Tauri, committed on `phase-2-spec`. Stopped before Phase 3, as the rules ask.

### 2026-12-05: Phase 2, round 2

He answered round 1: A and C behind a toggle or a smart setting; approve the spec, and asked whether autosave is possible (if not, a close dialog); yes to title and abstract in v0.1, pdf.js and committing; my picks for ket helpers (v0.2) and pgfplots; and a note that he'll use the app for most LaTeX, homework included, so not to overinvest in the quantum path. Asked him three things with the question dialog: he chose layout by document, lists in v0.1, and Paper or Homework templates, and asked whether there is a home screen (there wasn't). Logged 11 decision lines, committed Phases 0 to 2 on `phase-2-spec`. Built round 2 in `mockups/`: a homework sample (compiles to 1 page, 0.24 to 0.28 s per pass), a list block with its toolbar, the Page/Panes toggle, a home screen whose template tiles show the real compiled templates; dropped layout B from the mockup code. Looked at all five pictures and fixed the canvas wait in the picture script, unreadable template previews, crops cutting the left edge and a wrong compile time (0.4 s, measured 0.3 s). Folded his answers into `docs/SPEC.md` (two layouts, home screen, autosave, files named after the document, list block, templates, roadmap). Type check passes; no tests yet. Committed round 2.

### 2026-12-05: Phase 2, spec and mockups

He said "begin Phase 2". Made `mockups/`, a Vite and React project with the stack's real libraries (installed: react 19.3.1, katex 0.19.1, lucide-react 1.88.0, pdfjs-dist 6.5.438, CodeMirror 6, vite 8.4.1, typescript 7.0.2). Wrote the sample Grover page as blocks in `mockups/src/sample.ts`, with each block's LaTeX; the generated `.tex` compiles with pdfLaTeX, and Qiskit Aer ran its circuit to `11` in 1000 of 1000 shots. Built three layouts (A page, B side by side, C three panes, plus C with its PDF tab), took pictures in WebKit at 1470×956, looked at each and fixed three faults (block toolbar covering the block above, a stretched caption field, the PDF pane running over the status bar). Tried a pgfplots histogram for real. Wrote `docs/SPEC.md` (file format and read-back, each block's data and LaTeX, compiling, roadmap), finished "done means" in `CLAUDE.md`, added five rows to `docs/ASSETS.md`. Type check passes; there are no tests yet (mockups only). Stopped with seven questions; my picks: B, approve the spec, title and abstract in v0.1, ket helpers in v0.2, pgfplots, pdf.js, commit on a branch.

### 2026-12-05: Phase 1, research

He asked for where we left off and the next phase. Researched the six topics with web searches and three fetch helpers that opened each cited page (two pages on tug.org and one on quantinuum.com couldn't be opened by them; those claims rest on search-result text, and pytket's was checked locally). Checked on this Mac: Qiskit 2.2.1's LaTeX export is qcircuit; pytket 2.18.5 writes old-style quantikz; pdfLaTeX times for an article, small and large quantikz circuits; disk sizes of TeX Live and the Qiskit stack; package versions from npm and Homebrew. Found that OpenAI's Prism shuts down on 2027-01-01. Wrote `docs/RESEARCH.md` and stopped with six questions. He answered by number and took every pick ("ill take your picks" for 6). Logged eight decision lines and marked Phase 1 done in `docs/PLAN.md`. Nothing committed. Next: Phase 2.

### 2026-12-05: Phase 0, the rules

He pasted his brief for the project (now `docs/PLAN.md`) and asked for Phase 0: learn his rules from what's on this Mac, draft this repo's `CLAUDE.md` with each rule's source, list the doubtful ones, and stop. Read `~/.claude/CLAUDE.md`, cue's `CLAUDE.md` and the "how Ryan works" and "what helps" sections of its `HANDOFF.md`, personal-webs' `CLAUDE.md` and its asset and decision lists, and the qsound and south-hygieia READMEs. bloch-sphere-sim has no notes. Sorted cue's rules into general and cue-only, drafted `CLAUDE.md`, and listed twelve doubtful rules with picks.

His answers: no lowercase interface text (1); the circuit grid is interface (2); my picks for Bloch spheres, outside services, decisions, screenshots, sample content and the initial commit (3, 5, 6, 7, 10, 12); any icon set but SF Symbols (4); personal-webs' wording and looks rules carried over, plus Wikipedia's "Signs of AI writing" (8); keyboard and visible focus yes, reduced motion no (9); no AI disclosure (11).

Read the Wikipedia page through a fetch helper. Its later sections (Style, the historical indicators) came back partly as the helper's summary, not the page's text. Folded its patterns into `CLAUDE.md`'s writing rules. Checked the Mac's tools for "what helps". Wrote `CLAUDE.md`, `HANDOFF.md`, `docs/PLAN.md`, `docs/DECISIONS.md`, `docs/ASSETS.md` and `.gitignore`, and made an empty `assets-inbox/`. Nothing committed. Next: Phase 1.
