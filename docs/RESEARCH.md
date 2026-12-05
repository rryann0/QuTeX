# Research

Phase 1, written 2026-12-05: the six questions from `docs/PLAN.md`, then the recommendation. Versions were looked up on 2026-12-05. "Checked on this Mac" means it was run on Ryan's Mac (Apple M4, TeX Live 2026, Qiskit 2.2.1).

## 1. Prior art, and where it stalls

- LyX: a desktop editor that shows a paper's structure, saves its own `.lyx` file and runs LaTeX behind the scenes. Anything it can't show sits in a box of raw TeX that LyX calls ERT. Opening an ordinary `.tex` file is where it struggles: tex2lyx moves what it can't translate into ERT and "is not guaranteed to create a LyX file which generates exactly the same output as the LaTeX file" ([tex2lyx manual](https://dyn.manpages.debian.org/trixie/lyx/tex2lyx.1.en.html)).
- TeXmacs: its own typesetting engine and file format, with LaTeX as a conversion. "Some of the TeXmacs primitives have no analogues in LaTeX", and converting from LaTeX "is more problematic than conversions the other way around" ([TeXmacs manual](https://www.texmacs.org/tmdoc/main/convert/latex/man-problems.en.html)).
- Scientific WorkPlace: sold for years as "a WYSIWYG LaTeX-based word processor". Its maker, MacKichan Software, announced on 2021-06-30 that it "had ceased business and would no longer sell licenses" ([Wikipedia](https://en.wikipedia.org/wiki/Scientific_WorkPlace)).
- Overleaf's Visual Editor: a Word-like view next to Overleaf's Code Editor ([Overleaf docs](https://docs.overleaf.com/getting-started/how-do-i-use-overleaf)). The LaTeX stays the source of truth. The view hides some markup and shows formatted text in its place, and its parser is built to cope with half-typed, invalid LaTeX ([Jakobsen, "Best-effort LaTeX parsing for interactive editing", TUGboat 46:2](https://www.tug.org/TUGboat/tb46-2/tb143jakobsen-parsing-editing.pdf)). Nothing is converted, so nothing is lost.
- Curvenote and MyST: Curvenote's editor was built on ProseMirror ([@curvenote/editor README](https://cdn.jsdelivr.net/npm/@curvenote/editor@0.17.6/README.md)). MyST documents are turned into LaTeX or Typst, then PDF, through templates ([MyST docs](https://mystmd.org/guide/creating-pdf-documents)). LaTeX is only ever an output there.
- Typst: a new typesetting system with its own markup and fast incremental compiles ([Typst README](https://github.com/typst/typst)). It has a quantum circuit package, Quill ([Typst Universe](https://typst.app/universe/package/quill)). A Typst file is not a `.tex` file, so it can't meet Ryan's wish for plain `.tex`.
- OpenAI Prism, the newest: a free cloud LaTeX workspace with AI built in, launched 2026-01-27 and grown from Crixet. Its page now says "Prism will shut down on January 1, 2027" ([OpenAI](https://openai.com/index/introducing-prism/)).

What this means here:

- The tools that lost text or layout are the ones that read arbitrary LaTeX into their own model (LyX, TeXmacs). Our blocks each write their own LaTeX, so the app never has to understand arbitrary LaTeX: anything unusual lives in a raw LaTeX block, kept exactly as typed. That is LyX's ERT box, used on purpose.
- Two of the seven have ended or are ending (Scientific WorkPlace in 2021, Prism on 2027-01-01). Papers should be plain files on the user's own disk.
- Reading our own `.tex` back is still needed if the saved file is `.tex`. That is the biggest risk (see the end).

## 2. Quantum typesetting

The packages:

- quantikz: a TikZ library by Alastair Kay, version 1.0.1 (2023-05-24), CC BY 4.0, in TeX Live and MiKTeX ([CTAN](https://ctan.org/pkg/quantikz); [tutorial, arXiv:1809.03842](https://arxiv.org/abs/1809.03842)). TeX Live 2026 here ships 1.0.1 as `\usetikzlibrary{quantikz2}` and keeps the old 0.9.8 as `quantikz` for older papers (checked on this Mac).
- qcircuit: the older package, drawn with Xy-pic. In TeX Live 2026 here.
- yquant: by Benjamin Desef, circuits written in "a human-readable language" and drawn with TikZ; 0.9.1 (2026-07-19), LPPL 1.3c ([CTAN](https://ctan.org/pkg/yquant)).
- Quill: Typst only, so not usable in a `.tex` paper.

What existing exporters write:

- Qiskit: `draw('latex_source')` returns "Raw uncompiled LaTeX output" ([Qiskit docs](https://quantum.cloud.ibm.com/docs/api/qiskit/qiskit.visualization.circuit_drawer)), and that output is qcircuit: the drawer writes `\usepackage[braket, qm]{qcircuit}` ([Qiskit 2.2.1 source](https://github.com/Qiskit/qiskit/blob/2.2.1/qiskit/visualization/circuit/latex.py)). Checked on this Mac with Qiskit 2.2.1: a 2-qubit circuit came out as a `\Qcircuit` full of `\nghost`, `\dstick` and Xy-pic arrows (`\ar @{<=} [-2,0]`) for the measurements, which nobody would type or want to edit. Requests to switch to quantikz ([#2015](https://github.com/Qiskit/qiskit/issues/2015)) and for "cleaner" tex ([#6447](https://github.com/Qiskit/qiskit/issues/6447)) were closed in 2021.
- pytket: `Circuit.to_latex_file()` writes quantikz ([tket user guide](https://docs.quantinuum.com/tket/user-guide/examples/circuit_construction/circuit_analysis_example.html)). Checked on this Mac with pytket 2.18.5: it loads the old `quantikz` library, writes every gate as `\gate[1]{\text{$H$}}` and pads rows with `\qw`.

I found no survey of what researchers complain about. The evidence is the two Qiskit issues above (output that is hard to read and edit) and the quantikz tutorial's own warning: "Vertical alignment between different circuits can be more fiddly", with `\ghost` as the usual fix ([tutorial PDF](https://arxiv.org/pdf/1809.03842), section "Alignment").

Compile times, checked on this Mac (pdfLaTeX from TeX Live 2026, warm runs, each file on its own):

| File | Time |
| --- | --- |
| One-page article with a section and an equation | 0.25 s (0.77 s on the first, cold run) |
| 2-qubit circuit in quantikz | 0.5 s |
| The same circuit as Qiskit's qcircuit output | 0.3 s |
| 6 qubits, about 40 gate columns, quantikz | 1.6 to 2.0 s |

What this means here:

- We write our own exporter, aimed at `quantikz2`, that produces what a person would type. Qiskit's and pytket's output are only test references.
- The circuit block stores its circuit as OpenQASM 2, which QSound already exports, and writes quantikz from that.
- A paper with several circuits would take seconds to recompile. So each circuit compiles on its own into a small PDF, kept until the circuit changes, and typing in a paragraph never waits on TikZ.

## 3. App shell

| | Tauri 2 | Electron | SwiftUI + WKWebView |
| --- | --- | --- | --- |
| Web engine | The system's: WKWebView on macOS (updated with macOS), WebView2 (Chromium) on Windows, WebKitGTK on Linux ([Tauri](https://v2.tauri.app/reference/webview-versions/)) | Its own Chromium and Node.js, inside the app ([Electron docs](https://www.electronjs.org/docs/latest/)) | WKWebView |
| Size, one test on one MacBook Pro ([Hopp](https://dev.to/gethopp/tauri-vs-electron-performance-bundle-size-and-the-real-trade-offs-1el4)) | 8.6 MiB app, about 172 MB memory with six windows | 244 MiB, about 409 MB | Not in that test; no extra engine to ship |
| Windows and Linux | Yes | Yes | No |
| Ryan's skills | TypeScript front end, a thin Rust back end (new to him) | TypeScript throughout | Swift from cue, plus a hand-written bridge to the TypeScript editor |
| Starting Tectonic and Python | Built in: "sidecar" programs listed under `bundle.externalBin` ([Tauri](https://v2.tauri.app/develop/sidecar/)) | Node's child processes | Foundation's `Process` |

The editor is web code in all three (KaTeX, MathLive and the editor libraries below are all web libraries), so the choice is about the frame around it. Tauri gives the Mac the same WebKit as the SwiftUI option, also runs on Windows and Linux for students who use them, and was about a thirtieth of Electron's size in that test. Its Rust part here is small: open and save files, start TeX and Python. Windows and Linux: keep them possible, test them after v0.1.

## 4. Editor core

- ProseMirror: documents follow a schema the app defines ([guide](https://prosemirror.net/docs/guide/)), and node views give one kind of node its own interface inside the editor. Equation, raw LaTeX and circuit blocks would each be one.
- Tiptap 3 (3.35.1, MIT): ProseMirror with an easier way to write extensions. Its Mathematics extension draws LaTeX with KaTeX, with inline and block math nodes that store a `latex` attribute ([Tiptap docs](https://tiptap.dev/docs/editor/extensions/nodes/mathematics)). The package's license is MIT (npm registry).
- Lexical (0.54.0, MIT): decorator nodes put any component inside the editor ([Lexical docs](https://lexical.dev/docs/concepts/decorators)). Still before 1.0, and built around React.
- BlockNote (0.57.0): Notion-style blocks, ready-made, on ProseMirror and Tiptap ([docs](https://www.blocknotejs.org/docs)). The core is MPL-2.0, and its "XL" packages, exporters included, are GPL-3.0 or paid ([pricing](https://www.blocknotejs.org/pricing)). A messier license mix than plain MIT for an MIT app.
- KaTeX (0.19.1, MIT) shows math in the page quickly. It knows math only, so an equation using a package macro KaTeX lacks needs a fallback: that equation's image from the compiled PDF.
- MathLive (0.111.4, MIT): a `<math-field>` element for typing math that reads and writes LaTeX, MathML, ASCIIMath, Typst and MathJSON ([MathLive](https://github.com/arnog/mathlive)).
- CodeMirror 6 (MIT): a code editor for the raw LaTeX block.

## 5. Compiling

- Full TeX Live: 9.7 GB on this Mac (TeX Live 2026). Too big to ship inside an app.
- TinyTeX: based on TeX Live, "50 to 70+MB (zipped)" ([FAQ](https://yihui.org/tinytex/faq/)). Installing missing packages by itself is an R feature: "Currently TinyTeX works best for R users" ([TinyTeX](https://yihui.org/tinytex/)).
- Tectonic 0.17.0 (MIT): "powered by XeTeX and TeXLive" ([Tectonic book](https://tectonic-typesetting.github.io/book/latest/)). The first build "downloads the support files that it needs" and keeps them ([first document](https://tectonic-typesetting.github.io/book/latest/getting-started/first-document.html)); `-C` / `--only-cached` uses only what is already kept ([command line](https://tectonic-typesetting.github.io/book/latest/ref/v1cli.html)). It is one program, a good fit for a Tauri sidecar. Its engine is XeTeX, so the `.tex` we export gets tested under both Tectonic and TeX Live's pdfLaTeX.
- Licenses: Tectonic is MIT and fine to ship. TeX packages keep their own licenses (quantikz CC BY 4.0, yquant LPPL 1.3c) and reach the user through their TeX or Tectonic's download, never inside our app.
- Speed: see the table in section 2.

## 6. Running circuits

- In TypeScript: quantum-circuit (MIT) "Smoothly runs 20+ qubit simulations in browser or at server (node.js)" and imports OpenQASM ([GitHub](https://github.com/quantastica/quantum-circuit)). It is 14.6 MB unpacked and depends on mathjs 6 and antlr4 4.7.2 (npm registry). The circuits in a short paper are small, and a plain statevector simulator for them is short code we can test against Qiskit Aer.
- In Python: Qiskit 2.2.1 and Aer 0.17.2 are the reference. Shipping them is heavy: on this Mac qiskit takes 26 MB, qiskit_aer 7 MB, numpy 29 MB, scipy 92 MB and matplotlib 26 MB, plus Python itself (portable builds exist: [python-build-standalone](https://docs.astral.sh/python-build-standalone/)).
- Bloch sphere figures must come from Qiskit's or QuTiP's plotting (`docs/DECISIONS.md`). Qiskit's `plot_bloch_vector` "Requires matplotlib" ([Qiskit docs](https://quantum.cloud.ibm.com/docs/api/qiskit/qiskit.visualization.plot_bloch_vector)); QuTiP's `Bloch` class can `save()` its figure ([QuTiP guide](https://qutip.readthedocs.io/en/latest/guide/guide-bloch.html)). So Python is needed for those whatever runs the circuits.
- The histogram from real counts can be drawn by TeX with pgfplots (installed here, and its fonts match the paper) or by matplotlib through Python. Phase 2 picks.

## Recommendation

### Stack

| Part | Pick | Version (2026-12-05) | License |
| --- | --- | --- | --- |
| App shell | Tauri 2 | 2.13.0 | MIT or Apache-2.0 |
| Interface | React with TypeScript | React 19.3.1 | MIT |
| Editor | Tiptap 3 on ProseMirror, one custom node per block type, each writing its own LaTeX | 3.35.1 | MIT |
| Showing math | KaTeX, with the compiled PDF as fallback | 0.19.1 | MIT |
| Typing math | MathLive, plus a button to edit the LaTeX directly | 0.111.4 | MIT |
| Raw LaTeX block | CodeMirror 6 | 6.44.2 | MIT |
| Compiling | v0.1: the TeX already installed, through `latexmk` and pdfLaTeX. Before anyone without TeX tries the app: Tectonic as a sidecar | TeX Live 2026; Tectonic 0.17.0 | Tectonic MIT |
| Circuit figures | Our own writer to `quantikz2`, from OpenQASM 2 | quantikz 1.0.1 | quantikz CC BY 4.0 (stays in the user's TeX) |
| Running circuits | Our own small TypeScript statevector simulator, tested against Qiskit Aer | | |
| Bloch spheres, pasting Qiskit code | From v0.3: the user's own Python with Qiskit or QuTiP | Qiskit 2.2.1 here | |
| Icons | Lucide | 1.88.0 | ISC; icons from Feather are MIT |

Icons: Lucide has 1600+ icons in one outline style and a React package ([repo](https://github.com/lucide-icons/lucide)), under ISC with the Feather-derived icons under MIT ([license](https://lucide.dev/license)). Phosphor (MIT) is the alternative. It gets credited in the README and a row in `docs/ASSETS.md` when first used.

Going online: the only part that needs the internet is Tectonic's first download of TeX files. Allow that one, say so in the app the first time it happens, and nothing else goes online: no accounts, analytics or update checks. With TeX Live installed, the app never goes online.

### Blocks or code editor for v0.1: blocks

v0.1 is the block editor. Its block set is small (headings, paragraphs, equations, raw LaTeX), each block writes its own LaTeX, and the raw LaTeX block takes anything else. The failures in section 1 came from converting arbitrary LaTeX, which this design never asks for. CodeMirror 6 sits inside the raw LaTeX block from day one, so a full code-editor view stays within reach if blocks don't work out. The trigger for falling back is the round-trip test in risk 1.

### The three biggest risks

1. Reading `.tex` back into blocks. If the saved file is plain `.tex`, the app must turn its own `.tex` back into blocks and survive edits made in VS Code. The plan: read back what the app writes (sections, paragraphs and their inline formatting, equation environments, circuits marked by a comment holding their OpenQASM) and put everything else in raw LaTeX blocks, unchanged. The test: opening and saving without edits gives a byte-identical file, run on a set of sample papers. If that test can't be made to pass in the first build steps, v0.1 falls back to the code editor with live preview. The file format itself is settled in the Phase 2 spec.
2. Preview speed. A TikZ circuit takes 0.5 to 2 s on an M4. Compiling each circuit on its own and keeping the result covers typing. A whole-paper compile with many circuits still takes seconds, so it runs in the background after a pause in typing. Slower laptops wait longer.
3. Two web engines and a new language. Tauri uses WebKit on Mac and Linux and Chromium on Windows, and in-page editing and MathLive can behave differently between them. The back end is Rust, which Ryan hasn't used. Mac only until v0.1 works, and the Rust part kept thin.

### What changes in the plan

- v0.2's circuit block also gets "copy as quantikz" and "save as a `.tex` figure", so circuits can go into the paper Ryan writes in VS Code before the rest of the app is ready.
- The circuit block stores OpenQASM 2, the format QSound already exports.
- v0.1 compiles with the TeX already installed; the bundled Tectonic comes before the app is shared.
- No Python before v0.3, and then the user's own.
