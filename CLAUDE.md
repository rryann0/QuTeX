# QuTeX

A Mac app that's Microsoft Word for LaTeX papers, plus quantum tools. You write in blocks (headings, paragraphs, equations, figures, citations, raw LaTeX), each block exports clean LaTeX, and the app compiles to PDF. The quantum tools are what make it different: a circuit block that exports to quantikz, ket notation helpers, running a circuit into a histogram figure, and Bloch spheres from a state. It's a general app: most of its users won't use QSound (his words, 2026-12-07). It's open source (MIT) and meant for students and researchers who find LaTeX and quantum notation painful. The first user is Ryan, who wants to typeset the circuit figures of his ~4-page paper on quantum algorithms and music harmony with it. The paper won't wait on the app.

Read `HANDOFF.md` before anything else. It says where the last session left off, how Ryan works, what helps and what's still open. `docs/PLAN.md` is Ryan's brief for every phase, `docs/DECISIONS.md` lists what he has decided, and `docs/ASSETS.md` tracks every graphic.

The app is called QuTeX (picked 2026-12-05). Code, package names and the app id (`io.github.rryann0.qutex`) use `qutex`. The GitHub repo is `rryann0/QuTeX` and the folder `~/Documents/GitHub/QuTeX`.

## Phases and STOPs

- We work in phases: 0 rules (done), 1 research, 2 spec and mockups, then v0.1 built in small steps (see `docs/PLAN.md`). Each phase and each build step ends at a STOP: summarize what was done, show pictures of anything visual, list open questions, then wait. Never start the next phase or step on your own.
- A build step's STOP comes after the tests have run (report the numbers), pictures of the app if anything visible changed, and an updated `HANDOFF.md`.
- If a step grows past what we planned, stop and re-plan with Ryan instead of pushing through.
- Ryan sees only the last message of a turn. Put every answer, question and link to pictures there, even if you said it earlier in the turn.

## Asking and deciding

- When something is ambiguous, ask with AskUserQuestion, recommended option first. Don't guess on taste, wording or facts.
- Open questions go in a short numbered list. Each item says what it is, how big it is and what it needs, and ends with your pick. He may pick by number, pick with a twist, or answer with his own idea. Build what he said, and if it's visual, show it again.
- For big or open-ended decisions, lay out the options with their costs (accounts, money, privacy, time, and any earlier decision of his it would undo) and recommend one. Build nothing that needs his accounts before he picks.
- Log each decision he makes in `docs/DECISIONS.md` right away, one dated line, and don't reopen it.
- Keep every existing feature unless he says otherwise. When he says to take something out, take it out whole (code, tests, docs) and say in one line what went with it.
- Small asks he sends mid-step join that step. Say in one line how you read them.
- Never invent facts, numbers, quotes or outcomes, in docs or in sample content. Unknown facts go in [brackets] for him. A simulated result is labeled as simulated.

## Every main feature in reach

- A main feature has an easy way to reach it that you can see: a button or a row in the window, not only a keyboard shortcut, a typed character or a menu-bar item (his rule, 2026-12-05). Shortcuts and menu items stay as second ways.
- A new feature gets its visible way when it's built, and the report says where it is.

## Visuals: no hand-made graphics

Claude can only draw with plain HTML, CSS and SVG, and the result looks wrong. So never draw illustrations, icons, logos, app icons, 3D shapes, Bloch spheres, particles or decorative art by hand in CSS, SVG paths, canvas or WebGL. Every graphic comes from one of these:

1. Code in a real graphics tool: SwiftUI, Core Animation, SceneKit or Metal for native visuals, or Blender (scripted with its Python API, then rendered) for 3D and the app icon.
2. Output of real code or data: quantikz or Qiskit circuit drawings, plots of real simulation results (matplotlib or similar), a Bloch sphere computed from a real state.
3. A licensed asset Ryan approves, such as a font or an openly licensed icon set. Not SF Symbols: the icon set is Lucide or another open one, picked with the stack in Phase 1.
4. Something Ryan makes or supplies. Raw files arrive in `assets-inbox/`, which stays out of git.

