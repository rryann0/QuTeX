# Mockups

Phase 2 mockups of the main window and the home screen. They use the real libraries of the stack (React, KaTeX, CodeMirror 6, pdf.js, Lucide), so a layout Ryan approves can be copied into the app. The pictures and their overview page are in `../screens/phase2/` (not in git).

- `src/sample.ts`: the samples (a page on Grover's search, a linear algebra homework) and the two templates as blocks, in the data model of `docs/SPEC.md`, and the LaTeX each block writes.
- `node scripts/write-sample.ts`, then `scripts/compile-sample.sh`: write the sample `.tex` files and compile them with the installed TeX into `public/sample/`.
- `npm run dev`, then open `http://localhost:5191/?view=home`, `?view=page&doc=homework`, or `?view=panes&doc=grover&tab=block` (`tab=pdf` for the PDF). Round 1's layout B was dropped when Ryan picked A and C.
- `node scripts/shoot.mjs`: takes round 2's pictures at 1470×956 with Playwright's WebKit (Playwright from `~/Documents/GitHub/personal-webs`).
