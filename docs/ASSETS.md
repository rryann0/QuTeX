# Assets

Every graphic in the app, the docs or the README gets one row here, including placeholders still waiting for theirs. The rules are in `CLAUDE.md` under "Visuals". Raw files from Ryan arrive in `assets-inbox/` (not in git); `path` is where the processed file lives in the repo.

- source: Ryan's · from code or data · licensed · scripted in Blender
- status: needed · received · placed. Received means the file is here but waiting for Ryan's OK; the screen still shows the labeled placeholder box.

| id | where it's used | what it is (size, format) | source | status | path | license and credit |
| --- | --- | --- | --- | --- | --- | --- |
| lucide-icons | Toolbar, sidebar and block buttons (Phase 2 mockups; the app from v0.1) | Lucide icons through `lucide-react` 1.88.0, SVG components | licensed | placed | `mockups/` (npm package) | ISC, Lucide Icons and Contributors; the icons derived from Feather are MIT, Cole Bemis. Credit in the README when it is written |
| katex-fonts | Paper text and math in the editor | KaTeX's fonts (KaTeX_Main and others), WOFF2, from KaTeX 0.19.1 | licensed | placed | `mockups/` and the app (npm package) | MIT, Khan Academy and other contributors. Credit in the README when it is written |
| sample-circuit | The circuit block in the mockups | The sample's 2-qubit Grover circuit, quantikz compiled by pdfLaTeX (TeX Live 2026) as a `standalone` PDF | from code or data | placed | `mockups/public/sample/circuit-grover-2q.pdf` | Our output. quantikz 1.0.1 is CC BY 4.0, Alastair Kay |
| sample-pdf | The PDF pane in the mockups | The sample page compiled by pdfLaTeX, 2 pages | from code or data | placed | `mockups/public/sample/grover-sample.pdf` | Our output |
| window-buttons | Title bar of the mockups | Three plain 12 px circles standing in for the macOS window buttons, which macOS draws itself in the app | from code or data | placed | `mockups/src/styles.css` (`.lights`) | Mockup only; the app shows the real ones |
| template-previews | Template tiles on the home screen | The top of the Paper and Homework templates' first pages, compiled by pdfLaTeX and cropped in the tile | from code or data | placed | `mockups/public/sample/template-paper.pdf`, `template-homework.pdf` | Our output |
| app-icon | The app's icon in the Dock, Finder and the app switcher | Placeholder: a plain gray square (#9CA3AF), 1024 px PNG, made into Tauri's icon set (`.icns`, `.ico`, PNGs) by `scripts/placeholder-icon.ts` and `npx tauri icon`. The real icon is a Blender job or Ryan's own design | from code or data | needed | `src-tauri/icons/` | Placeholder, no artwork. Replaces Tauri's own logo, which its project template ships |