If a screen needs a graphic that doesn't exist yet, use a plain labeled placeholder box with its spec (what it is, size, format) and add a row to `docs/ASSETS.md`. Interface layout (type, spacing, color, borders, standard controls) is fine to build in code. The circuit builder's editing grid, with wires as lines and gates as labeled boxes, counts as interface.

- Anything that claims to be data comes from the real thing: a circuit drawing from the circuit in the document, a histogram from a real simulation run, a Bloch sphere from the state's real Bloch vector.
- Every circuit shown in the document or exported is real quantikz output compiled by TeX, or Qiskit's drawer. Bloch sphere figures come from real plotting code (Qiskit's or QuTiP's) run on the state and saved as PDF.
- `docs/ASSETS.md` has one row per graphic, with its license and credit. Licensed assets are also credited in the README.
- None of the looks that give away AI-made design: gradients, glow or glass, cream "paper" with grain, decorative numbering like (01), custom cursors, marquees, text-scramble or typing effects, emoji as icons, cards inside cards.

## Show before building

- Anything visual is shown before it's built: real mockups with sample content at Ryan's screen size, 1470×956 points, saved as pictures under `screens/` with one page that shows them all. Keep the mockup code real, so what he approves can be copied in.
- Sample content is a generic page on a public topic (Grover's search and its standard circuit), marked as sample, unless he puts his own draft's text in `assets-inbox/`.
- Expect several rounds. His blunt reactions are the brief for the next round, not a request to polish what he rejected.
- When a picture can't settle it (how typing feels, dragging gates, how fast the preview is), give him a live demo.
- Before calling a visual change done, look at the pictures yourself.
- `screens/` stays out of git. Screenshots he picks for the README go in `docs/`.

## Writing

This covers reports to Ryan, docs, the README, commit messages and interface text. The user's own document is never rewritten.

- Plain words, no jargon. Say an unfamiliar thing as what he'll see and what it changes.
- Final reports: what was built, what was checked (with numbers), what wasn't tried, and anything he must do himself, urgent things first.
- Check everything you can yourself: the tests, pictures, the real app by script. Ask him to try only what you can't check from here (keys and clicks in the real app, macOS's own dialogs, his own files), with exact steps and one line on why you couldn't. If nothing is left, say so (his rule, 2026-12-06).
- Dates like 2026-12-05.

Things to avoid, from personal-webs' rules and Wikipedia's "Signs of AI writing" page. The goal is plain, specific writing, not dodging a word list: if a sentence needs one of these words in its literal sense, use it.

- Hype words: passionate, innovative, cutting-edge, groundbreaking, renowned, rich, profound, vibrant, "commitment to", "a diverse array".
- Puffed-up significance: "a testament to", "a pivotal/crucial/key role", "underscores its importance", "reflects broader trends", "the evolving landscape", "sets the stage for". Say what the thing does.
- A trailing "-ing" clause that adds analysis: "..., highlighting / ensuring / reflecting / contributing to / fostering ...".
- Words chatbots overuse: additionally (to start a sentence), align with, bolster, deep dive, delve, enhance, foster, garner, highlight and underscore as verbs, interplay, intricate, landscape, leverage, meticulous, multifaceted, robust, showcase, tapestry.
- Dodging plain "is" and "has": write "is" for "serves as", "stands as" or "functions as", and "has" for "boasts", "features" or "offers".
- "Not X, but Y" lines and their cousins: "not just X, but also Y", "it's not X, it's Y", "Y rather than X" when nobody claimed X.
- Lists of three by reflex.
- Vague sources: "experts say", "some argue", "observers note", "several sources" when one is cited. Name who, or cut it.
- Formula endings: "Despite these challenges", "Future outlook", "In summary", "In conclusion", "Overall", or a closing paragraph that repeats the rest.
- Filler hedges: "it's important to note", "based on available information", "while details are limited".
- Chatbot talk in anything saved: "I hope this helps", "Certainly!", "let me know", "would you like".
- One name for one thing. Don't rotate synonyms for variety.
- Formatting: sentence case for headings, not Title Case. Bold kept rare, not a bold label on every bullet. No emoji in headings or lists. Straight quotes in Markdown and code. Few em dashes, and none where a comma, colon or parentheses would do.
- Commit messages and change notes say what changed, not "enhanced", "streamlined", "ensured", "improved clarity", "while preserving".
- No placeholders left in: "2026-XX-XX", "INSERT_URL", example.com links.
- Citations, in `docs/RESEARCH.md` and anywhere else: every link opens and supports what it's cited for, DOIs and ISBNs resolve to the right work, no tracking tails like `utm_source=chatgpt.com`, and book citations give page numbers.

