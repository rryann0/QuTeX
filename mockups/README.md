# Mockups

Phase 2 mockups of the main window. They use the real libraries of the stack (React, KaTeX, CodeMirror 6, pdf.js, Lucide), so a layout Ryan approves can be copied into the app. The pictures and their overview page are in `../screens/phase2/` (not in git).

- `src/sample.ts`: the sample page on Grover's search as blocks, in the data model of `docs/SPEC.md`, and the LaTeX each block writes.
- `node scripts/write-sample.ts`, then `scripts/compile-sample.sh`: write the sample `.tex` files and compile them with the installed TeX into `public/sample/`.
- `npm run dev`, then open `http://localhost:5191/?layout=a` (or `b`, `c`, `c-pdf`).
- `node scripts/shoot.mjs`: takes the pictures at 1470×956 with Playwright's WebKit (Playwright from `~/Documents/GitHub/personal-webs`).
