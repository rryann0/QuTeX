# Mockups

Phase 2 mockups of the main window and the home screen. They use the real libraries of the stack (React, KaTeX, CodeMirror 6, pdf.js, Lucide), so a layout Ryan approves can be copied into the app. The pictures and their overview page are in `../screens/phase2/` (not in git).

- `src/sample.ts`: the samples (a page on Grover's search, a linear algebra homework) and the two templates as blocks, in the data model of `docs/SPEC.md`, and the LaTeX each block writes.
- `node scripts/write-sample.ts`, then `scripts/compile-sample.sh`: write the sample `.tex` files and compile them with the installed TeX into `public/sample/`.
- `npm run dev`, then open `http://localhost:5191/?view=home`, `?view=page&doc=homework`, or `?view=panes&doc=grover&tab=block` (`tab=pdf` for the PDF). Round 1's layout B was dropped when Ryan picked A and C.
- `node scripts/shoot.mjs`: takes round 2's pictures at 1470×956 with Playwright's WebKit (Playwright from `~/Documents/GitHub/personal-webs`).

## v0.2: the circuit editor

The circuit block's editor, docked along the window's foot (round 1's look C, Ryan's pick of 2026-12-05; looks A and B were removed). Pictures and their page: `../screens/v0.2-circuit-1/` (not in git).

- `src/circuit/model.ts`: the circuit (OpenQASM 2 gates), where each gate goes (first column where its wires are free), and the OpenQASM and quantikz it writes. Its quantikz for the sample matches `docs/SPEC.md` byte for byte. Plain functions, meant to be copied into the app.
- `src/circuit/state.tsx`, `parts.tsx`, `looks.tsx`, `circuit.css`: the editor (undo, selection, keyboard cursor, dragging with the result drawn before the drop), its parts, and the docked editor that holds them.
- `vite.config.ts` compiles each circuit with pdfLaTeX when the page asks (`POST /__circuit`), so the figure shown is TeX's; builds are kept in `node_modules/.cache/circuit-builds/`.
- `npm run dev`, then `?view=panes&circuit=grover2` (or `view=page`; `circuit=grover3` is long, `circuit=new` empty), and `&open=0` to start closed. The sample's figure is written with `adjustbox` (`docs/SPEC.md`).
- `node scripts/shoot-circuit.mjs [name ...]`: takes the pictures in Playwright's WebKit (the app's Playwright, `../node_modules`), on its own port (5192), so the demo can stay up on 5191.