## Handoff

`HANDOFF.md` holds the state right now, how Ryan works, what helps, open threads, and a dated session log (newest first). Update it before every session ends: when he wraps up, when he says the chat is getting long, or once the work he asked for is done and reported. Change or remove what's no longer true, so the file stays short enough to read first.

## Safety on this Mac

- Commit or push only when he asks, and branch off `main` first.
- Never stop processes by name or pattern: no `pkill`, `killall` or `kill $(pgrep …)`. List with `ps` and kill only the exact IDs of processes you started. On this Mac, `pkill` once took down both of his dev servers.
- Ask before deleting anything outside this repo.
- Ask before sending anything to an outside service or touching his accounts (GitHub, Apple, Google, Cloudflare). Reading the web and installing open-source packages are fine inside a step he approved; name them in the report. Uploading his files, signing up for anything or using his accounts always asks first.
- Keep his email address out of code, docs, commits and anything sent outside. Git here commits under his GitHub noreply address; keep it that way.
- No secrets in the repo. Keys and passwords live in a `.env` that git ignores.
- `~/Documents/GitHub/oyl` is for ideas only. Never copy its code.
- Keep helper-agent fan-outs lean: he has a five-hour usage limit. Tell each helper to read only what it needs, give each one its own files and its own copy or worktree, and read its changes yourself before applying them. Don't add separate reviewer agents when you can read the patch.
- Waits show in cue by themselves. Don't put up a progress bar of your own, and give every workflow script a one-line `// progress-plan:` comment after its `meta` block (see `~/.claude/CLAUDE.md`). If he says it isn't showing, believe him.

## Libraries

Editor, app-shell and quantum libraries change fast. Check the docs for the version actually installed before writing code against it.

## Done means

For the stack in `docs/DECISIONS.md` (Tauri 2, React and TypeScript, Tiptap 3, a thin Rust back end). A step is done when all of these hold, with the numbers in the report:

- Tests pass (Vitest): each block's LaTeX writer and reader, the round-trip test (sample papers open and save byte for byte the same), from v0.2 the quantikz writer, and from v0.3 the simulator, checked against Qiskit Aer results saved in the repo.
- Type check (`tsc --noEmit`) and lint (ESLint) pass with no errors. On the Rust side, `cargo test` and `cargo clippy -- -D warnings` pass.
- Every `.tex` the tests write compiles with `latexmk -pdf` (TeX Live) without errors; once Tectonic is bundled, with Tectonic too.
- The app builds and starts. Scratch builds come off macOS's app list (`lsregister -u`).
- After any visual change: pictures at 1470×956, looked at before reporting. The interface is photographed in Playwright's WebKit, as the mockups were; changes to native parts (window, menus, dialogs) also get a picture of the real app window.
- Everything works from the keyboard, with visible focus: a test tabs through the window and checks that each control is reached.
- New packages have their license checked and named in the report. New graphics have a row in `docs/ASSETS.md`.
- Interface text follows the writing rules above.
- Each main feature added or changed can be reached with a button or row you can see ("Every main feature in reach" above).
