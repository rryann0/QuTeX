# Drawing circuits too big for a figure

Research for the proposal on new ways to draw circuits that don't fit a normal figure (decision of 2026-12-06 in `docs/DECISIONS.md`: research first, and treat it as a proposal to change how the field draws circuits). Written 2026-12-06. There are no pictures here: those come in the picture round after step 4.

How to read the claims:

- A claim with a link was checked in that source on 2026-12-06. Where I could only see a search excerpt or a secondary source, the text says so.
- "Checked here" means run on this Mac on 2026-12-06: Qiskit 2.2.1 under `/usr/local/bin/python3`, TeX Live 2026 with quantikz 1.0.1, and small scripts in a scratch folder. Nothing was installed.
- "Inference:" marks my own reasoning; no source makes that claim.

## Summary

1. Shrinking a wide circuit to the text width can't be made to work. Checked here: QuTeX's harmony-walk figure (`tests/fixtures/circuits.tex`) is 1,723 pt wide at full size (60.6 cm) and 129 pt tall. Fitting it to an 11pt article's 360 pt text width scales it to 21 %, so 11 pt gate labels print at 2.3 pt. Fitted to the widest figure Nature or IEEE allows (183 mm, 7.16 in) labels print at 3.3 pt; Nature asks for 5 to 7 pt. In height, quantikz spends about 32 pt per wire, so a figure of Nature's maximum height (170 mm) holds about 15 wires at full size. No gate-by-gate drawing of an 80- or 96-qubit circuit can meet a journal's minimum text size.
2. The field already folds repetition, but informally and each paper its own way. In the papers checked: a stack of dashed cards labelled d (VQE, Kandala et al. 2017), parentheses with an exponent p (QAOA, Harrigan et al. 2021), braces numbered 1, 2, ..., d with break marks on the wires (quantum volume, Cross et al. 2019), "repeat ABCDCDAB" in a caption (Google 2019), "QEC cycle (repeat N times)" over small multiples of a chip (Google 2023), and dots (QFT, Draper 2000). Tools whose data has loops draw the body once with the count, automatically: Stim (`/REP n`), Qiskit (`For-0 range(0, 5)`, `step*5`), Cirq (`(loops=k)`). Neither quantikz nor qcircuit has a repeat notation. A shared, machine-generated notation for repetition does not exist yet.
3. OpenQASM 2, QSound's export format, has `gate` definitions and `barrier` but no loops, so a fold has to be found by searching for repeats. Exact repeats are easy: checked here, a short script finds the harmony walk's 13-statement step repeated 5 times. Repeats whose angles or qubits change from pass to pass (Trotter steps, QAOA layers, the ladders in QSound's large circuits) need a looser kind of matching that a notation would have to define.
4. Academic visualization work on big circuits exists but is thin and interactive. Quantivine (IEEE VIS 2023) segments a circuit using its Python/Qiskit source and shows a repeated pattern as its first two passes, dots and its last pass; its evaluation is 10 experts, qualitative, with no comparison against a plain diagram. Kim and Battle's design space (accepted to IEEE VIS 2026) coded 182 static and 12 interactive circuit pictures and found most show 5 to 30 gates on 5 to 20 qubits. I found no controlled study of how people read circuit diagrams of any size. A notation proposed to the field would need its own reader study.
5. For 48 to 96 qubits the only options are views that summarise: a stage schematic, a "circuit map" (qubits down, layers across, one small mark per gate), an interaction graph, a small-multiples layout picture, or a table of counts. QSound's large circuits are simple underneath (checked here): each is one layer of `ry` on every qubit, a ladder of controlled-RY rotations along one 80-qubit chain (groove) or three separate chains (melody, glitch), a closing `rz`/`ry` layer, and measurement. A stage schematic shows nearly all of that. The circuit map is the general fallback for circuits with no structure to find, and has the least precedent.
6. Adoption has a known path and known limits: a TikZ library on CTAN (as quantikz is) plus a generator that reads OpenQASM. Qiskit 2.2.1 has plugin hooks for its transpiler and synthesis but none for drawing (checked here), so a Qiskit route is a separate package. Journals fix figure widths and minimum text sizes; ACM's class asks for a text description of every figure. Kim and Battle point out that QASM "cannot express" layout or narrative, so a notation spec has to say where that extra information lives.

## The problem in numbers

QuTeX today wraps every circuit in `\begin{adjustbox}{max width=\linewidth}`, which shrinks a wide circuit to the text width (`docs/SPEC.md`).

### The harmony walk shrunk to fit

Checked here: the quantikz body of `fig:harmony-walk` measured in an 11pt `article` (text width 360 pt, text height 541 pt). Its natural size is 1,722.8 pt by 129.2 pt; it has 53 columns.

| Fitted to | Width | Scale | 11 pt labels print at | The venue's rule |
| --- | --- | --- | --- | --- |
| 11pt article text width | 360 pt | 0.21 | 2.3 pt | |
| Nature, double column | 183 mm | 0.30 | 3.3 pt | text 5 to 7 pt ([Nature](https://research-figure-guide.nature.com/figures/preparing-figures-our-specifications/)) |
| Nature, single column | 89 mm | 0.15 | 1.6 pt | same |
| IEEE, two columns | 7.16 in | 0.30 | 3.3 pt | |
| IEEE, one column | 3.5 in | 0.15 | 1.6 pt | |
| APS, one column | 8.6 cm | 0.14 | 1.6 pt | smallest capitals at least 2 mm (search excerpt, see below) |

Widths: Nature 89 and 183 mm, maximum height 170 mm ([Nature](https://research-figure-guide.nature.com/figures/building-and-exporting-figure-panels/)); IEEE 3.5 in and 7.16 in ([IEEE Author Center](https://journals.ieeeauthorcenter.ieee.org/create-your-ieee-journal-article/create-graphics-for-your-article/resolution-and-size/)). The APS figures (8.6 cm column, smallest capital letters at least 2 mm at final size) come from search excerpts of APS "Information for contributors" pages such as [PRL's](https://journals.aps.org/prl/info/infoL.html); the site refused automated fetches, so I did not read the page itself.

The first 12 columns (the state preparation and one walk step) measure 443.6 pt at full size. Inference: with the five steps folded into one, the figure needs about 81 % scaling in an 11pt article instead of 21 %, so labels print near 9 pt.

### The QSound circuits

Checked here with Qiskit 2.2.1 (`qiskit.qasm2`, with Qiskit's legacy gate definitions for `p`, and the file's own `mcx` kept). "Operations" counts gates and measurements; depth is Qiskit's.

| Circuit | Qubits | Operations | Depth | Two-qubit or larger gates | Gate kinds | Which qubits interact |
| --- | --- | --- | --- | --- | --- | --- |
| Harmony walk (fixture) | 4 | 70 (67 gates, 3 measurements) | 52 | 30 (10 `cx`, 10 `ccx`, 10 `mcx`) | `ry s p z x cx ccx mcx measure` | q3 is in every multi-qubit gate; `mcx` uses all four |
| Same, gates expanded to one-qubit gates and CX | 4 | 510 | 388 | 210 CX | `p cx h x ry z s measure` | same |
| Groove | 80 | 636 | 257 | 158 `cx` | `ry rz cx measure` | one chain, q0 to q79, neighbours only |
| Crash groove | 80 | 636 | 257 | 158 `cx` | same | same as groove |
| Melody | 96 | 692 | 98 | 186 `cx` | same | three separate chains of 32 |
| Glitch | 48 | 340 | 50 | 90 `cx` | same | three separate chains of 16 |

The other harmony walks in `piece.qasm` (2, 3, 4, 6, 7, 8) have 70 to 72 operations and differ only in their number of `x` gates (10 to 12).

The file's `mcx` gate is a three-controlled X: checked here, its 31-gate body equals Qiskit's `MCXGate(3)` (controls are the first three arguments, the target the last) up to a global phase. QuTeX already draws it as control dots and a target.

Structure, checked here by splitting each large circuit where its gate kinds change:

- Groove: 81 `ry` (one per qubit, plus the first rung's), then 79 controlled-RY rotations down the chain, each written as `ry(a) t; cx c,t; ry(-a) t; cx c,t` (the standard two-CX form of a controlled Y rotation by 2a), then `rz` and `ry` on every qubit, then measure. The ladder takes 253 of the 257 layers because each rung waits for the one before.
- Melody: the same shape on three chains of 32 that run side by side, so the ladder is 94 layers deep; the closing `rz`/`ry` layer touches 64 of the 96 qubits.
- Glitch: three chains of 16; ladder 46 layers deep; the closing layer touches 32 of 48 qubits.
- Neither file uses `barrier`.

Inference: the large QSound circuits have four stages and one repeated unit (a controlled-RY rung, one for each neighbouring pair along a chain), and the musical content is carried by the rotation angles, since the gate pattern itself is simple.

## 1. How papers draw big circuits today

Each entry says what was checked (caption, or the figure itself rendered from the arXiv PDF), what the drawing conveys and what it loses.

### QFT on n qubits: dots in both directions

Draper's quantum adder ([arXiv:quant-ph/0008033](https://arxiv.org/abs/quant-ph/0008033), 2000) draws the QFT for general n: the first two and last two wires, a vertical ⋮ for the rest, and `···` across the wires between the first rotations and the last ones (figure seen).

- Conveys: the rule that generates the circuit (a Hadamard, then controlled rotations R2 to Rn, then the same on the next wire), and its triangular shape.
- Loses: nothing for a reader who knows the rule; everything for one who has to infer it from three examples. The count of gates is left to the reader.

### VQE: a stack of cards labelled d

Kandala et al., hardware-efficient VQE ([arXiv:1704.05018](https://arxiv.org/abs/1704.05018); [Nature 549, 242](https://doi.org/10.1038/nature23879), 2017), Fig. 1c (figure seen): six qubit wires; the entangler U_ENT is one tall box over all six; the block of U_ENT plus single-qubit rotations is drawn once, with dashed copies stacked behind it like a deck of cards and labelled d. The caption calls the circuit "a sequence of interleaved single-qubit rotations, and entangling unitary operations UENT"; the text defines depth d.

- Conveys: one layer in full, that the layer repeats, and the symbol for how often.
- Loses: what U_ENT is made of (Fig. 1d shows it as a pulse sequence); the actual depth used (stated in the text as d = 1 for the chemistry results).

### QAOA: parentheses with an exponent, and graphs

Harrigan et al. ([arXiv:2004.04197](https://arxiv.org/abs/2004.04197); [Nature Physics 17, 332](https://doi.org/10.1038/s41567-020-01105-y), 2021), Fig. 1 (figure seen): panels a to c draw the three problem graphs as node-link diagrams (hardware grid, 3-regular MaxCut, a fully connected Sherrington-Kirkpatrick graph); panel d draws one QAOA layer, a tall box U_C(γ) and a column of single-qubit boxes, inside large parentheses with a superscript p. Fig. 2a draws U_C(γ) as a brick pattern of identical unlabelled two-qubit boxes.

- Conveys: the problem's structure (the graph) separately from the circuit's structure (the layer); the repeat as a power, which is the exact algebraic meaning; the routing pattern as a texture.
- Loses: parameters per layer (γ and β differ in each of the p layers, which the caption has to say); which pair each brick acts on.

### Quantum volume: numbered layers with break marks

Cross et al. ([arXiv:1811.12926](https://arxiv.org/abs/1811.12926); [Phys. Rev. A 100, 032328](https://doi.org/10.1103/PhysRevA.100.032328), 2019), Fig. 1 (figure seen): each layer is a permutation box π and a column of SU(4) boxes; braces under the layers are numbered 1, 2 and d; a pair of slanted break marks crosses every wire between layer 2 and layer d.

- Conveys: the layer, its repetition and the elision, with no reliance on the caption.
- Loses: the random content of each layer, on purpose.

### Random circuit sampling: cycles and coupler patterns

Arute et al., Google's 53-qubit experiment ([Nature 574, 505](https://doi.org/10.1038/s41586-019-1666-5), 2019), Fig. 3 caption: "Every cycle includes a layer each of single- and two-qubit gates"; the couplers "are divided into four subsets (ABCD), each of which is executed simultaneously across the entire array corresponding to shaded colours. Here we show an intractable sequence (repeat ABCDCDAB)". The supplement shows eight coupler activation patterns on the chip, A to H ([arXiv:1910.11333](https://arxiv.org/abs/1910.11333), Fig. S25).

- Conveys: the generating rule (random single-qubit gates, a fixed sequence of coupler patterns) and its pictures on the chip, which is all a reader needs to rebuild the circuit family.
- Loses: any particular instance. The circuits themselves are in the paper's [Dryad dataset](https://doi.org/10.5061/dryad.k6t1rj8) (its description says it "defines the Random Quantum Circuits"; I did not check the file format).

### Trotter steps on 127 qubits: one step and its layers on the chip

Kim et al., "Evidence for the utility of quantum computing before fault tolerance" ([Nature 618, 500](https://doi.org/10.1038/s41586-023-06096-3), 2023), Fig. 1 caption: "Each Trotter step of the Ising simulation includes single-qubit X and two-qubit ZZ rotations", and "Three depth-1 layers of CNOT gates suffice to realize interactions between all neighbour pairs on ibm_kyiv". Fig. 3's insets draw "causal light cones" on the device.

- Conveys: one step as a small circuit, the three coloured CNOT layers as a picture of the heavy-hex chip, and which qubits can affect a measured one.
- Loses: the step count (a plot axis, up to 20 steps), and any per-qubit detail beyond the colouring.

### Surface code rounds: one stabiliser in full, then small multiples

- Fowler et al. ([arXiv:1208.0928](https://arxiv.org/abs/1208.0928); [Phys. Rev. A 86, 032324](https://doi.org/10.1103/PhysRevA.86.032324), 2012), Fig. 1 caption: "Geometric sequence of operations (left), and quantum circuit (right) for one surface code cycle for a measure-Z qubit".
- Google Quantum AI, "Suppressing quantum errors by scaling a surface code logical qubit" ([arXiv:2207.06431](https://arxiv.org/abs/2207.06431); [Nature 614, 676](https://doi.org/10.1038/s41586-022-05434-1), 2023). Fig. 1b shows one data qubit and one measure qubit "in perspective view with time progressing to the right". Supplementary Fig. S11 (figure seen) draws the whole distance-5 circuit as a row of small chip diagrams, one per moment (a to j), under the heading "3. QEC cycle (repeat N times)", with H, CZ (as arrows), DD, M and R marked on the qubits; extra rows show the echo variant and the final measurement. Fig. S13 is "Heatmaps of CZ and qubit involvements".

- Conveys: every operation of a 49-qubit round on one page, laid out where the qubits are on the chip, with the repeat stated once; and, in S13, a density view.
- Loses: wire continuity (the reader matches qubits by position across panels); the count N lives in the text.

### Gate-count tables instead of circuits

Gidney and Ekerå, "How to factor 2048 bit RSA integers in 8 hours using 20 million noisy qubits" ([arXiv:1905.09749](https://arxiv.org/abs/1905.09749); [Quantum 5, 433](https://doi.org/10.22331/q-2021-04-15-433), 2021), Table 1: abstract qubits, measurement depth and Toffoli+T/2 counts, as formulas in n and as numbers for n = 1024, 2048, 3072, for their construction and earlier ones.

- Conveys: cost and comparison, exactly.
- Loses: all structure. For circuits of billions of gates this is the only honest summary.

### What surveys of such figures report

- Quantivine's authors surveyed 18 benchmark algorithms and found repetition in "vertical", "horizontal" and "diagonal" directions (the same gate on many qubits at once; a run of gates on one qubit; a staircase of gates "one next to another") ([arXiv:2307.08969](https://arxiv.org/abs/2307.08969), section 4.3.1).
- Kim and Battle ([arXiv:2607.24042](https://arxiv.org/abs/2607.24042)) list, among the techniques in their 182 static examples: "Omitted components can be indicated using ellipsis", "Quantum software toolkits allow for slicing the circuit into multiple pages", "merging multiple gates into a larger gate", and "a dash-stroked box that groups a section of a circuit, which is annotated for the number of repetition of that section". Their sample "predominantly features circuits with 5 to 30 gates and 5 to 20 qubits", with some "containing over 300 gates and 100 to 200 qubits". About half their examples were generated by software and half made by hand.

### What the examples share

Inference, from the examples above:

- The repeated unit is drawn once at readable size. The count is usually a symbol (d, p, N) because the paper covers many depths, which a figure made from one OpenQASM file can't do: there the count is a number.
- Six papers use six different marks for "this repeats". Each relies on its caption. None of these marks is a command in quantikz or qcircuit, so each was drawn by hand or with custom TikZ (the papers don't say how their figures were made).
- Above roughly 20 qubits, authors stop drawing qubit lines and draw the chip: coloured coupler layers, small multiples per moment, light cones.
- Elision by dots assumes the reader can infer a rule from the first and last cases. That works for QFT and fails for data-dependent circuits such as QSound's, where every angle differs.
- What gets dropped first is the parameters, then the per-gate detail, then the time order (tables and graphs keep none).

## 2. Existing tools and notation

### LaTeX packages

quantikz 1.0.1 (in TeX Live 2026 here; manual at `texmf-dist/doc/latex/quantikz/quantikz.tex`; [CTAN](https://ctan.org/pkg/quantikz); [tutorial, arXiv:1809.03842](https://arxiv.org/abs/1809.03842)):

- `\gategroup[wires, steps=, style=, background, label style=]{label}`: a box around a block of the grid, with a label. Any repeat mark today would be this box with "×5" as its label.
- `\slice{title}` and the `slice all` option: dashed vertical lines with titles, auto-numbered with `\col`.
- `\gate[wires=n]{U}` (or `\gate[n]`): one box over n wires; `\gateinput` and `\gateoutput` label its sides.
- Wire types `q`, `c`, `b` (bundle, drawn as three lines) and `n` (none), set per wire or with `\setwiretype`; `\qwbundle{n}` draws a single wire with a slash and the count n.
- Elision: the manual's example uses `\ \ldots\ ` cells and a `\wave` row ("Draw a wave along an entire row"); `\push{t}` puts text on a wire.
- Scaling: as a `tikzpicture` node with `scale=`, or inside `adjustbox`, as QuTeX does. Externalization for large documents.
- An experimental web editor ([tutorial section IX](https://arxiv.org/pdf/1809.03842)).
- Missing: no repeat notation, and no way to break a circuit across lines (the manual has none; authors write separate `quantikz` environments).

qcircuit 2.6.0 (TeX Live 2026 here; [GitHub](https://github.com/CQuIC/qcircuit)): `\gategroup{#1}{#2}{#3}{#4}{#5}{#6}` draws a dashed or dotted box or a bracket around a block; `\multigate` with `\ghost` makes multi-wire boxes; `\cdots` with `\nghost` makes elided wires; barriers are vertical dashed lines. It is the format Qiskit's LaTeX output writes (`docs/RESEARCH.md`).

yquant (TeX Live 2026 here; [CTAN](https://ctan.org/pkg/yquant)):

- `subcircuit`: a named circuit inserted as one gate, "never split into contiguous slices".
- `\enclose` and `\encloseall` (new in 0.9) frame a region with a label or brace.
- The `groups` extension: circuits that share registers, separated by `\\` (a line break) and `\pagebreak`. This is the only LaTeX package I found that breaks one circuit across rows and pages.
- A `vertical` option makes time run down the page.
- Its `qasm` language is the old qasm2circ format, "not OpenQASM".

### Python drawers

Qiskit (2.2.1 checked here; the [current docs](https://quantum.cloud.ibm.com/docs/en/api/qiskit/qiskit.visualization.circuit_drawer) point at the `stable/2.6` branch and describe the same options):

- `fold`: "Sets pagination." In `text` it is the line length; "In `mpl`, it is the number of (visual) layers before folding. Default is 25." Checked in the 2.2.1 source: the LaTeX drawer takes no `fold`, so `latex` and `latex_source` output never wraps.
- `idle_wires`, `wire_order`, `cregbundle`, `justify` and `vertical_compression` adjust the layout.
- Checked here: a custom gate from the QASM file is drawn as one box with its name (`Mcx`, inputs numbered 0 to 3); a `for_loop` block is drawn as an open bracket labelled `For-0 range(0, 5)` around one copy of its body, closed by `End-0`; `Gate.repeat(5)` gives a box labelled `step*5`. Text drawer shown; `mpl` not run.
- Other views (all present in 2.2.1): `plot_circuit_layout` and `plot_gate_map` (circuit qubits on the device), `plot_coupling_map`, `plot_error_map`, `timeline_drawer` for scheduled circuits, `dag_drawer` (the dependency graph, via Graphviz).

Cirq ([guide](https://quantumai.google/cirq/build/circuits)): circuits nest with `cirq.CircuitOperation`, which can be repeated (`.repeat(2)`) and remapped; the text diagram draws the subcircuit in square brackets, and the docs' examples show `(loops=3)` after a repeated one. `cirq.contrib.circuit_to_latex_using_qcircuit` exports qcircuit ([API page](https://quantumai.google/reference/python/cirq/contrib/qcircuit/circuit_to_latex_using_qcircuit); signature not read). Not run here.

PennyLane 0.45.1 ([draw_mpl](https://docs.pennylane.ai/en/stable/code/api/pennylane.draw_mpl.html), [draw](https://docs.pennylane.ai/en/stable/code/api/pennylane.draw.html), [specs](https://docs.pennylane.ai/en/stable/code/api/pennylane.specs.html)):

- `level` chooses which transforms run before drawing: `"top"` (none), `"user"`, `"device"` (all), or a slice. In the docs' example a `RandomLayers` template is one labelled box at `"top"` and `"user"` and expands into RY, RX and SWAP gates at `"device"`.
- Text drawing wraps at `max_length` columns (default 100); `draw_mpl`'s `max_length` makes "additional plots ... with at most max_length individual layers", so a long circuit becomes several figures.
- `specs` returns total gates, gate counts by type, measurements and depth.

tket (pytket): `Circuit.to_latex_file()` writes quantikz (`docs/RESEARCH.md`). The interactive renderer is HTML for Jupyter or a browser; its options in the [source](https://github.com/CQCL/tket/blob/main/pytket/pytket/circuit/display/__init__.py) include `zx_style` ("display zx style gates where possible"), `recursive` ("display nested circuits inline"), `condensed` ("display circuit on one line only") and `crop_params`. Boxes such as `CircBox` hold sub-circuits ([docs](https://docs.quantinuum.com/tket/api-docs/display.html)).

Stim (stabilizer circuits, [Quantum 5, 497](https://doi.org/10.22331/q-2021-07-06-497)):

- The circuit format has `REPEAT K { ... }` blocks ([file format](https://github.com/quantumlib/Stim/blob/main/doc/file_format_stim_circuit.md)).
- The timeline diagrams draw a loop's body once between a line labelled `/REP n` and a closing line, and write measurement and detector indices inside it as `rec[k+iter*n]` and `D[k+iter*p]` ([ASCII drawer source](https://github.com/quantumlib/Stim/blob/main/src/stim/diagram/timeline/timeline_ascii_drawer.cc); the SVG drawer writes `REP` and the count the same way).
- `timeslice-svg` lays out "the operations applied between two TICK instructions in the circuit ... in 2d", one panel per tick, with a `rows` argument; `detslice-svg` draws detector regions; `interactive` opens Crumble, "an interactive editor for 2D stabilizer circuits" ([API reference](https://github.com/quantumlib/Stim/blob/main/doc/python_api_reference_vDev.md)).
- `to_qasm(open_qasm_version=2 or 3)` exports OpenQASM.

Inference: Stim's diagrams are the closest existing thing to a full answer for one family (QEC circuits): folding from loops in the data, symbolic per-pass indices, and small multiples on the qubit layout.

### Quirk

"A toy quantum circuit simulator" for "Up to 16 qubits" ([README](https://github.com/Strilanc/Quirk)). Its Make Gate button has a "From Circuit" tab that turns a column range and wire range of the current circuit into a named gate ([forge HTML](https://github.com/Strilanc/Quirk/blob/master/html/forge.partial.html)). Kim and Battle note that drag-and-drop editors like Quirk and IBM's Composer become impractical with hundreds of gates.

### Commercial: Classiq

Classiq's visualizer shows a synthesized program as nested function blocks: "Double clicking a function block opens and collapses the internal hierarchies", fully collapsed it is "a single bar" for the whole algorithm, and a Variables View "provides a simplified, high-level visualization of how quantum data flows" by logical variables, not qubits ([docs](https://docs.classiq.io/user-guide/analysis/visualization-of-quantum-programs)). It is interactive; the docs describe no static or LaTeX export. A 2025 APS March Meeting abstract from Classiq, "Visualization of Large Quantum Algorithm Implementations", describes "functional block hierarchies and quantum data flow representations" (seen as a search excerpt only; the [abstract page](https://archive.aps.org/smt/2025/mar-t36/8) did not open).

### ZX-calculus and PyZX

- PyZX ([Kissinger and van de Wetering, EPTCS 318](https://arxiv.org/abs/1904.04735), 2020) reads QASM, Quipper's ASCII format, `.qc` and qsim ([docs](https://pyzx.readthedocs.io/en/latest/representations.html)); its API docs say `from_qasm` handles OpenQASM 2 and 3 ([API](https://pyzx.readthedocs.io/en/latest/api.html)). Its [QASM parser](https://github.com/zxcalc/pyzx/blob/master/pyzx/circuit/qasmparser.py) reads the file's own `gate` definitions and inlines them, so the gate's name is not kept. Angles given in radians are converted to fractions of π, limited to a maximum denominator.
- It writes diagrams to TikZ (`to_tikz`, or `tikzit` for the TikZiT editor) and reports gate statistics (`Circuit.stats`).
- `full_reduce` simplifies a diagram; `extract_circuit` turns a simplified one back into gates. Extraction in general "can be #P-hard" ([de Beaudrap, Kissinger and van de Wetering, ICALP 2022](https://arxiv.org/abs/2202.09194)), so a simplified diagram need not map back to a circuit of similar size.
- Notation for scale: the SZX-calculus lets one wire carry a group of qubits, to handle what one-qubit-per-wire makes "hard to express" ([Carette, Horsman and Perdrix, arXiv:1905.00041](https://arxiv.org/abs/1905.00041)). Phase gadgets give multi-qubit Pauli rotations, the pieces of Trotter, QAOA and VQE circuits, "a simple presentation in the ZX-calculus" ([Cowtan et al., arXiv:1906.01734](https://arxiv.org/abs/1906.01734)).
- Survey: [van de Wetering, "ZX-calculus for the working quantum computer scientist", arXiv:2012.13966](https://arxiv.org/abs/2012.13966).

### Tools that summarise

- Counts and depth: Qiskit's `count_ops`, `depth` and `num_nonlocal_gates` (used for the tables above), PennyLane's `specs`, PyZX's `stats`.
- QVis (Chae, Steed and Humble, ORNL, [arXiv:2409.06159](https://arxiv.org/abs/2409.06159)) shows circuit depth and gate counts across Qiskit's optimization levels as histograms, next to the compiled circuits.
- Quantivine's connectivity matrix (section 3).

## 3. Visualization research on large circuits

### Quantivine (IEEE VIS 2023)

Wen et al., "Quantivine: A Visualization Approach for Large-scale Quantum Circuit Representation and Analysis" ([arXiv:2307.08969](https://arxiv.org/abs/2307.08969); [IEEE TVCG, DOI 10.1109/TVCG.2023.3327148](https://doi.org/10.1109/TVCG.2023.3327148)). Read from the arXiv PDF.

What it proposes:

- Input is the Python program that builds the circuit: Quantivine is a Visual Studio Code plugin for "Python with Qiskit". It builds a "semantic structure tree" from the code's syntax tree and maps gates to tree nodes; repeated patterns are found "from loop statements using a rule-based" method.
- Component segmentation: the circuit is split into the tree's components, with "qubit bundling and gate grouping", and laid out so that each component stays together.
- Pattern abstraction: for a repetition in any of the three directions, "we preserve the first two sub-circuits and the last sub-circuit ... whilst the intermediate units are simplified as dots", in four steps (gridify, abbreviate, complete, draw).
- Context views: a per-qubit timeline ("qubit provenance"); wires coloured by how busy they are (red for heavy, blue for light) with idle space marked; a connectivity matrix where cell (i, j) means the two qubits share a multi-qubit gate; a glyph for which qubits are currently entangled.

How it was evaluated:

- Two usage scenarios (a QuGAN circuit, and finding a bug in a 15-qubit circuit) and a "qualitative expert evaluation using Quantivine as a technology probe".
- 10 quantum researchers aged 22 to 30, from undergraduates to professors; experience from under a year (four) to over 8 years (two). Six circuits of 30 to 99 qubits. 40 to 60 minutes each, think-aloud, a semi-structured interview and a 5-point questionnaire.
- Reported means: effectiveness 4.7 (σ 0.5), visual design 4.6 (σ 0.6), usability 4.7 (σ 0.5), ease of learning and interaction 4.4 (σ 0.8). The connectivity matrix "received mixed responses": one participant was "not convinced".
- No comparison condition: participants did not do the same tasks with an ordinary diagram, so the study shows that participants liked the tool and leaves open whether it beats a plain circuit drawing.
- The authors' limitations: interaction slows "as circuits scale up to hundreds of qubits"; it depends on Python and Qiskit code; it is "tailored to expert users".

Inference for QuTeX: Quantivine's elision rule (first two, dots, last) is directly usable in print. Its pattern finding is not, because an OpenQASM 2 file has no loops to read.

### A design space for quantum circuit visualizations (IEEE VIS 2026)

Kim and Battle ([arXiv:2607.24042](https://arxiv.org/abs/2607.24042), "Accepted to IEEE VIS 2026 Full Paper"). Read from the arXiv HTML.

- Corpus: 182 static examples from IBM, PennyLane and Google tutorials and docs, conference material and Nature-family journals published after January 2025, collected until no new codes appeared; plus 12 interactive tools (Quantivine, Quirk, IBM Composer, Crumble, QuantumEyes, VIOLET, Muqcs and others).
- Levels of the design space: view (abstraction level; composition such as grids, "circuit-in-circuit" and overview plus detail; layout: traditional, on-machine, node-edge, 3D, animated, small multiples; format: circuit or heatmap, where "heatmap formats represent qubits or gates as colored cells"), component, management (filtering, aggregation, space management), narrative (annotation, attachments such as summary statistics) and interaction.
- Their conclusions that bear on this proposal: they want "ideally a grammar" for circuit pictures that works across toolkits, but do not build one; they name "focus and context techniques and pixel-plotting" as "potentially applicable but less explored"; they say QASM "cannot express other key information, such as qubit layout, fidelity, narrative elements"; and the design space describes what exists, with "task effectiveness" not evaluated.
- An online gallery of the examples is listed in the paper (not opened).

### Other visualization work

- QuantumEyes ([arXiv:2311.07980](https://arxiv.org/abs/2311.07980)), VIOLET ([arXiv:2312.15276](https://arxiv.org/abs/2312.15276)) and VACSEN ([arXiv:2207.14135](https://arxiv.org/abs/2207.14135)) by Ruan et al. are about states, quantum neural networks and noise, on small circuits.
- QuFlow, "Visualizing Parameter Flow in Quantum Circuits" (IEEE SciVis 2018, [DOI 10.1109/SCIVIS.2018.8823602](https://doi.org/10.1109/SCIVIS.2018.8823602)): paywalled; content not checked.
- McGuffin and Robert, half-matrix views of pairwise qubit measures ([arXiv:2510.00895](https://arxiv.org/abs/2510.00895), 2025): about state, and a search excerpt says its difference highlighting is limited to about 8 qubits.
- Bethel et al., viewpoint articles in IEEE Computer Graphics and Applications ([arXiv:2310.04937](https://arxiv.org/abs/2310.04937), 2023; [arXiv:2601.07872](https://arxiv.org/abs/2601.07872), 2026). The 2026 one says "Circuit diagrams indicate where entanglement is introduced but reveal little about its strength" and calls for approaches "that convey structure, behavior, and correlations"; it does not analyse large circuit diagrams.

### Studies of how people read circuit diagrams

I found no controlled study (accuracy or time, against a baseline) of reading quantum circuit diagrams, small or large. The nearest work:

- Think-aloud interviews on how students reason about the CNOT gate ([Plueger, Wilcox and Pollock, Phys. Rev. PER 22, 020145, 2026](https://arxiv.org/abs/2604.16624)): about the gate's meaning, on small circuits.
- Teaching with ZX-style diagrams: Quantum Picturalism, 54 high-school students over 8 weeks, 82 % passed the final exam ([arXiv:2504.01013](https://arxiv.org/abs/2504.01013); the abstract describes no comparison group); and a phenomenographic study of teleportation taught with simplified ZX diagrams, n = 21, which found the diagrams "an accessible entry point" that "does not automatically resolve fundamental conceptual challenges" ([arXiv:2511.21443](https://arxiv.org/abs/2511.21443)).
- An eye-tracking study of a state notation (dimensional circle notation) next to Dirac notation, which found it helped participants "with little experience in quantum physics" ([arXiv:2505.21508](https://arxiv.org/abs/2505.21508)). It concerns states, so it says nothing about circuit diagrams.
- Quantivine's expert evaluation, above.

Inference: whoever proposes a large-circuit notation to the field will be running the first reader study of its kind. That is a cost, and also a contribution the field doesn't have.

## 4. Visualization principles for a static printed figure

A PDF figure has one zoom level, chosen by the author, and no hover, click or animation. The principles below are the ones that survive that.

- Overview first. Shneiderman's "overview first, zoom and filter, then details-on-demand" ([1996](https://doi.org/10.1109/VL.1996.545307)) assumes interaction; in print, the author has to do the zooming and pick the details. Cockburn, Karlson and Bederson's review separates overview plus detail (separate views, such as an inset or a second panel) from focus plus context (one distorted view, such as Furnas's [fisheye](https://doi.org/10.1145/22627.22342)) ([ACM Computing Surveys 41, 2009](https://doi.org/10.1145/1456650.1456652)). Inference: in print, overview plus detail is the safe one (an overview panel and one magnified block); distortion of a circuit's time axis would misstate layer order and spacing.
- Hierarchy and aggregation. Elmqvist and Fekete's guidelines for aggregated views ([IEEE TVCG 16, 2010](https://doi.org/10.1109/TVCG.2009.84); [PDF](https://cs.au.dk/~elm/pdf/hieragg.pdf)): keep an "entity budget"; "Aggregates should convey information about underlying data"; keep them "clean and simple"; make them "distinguishable from data items"; "Beware that abstractions may lie"; and "Aggregate items only so much so that the aggregation is still correctly interpretable". Inference: a ×k box or a named block is an aggregate. G4 says it must look different from an ordinary gate; G5 says a fold that hides varying parameters must say so on the figure.
- Folding repetition. Wattenberg's arc diagrams connect repeated parts of a sequence with arcs; a part repeated n times gets n − 1 arcs where a dot plot gets n², and the paper's most productive use was music (search excerpts of the [InfoVis 2002 paper](https://doi.org/10.1109/INFVIS.2002.1173155); full text not opened). Foote's self-similarity matrix shows repetition in music and audio as blocks on a diagonal ([ACM Multimedia 1999](https://doi.org/10.1145/319463.319472)). Music notation folds repeats with repeat barlines, and handles a pass that ends differently with numbered volta brackets ([Wikipedia, "Repeat sign"](https://en.wikipedia.org/wiki/Repeat_sign)). On the algorithm side, Sequitur finds nested repeats in a sequence and builds a hierarchy of them "in linear time" ([Nevill-Manning and Witten, JAIR 7, 1997](https://doi.org/10.1613/jair.374)). Inference: the volta bracket is a ready answer to "five passes, the last one slightly different", which is exactly the harmony-walk variants.
- Small multiples. Tufte's term for repeating one small design for each slice of the data (Envisioning Information, 1990, chapter "Small multiples", p. 67; The Visual Display of Quantitative Information, 2nd ed., chapter "Data density and small multiples", p. 161; page numbers from Wikipedia's citation and an archive.org contents page, not from the books). Google's Fig. S11 and Stim's timeslice diagrams are small multiples of circuit layers.
- Density views. Keim's pixel-oriented techniques give each data value one small cell, so the most values fit on the page ([IEEE TVCG 6, 2000](https://doi.org/10.1109/2945.841121)). Kim and Battle name pixel-plotting as less explored for circuits.
- Choice of visual channel. Cleveland and McGill found that judgements of position along a common scale are more accurate than judgements of area or shading ([JASA 79, 1984](https://doi.org/10.1080/01621459.1984.10478080)). Inference: in a circuit map, encode what readers must compare (time, qubit) by position, and use colour only for categories such as gate kind.
- Graphs or matrices. For graphs over 20 vertices, matrices beat node-link diagrams on most of seven tasks, path finding excepted ([Ghoniem, Fekete and Castagliola, InfoVis 2004](https://doi.org/10.1109/INFVIS.2004.1); from the abstract via search). A later crowdsourced study revisited the comparison with larger real networks ([Okoe, Jianu and Kobourov, arXiv:1709.00293](https://arxiv.org/abs/1709.00293)). In node-link drawings, edge crossings affect understanding most of the five layout properties Purchase tested ([Graph Drawing 1997](https://doi.org/10.1007/3-540-63938-1_67); from the abstract via search).
- Combining views. Javed and Elmqvist describe juxtaposed, integrated, superimposed, overloaded and nested views ([PacificVis 2012](https://doi.org/10.1109/PacificVis.2012.6183556); pattern names from the abstract and lecture notes; one later paper counts four strategies, so the exact count is unconfirmed). A circuit with a magnified block beside it is juxtaposition; a ×k box containing a circuit is nesting.
- Designing a notation. Moody's "Physics of Notations" gives nine principles for visual notations, including semiotic clarity (one symbol per concept), perceptual discriminability, semantic transparency (appearance suggests meaning), and complexity management, "explicit mechanisms to deal with the complexity of a diagram" ([IEEE TSE 35, 2009](https://doi.org/10.1109/TSE.2009.67); principle names and definitions as tabulated in [arXiv:2304.08654](https://arxiv.org/abs/2304.08654)). Inference: the six repeat marks in section 1 break semiotic clarity across the field, and quantikz has no complexity-management mechanism beyond boxes.

## 5. Candidate schemes

For each: what it shows and hides, precedent, how a reader decodes it, whether LaTeX can draw it, and whether it can be made automatically from an OpenQASM 2 file. The QSound and field examples are applied as inference.

### 5.1 Fold repeated blocks into one block marked ×k

- Shows: one pass at full size, the count, and what comes before and after.
- Hides: differences between passes, and the true length: a ×5 block and a ×500 block take the same space.
- Precedent: strong. Stacked cards (Kandala), (…)^p (Harrigan), numbered braces (Cross), "repeat N times" (Google 2023, Stim), Qiskit's for-loop bracket and `step*5`, Cirq's `(loops=k)`, Kim and Battle's annotated dashed box, music's repeat barlines.
- Decoding: "apply this k times in a row". Inference: "×5" can be misread as five parallel copies; the exponent form (…)^k is the least ambiguous for physicists because it is the algebra (U^k); the label should go outside the box so that the box reads as a group and can't be mistaken for a gate (Elmqvist and Fekete's G4).
- LaTeX: yes. `\gategroup` with a label is enough for a first version; a stacked-cards or bracket-and-exponent mark needs a small TikZ macro on top of quantikz.
- From OpenQASM 2: exact repeats yes. Checked here: a search for back-to-back identical runs of statements finds the harmony walk's 13 statements ×5, starting after the two preparation gates; in "Harmony walk 3" it finds the same ×5 after four statements, with the extra `x` gates outside the fold. Repeats whose angles differ per pass need a fold with a parameter list or symbolic θ_k, and a rule for what counts as "the same" (gate names and qubits equal; angles free). Sequitur-style grammar compression would find nested repeats (a fold inside a fold).
- Applied: the harmony walk becomes preparation, one step ×5, measurement, about a quarter of today's width (section "The problem in numbers").

### 5.2 Named sub-blocks from the file's own `gate` definitions

- Shows: one box per call, labelled with the gate's name, over the qubits it acts on. The body can be drawn once elsewhere in the figure, as a key.
- Hides: the body.
- Precedent: strong. Kandala's U_ENT, `\gate[wires=n]`, qcircuit's `\multigate`, Qiskit (checked here: `Mcx` box), PennyLane templates at `level="top"`, tket's `CircBox`, Quirk's Make Gate, Classiq's function blocks, yquant's `subcircuit`.
- Decoding: familiar. The name has to mean something; a name made by software (as Qiskit exports often have) does not.
- LaTeX: yes, `\gate[wires=n]{\mathrm{name}}`.
- From OpenQASM 2: yes, directly: the definitions are in the file, and QuTeX already keeps them when a circuit is edited (`docs/DECISIONS.md`, 2026-12-06). A rule is needed for gates that are standard under another name: QSound's `mcx` is exactly a three-controlled X (checked), and QuTeX draws it as one; a body that doesn't match its name would be drawn wrongly by meaning and correctly as a box.
- Applied: harmony walk: `mcx` is already drawn by meaning. Inference: the walk's step could itself be named ("coin", "shift") only if the file defined those gates; QSound's export doesn't.

### 5.3 Elision: first passes, dots, last pass

- Shows: the pattern by example, its start and its end.
- Hides: the middle, and the count unless it is written.
- Precedent: Draper's QFT; Cross's break marks; Quantivine's rule (first two, dots, last); quantikz's `\ldots` cells and `\wave` rows; qcircuit's `\cdots`; Kim and Battle's "ellipsis".
- Decoding: the reader infers the rule. Inference: safe when the rule is regular (QFT, the groove's rungs moving one qubit down), unsafe when data varies (every QSound angle differs), which then needs a parameter list or a heat strip.
- LaTeX: yes, with existing quantikz commands.
- From OpenQASM 2: needs "shifted" repeat detection (the same gates on qubits moved by a constant) as well as exact repeats; checked here, a crude version (gate names equal, qubits shifted by a constant, angles ignored) finds the melody's whole ladder as one `ry`/`cx` pair repeated 186 times. On the groove it misses the ladder, because the rungs don't all point the same way: the CX runs from q1 to q0, then q1 to q2, q2 to q3, and again backwards from q6 to q5. A usable detector has to allow for that.
- Applied: groove: wires q0, q1, q2, ⋮, q78, q79 with rungs 1, 2, ..., 79 drawn as first two and last.

### 5.4 Wrapping onto rows

- Shows: every gate at full size.
- Hides: nothing, but breaks wires at each row end; the reader follows them by labels or arrows (Qiskit's text output uses » and «).
- Precedent: Qiskit's `fold` (text and `mpl` only), PennyLane's `max_length`, yquant's `groups`, Kim and Battle's "pagination". I found no wrapped circuit in the papers checked.
- Decoding: like a line of text; easy for a few rows.
- LaTeX: by hand with several `quantikz` environments, or yquant groups; no automatic wrap in quantikz.
- From OpenQASM 2: yes; breaking at a block boundary (5.1) reads better than breaking at a fixed width.
- Applied, inference from the measured sizes: the harmony walk at full size needs at least five rows of about 129 pt, more than the 541 pt text height of an 11pt article page. Wrapping alone suits circuits a few times too wide, and does nothing for 80 qubits (80 wires at about 32 pt each is about 90 cm).

### 5.5 Stage schematic with one magnified block

- Shows: the algorithm's stages as boxes over bundled registers, with one stage (or one pass, or one rung) drawn in full beside or below. This is overview plus detail on paper.
- Hides: the gates of every stage but one, and usually the parameters.
- Precedent: strong in papers. Kim et al.'s one Trotter step plus layer picture, Google's single stabiliser plus small multiples, Fowler's one cycle, Kandala's box and pulse sequence; in tools, PennyLane's `level="top"`, Classiq's collapsed blocks, Quantivine's structure tree.
- Decoding: familiar from algorithm papers; the link between overview and detail must be explicit (a matching label or a connecting bracket).
- LaTeX: yes: quantikz with `\gate[wires=n]`, wire bundles (`b`, `\qwbundle{80}`) and a second quantikz for the detail.
- From OpenQASM 2: partly. Stages can come from `barrier` statements, register boundaries or runs of one gate kind (checked here: the large QSound circuits split cleanly that way into encode, ladder, closing layer, measure). Stage names can't come from the file; the default would be descriptive ("ry on 80 qubits", "79 controlled-RY, q0 to q79").
- Applied: groove becomes four boxes on an 80-qubit bundle, plus one rung (`ry`, `cx`, `ry`, `cx`) drawn on two wires, labelled "×79 down the chain".

### 5.6 Circuit map

Qubits down, layers across, one small mark per gate (shape or colour by kind), multi-qubit gates as thin vertical links, measurements as a mark at the end.

- Shows: the whole circuit, every gate, at a glance: depth, parallelism, idle regions, where the entangling happens, staircases and blocks.
- Hides: parameters (unless colour encodes them), gate identity beyond a handful of kinds, and qubit labels except every k-th.
- Precedent: weak in papers. Kim and Battle's heatmap format and their call for pixel-plotting; Quantivine's colouring of wires by load; Google's "Heatmaps of CZ and qubit involvements"; Keim's pixel-oriented displays. Inference: a piano roll in music software is the same picture (pitch down, time across, a mark per note), which may make it natural for a QSound paper.
- Decoding: needs a legend, and a stated rule for what a "layer" is (each gate placed as early as possible, as Qiskit's depth does, or in file order). Two-qubit links in the same layer that span other rows overlap, so links need a small horizontal offset.
- Sizes, inference from the measured depths: groove is 80 by 257 cells, so 0.49 mm per layer at 360 pt (12.7 cm) wide and about 39 mm tall with square cells; melody 96 by 98; glitch 48 by 50. All fit a column or a page width with cells near half a millimetre or more.
- LaTeX: plain TikZ (one `\fill` per gate, one `\draw` per link: about 800 commands for groove). Compile time not measured.
- From OpenQASM 2: yes, fully; layering is Qiskit's depth computation, marks come from gate names, colours from angles.
- Applied: groove would show one diagonal staircase from top left to bottom right (the ladder, 253 of 257 layers), melody three parallel staircases, glitch three short ones. Inference: that picture says in one glance what the stage schematic says in words.

### 5.7 Small multiples of layers on a qubit layout

- Shows: each layer as a picture of where its gates sit on the qubits' physical or logical layout, in reading order, with any repeat stated once.
- Hides: wire continuity, and anything that needs many panels: one panel per layer means 257 panels for groove.
- Precedent: Google 2023 Fig. S11, Stim's `timeslice-svg`, Kim et al.'s three CNOT layers, Google 2019's coupler patterns.
- Decoding: easy for hardware people; the reader matches qubits by position.
- LaTeX: yes, TikZ.
- From OpenQASM 2: only with coordinates, which QASM 2 can't hold (Kim and Battle make the same point); they would come from a device's coupling map or a computed graph layout. It needs folding first, to bring the number of panels down to one round.
- Applied: suits surface-code rounds and Trotter steps on hardware; not QSound's circuits, whose layout is a line.

### 5.8 Interaction or connectivity graph

- Shows: which qubits interact and how often (as edge width or a matrix cell), and the topology (chain, grid, all-to-all).
- Hides: time order, single-qubit gates; gates on three or more qubits need hyperedges or cliques.
- Precedent: Harrigan's problem graphs, chip pictures in Google and IBM papers, Qiskit's `plot_coupling_map` and `plot_circuit_layout`, Quantivine's matrix; routing compilers work on this graph (SABRE, [Li, Ding and Xie, arXiv:1809.02573](https://arxiv.org/abs/1809.02573)).
- Decoding: familiar as node-link; matrices scale better past about 20 qubits but some readers distrust them (Quantivine's "not convinced").
- LaTeX: TikZ, but the automatic layout library is LuaTeX-only (checked here in `pgflibrarygraphdrawing.code.tex`: "You need to run LuaTeX to use the graph drawing library"), so a generator has to compute positions itself and write coordinates.
- From OpenQASM 2: the graph is trivial to compute; the layout is the work.
- Applied: checked here, groove's graph is one path of 80 qubits, melody three paths of 32, glitch three paths of 16. Inference: a path is better said in one sentence than drawn; this scheme pays off for compiled or hardware-mapped circuits and for algorithms built on a problem graph (QAOA).

### 5.9 Summary statistics

- Shows: exact counts: qubits, gates by kind, two-qubit gates, depth, two-qubit depth, measurements, number of parameters.
- Hides: all structure.
- Precedent: strong: Gidney and Ekerå's tables, QVis, every toolkit's counting function.
- Decoding: trivial, if the counting rules are stated. Checked here: the harmony walk's depth is 52 as written and 388 with its gates expanded to one-qubit gates and CX, so a table must say which gate set it counts in.
- LaTeX: a `tabular` or a caption sentence.
- From OpenQASM 2: yes.
- Inference: it belongs with every other scheme, as a line in the caption and as the text that ACM's `\Description` asks for. For circuits of billions of gates it is the whole figure, as in Gidney and Ekerå.

### 5.10 ZX diagrams

- Shows: the linear map as spiders and wires; after simplification, structure that gates hide, and Pauli rotations as single phase gadgets.
- Hides: after simplification, the time order and the gates; turning a diagram back into a circuit can be #P-hard.
- Precedent: PyZX, the ZX literature, and its first uses in teaching. Rare as the main figure of a circuit in an applied paper (inference; I did not survey this).
- Decoding: needs ZX literacy. No study compares ZX with circuit diagrams for reading large circuits.
- LaTeX: PyZX writes TikZ; layout of a big diagram is the hard part.
- From OpenQASM 2: PyZX reads it, but inlines the file's named gates and rounds radian angles to fractions of π (both from its parser source).
- Applied, inference: an unsimplified ZX diagram of the groove has a spider per rotation and two per CX, so it is no smaller than the circuit, and simplification has little to merge in a ladder of controlled rotations with arbitrary angles. For Trotter, QAOA and VQE layers, phase gadgets are a compact way to show each Pauli term as one object.

### 5.11 A repetition strip

- Shows: where repeats are and how they nest, as arcs or bands under a circuit map or schematic.
- Hides: content.
- Precedent: none in quantum papers; arc diagrams and self-similarity matrices from text and music visualization.
- LaTeX: easy in TikZ. From OpenQASM 2: needs the same repeat detection as 5.1.
- Inference: a small add-on, most useful for QSound-style circuits where repetition is the musical form.

### Comparison

Inference, summarising the entries above. "Fits 4 qubits by 70 gates" means the harmony walk at readable size in an 11pt article.

| Scheme | Precedent in papers | Fits 4 qubits by 70 gates | Fits 80 qubits by 636 gates | LaTeX today | Automatic from OpenQASM 2 | Needs a reader study |
| --- | --- | --- | --- | --- | --- | --- |
| 5.1 Fold ×k | strong, but six different marks | yes | only with 5.3 or 5.5 | `\gategroup`, or a new macro | exact repeats yes; varying ones need a rule | for the mark chosen |
| 5.2 Named blocks | strong | helps | helps if the file defines gates | yes | yes | no |
| 5.3 Elision | strong | yes | yes, for regular patterns | yes | needs shifted-repeat detection | no |
| 5.4 Wrapping | rare in papers | needs a page | no | by hand | yes | no |
| 5.5 Stage schematic plus detail | strong | yes | yes | yes | partly (stage names) | for automatic versions |
| 5.6 Circuit map | weak | yes, but loses labels | yes | TikZ | yes | yes |
| 5.7 Small multiples on a layout | strong for QEC | no | no (needs few layers) | TikZ | needs coordinates and folding | no |
| 5.8 Interaction graph | strong | trivial | trivial for QSound | TikZ, layout computed outside | yes | no |
| 5.9 Statistics | strong | yes | yes | yes | yes | no |
| 5.10 ZX | rare as main figure | maybe | no | via PyZX | yes, losing names | yes |
| 5.11 Repetition strip | none in quantum | add-on | add-on | TikZ | yes | yes |

### Which schemes look most promising

My judgement, from the evidence above:

1. A structured circuit: fold (5.1) plus named blocks (5.2) plus register bundles, drawn in quantikz. It has the strongest precedent, it stays a real circuit diagram that anyone can read, and for exact repeats it can be generated from OpenQASM 2 with no input from the author. It fixes the harmony walk outright (21 % scale to about 81 %). What the field lacks, and a proposal can supply, is one mark for "repeat" with written rules: what the count means, how varying parameters are shown, and how a last pass that differs is shown (a volta-style bracket).
2. A stage schematic with elision and one magnified block (5.5 with 5.3). It is how the best-known large-circuit figures in the field already work (Trotter, QEC, VQE, QAOA), so readers need no teaching, and quantikz can draw it. For QSound's 48 to 96 qubit circuits it shows the four stages and the rung that repeats down each chain. The research risk is automation: finding stages and shifted repeats in a flat file, and naming stages without the author.
3. A circuit map (5.6), with statistics (5.9) in the caption. It is the only scheme here that shows every gate of an 80- or 96-qubit circuit on a page, it can be generated from any OpenQASM 2 file with no structure to find, and it would make visible the ladder that dominates QSound's depth. It is also the least proven: Kim and Battle list pixel-style views as unexplored, so it is the scheme that most needs a reader study before it is proposed as a convention.

## 6. What adoption by the field would take

### A notation spec

- Something written that a reader and a tool can both follow: the marks (repeat, elision, named block, bundle, map glyphs), what each means, and when a generator may use it. quantikz's manual is the closest existing thing; it defines commands and says nothing about what a mark means.
- Semantics that QASM 2 can't carry. Kim and Battle note QASM lacks layout and narrative. Inference: the spec has to choose between detecting structure (no author input; works for exact repeats), letting the author mark it (for example a comment convention in the `.qasm`, which QuTeX keeps in the figure's comments), or reading OpenQASM 3, which has `for` loops ([spec](https://openqasm.com/language/classical.html)) and `box` scopes ([spec](https://openqasm.com/language/delays.html)), and Stim's `REPEAT`.
- Rules for faithfulness, following Elmqvist and Fekete's "abstractions may lie": a fold whose passes differ must say so on the figure; a map must state its layering rule; counts must state their gate set.
- Kim and Battle's call for a toolkit-agnostic grammar is the research framing a proposal could answer.

### A CTAN package

- CTAN wants a README stating the license, PDF documentation with its source, and no generated files ([upload guide](https://ctan.org/help/upload-pkg)). quantikz shows the route: a TikZ library on CTAN, in TeX Live (it is in TeX Live 2026 here) and MiKTeX (`docs/RESEARCH.md`).
- It has to compile on arXiv's TeX. The quantikz source has a comment on a patch that "works on modern systems, but I believe is incompatible with the old version that arXiv is running" (`tikzlibraryquantikz2.code.tex`, line 127), so its author designs around arXiv's installation.
- Inference: a package that extends quantikz (new marks on top of its grid) is easier to adopt than a separate one, because existing figures and habits carry over.

### Toolkit plugins

- Qiskit 2.2.1 defines plugin entry points only for synthesis and transpiler stages (checked here in its `entry_points.txt`), so a new drawer would be a separate Python package that takes a `QuantumCircuit` or a QASM file and writes LaTeX. Earlier requests to change Qiskit's LaTeX output were closed (`docs/RESEARCH.md`).
- Cirq, PennyLane and tket all have their own subcircuit and repeat objects (`CircuitOperation`, templates, `CircBox`), so a converter from each could keep structure that a flat QASM file loses. Not checked further.
- Inference: the generator inside QuTeX and a standalone command-line or Python version of it are the same code; the second is what other authors would use.

### Reader studies

- Munzner's nested model separates checking that a design solves the right problem from checking that its encoding works, with different validation methods for each ([IEEE TVCG 15, 2009](https://doi.org/10.1109/TVCG.2009.111)); Lam et al. sort evaluation studies into seven scenarios ([IEEE TVCG 18, 2012](https://doi.org/10.1109/TVCG.2011.279)).
- What a study would need, inference from the gaps found: a baseline (today's shrunk full circuit, and a hand-drawn schematic); tasks that match what readers do with a figure (how many times does the step repeat, which qubits interact, where is the entangling stage, how many two-qubit gates, what changed between two circuits); accuracy and time; readers from students to experts; circuits from the test set below.

### Journal style constraints

- Widths and text sizes, as in "The problem in numbers": Nature 89 or 183 mm wide, at most 170 mm tall, text 5 to 7 pt; IEEE 3.5 or 7.16 in; APS 8.6 cm columns with capitals at least 2 mm (search excerpt).
- ACM's `acmart` asks for `\Description{...}` in every figure, "intended to be used instead of the image" for readers using voice-over; missing descriptions give a warning (acmart guide, TeX Live 2026 here; [CTAN](https://ctan.org/pkg/acmart)).
- Quantum's `quantumarticle` class defaults to two columns (class file, TeX Live 2026 here).
- arXiv now publishes HTML versions made from the LaTeX source (credited to "the LaTeXML team from NIST") and asks publishers to recommend classes with "supported packages" ([arXiv](https://info.arxiv.org/about/accessible_HTML.html)). Whether quantikz figures come through that conversion was not checked.
- I found no journal style guide that says anything about circuit notation itself.

## 7. Open questions

1. Which repeat mark: ×k label, (…)^k, stacked cards, or numbered braces? A small reader test could settle it; the exponent form has the clearest algebra.
2. When passes differ only in angles (Trotter, QAOA, QSound), is the fold still honest? Options: a parameter table, symbolic θ_k, or a heat strip of angles.
3. Should the author be able to mark structure in the `.qasm` (a comment convention), and should QuTeX read OpenQASM 3 loops and Stim's `REPEAT` when present?
4. What is a layer in a circuit map: as early as possible, as late as possible, or file order? Each draws a different picture of the same circuit.
5. How should stages be named when the file gives no names?
6. Where is the threshold for switching from a structured circuit to a summary view: number of wires, or the printed size of the labels at the venue's width?
7. Does a circuit map need qubit labels at all, and how many?
8. Can the generated figure stay editable LaTeX (QuTeX's round trip keeps the OpenQASM in comments and rebuilds the figure from it), or does a summary view have to be a separate, regenerated figure?
9. Does any of this survive arXiv's HTML conversion and screen readers? The statistics line is the natural basis for an accessible description.
10. What does the QSound paper itself need: the musical form (repeats), the data (angles), or the gate structure? This decides between schemes for the first real use.

### A test set

| Circuit | Where | Size | What it tests |
| --- | --- | --- | --- |
| Harmony walk and its variants 2 to 8 | `tests/fixtures/qsound/` | 4 qubits, 70 to 72 operations | exact fold ×5; a named 4-qubit gate; passes that differ by a few `x` gates |
| Groove, crash groove | `tests/fixtures/qsound/piece.qasm` | 80 qubits, 636 operations, depth 257 | stages; a shifted ladder; data in the angles |
| Melody | same | 96 qubits, 692 operations | three parallel chains (vertical repetition) |
| Glitch | same | 48 qubits, 340 operations | smaller version of the same |
| QFT, n = 29, 63, 160, 320 | [QASMBench](https://github.com/pnnl/QASMBench) (OpenQASM 2, BSD; [ACM TQC](https://doi.org/10.1145/3550488)) | up to 320 qubits | triangular pattern; elision by rule |
| Ising, QuGAN, adder, multiplier, GHZ, W state | QASMBench, large set (28 to 433 qubits) | | mixed structure; Quantivine's benchmark names overlap |
| QFT, QAOA, VQE, random circuits, graph states | [MQT Bench](https://www.cda.cit.tum.de/mqtbench/) ([Quantum 7, 1062](https://doi.org/10.22331/q-2023-07-20-1062)) | 2 to 130 qubits | the same algorithm at four levels: algorithm, target-independent, native gates, mapped to a device; QASM version of the downloads not stated on the page |
| Surface-code memory experiments, d = 3 to 7, r rounds | Stim's generated circuits, exported with `to_qasm(open_qasm_version=2)` | about 2d² qubits | exact repeats with known ground truth (the `REPEAT` count); small multiples |
| Google's 53-qubit random circuits | [Dryad dataset](https://doi.org/10.5061/dryad.k6t1rj8) of Arute et al. | 53 qubits, up to 20 cycles | a circuit with no structure beyond its cycle pattern; format not checked |
| Trotterised Ising on heavy-hex | rebuilt from Kim et al. 2023's description (data at [figshare](https://doi.org/10.6084/m9.figshare.22500355), not opened) | 127 qubits | Trotter steps with three coloured layers |

## Sources

Papers with large-circuit figures:

- Arute et al., "Quantum supremacy using a programmable superconducting processor", Nature 574, 505 (2019): https://doi.org/10.1038/s41586-019-1666-5; supplement https://arxiv.org/abs/1910.11333; data https://doi.org/10.5061/dryad.k6t1rj8
- Cross et al., "Validating quantum computers using randomized model circuits", Phys. Rev. A 100, 032328 (2019): https://doi.org/10.1103/PhysRevA.100.032328; https://arxiv.org/abs/1811.12926
- Draper, "Addition on a quantum computer" (2000): https://arxiv.org/abs/quant-ph/0008033
- Fowler et al., "Surface codes: Towards practical large-scale quantum computation", Phys. Rev. A 86, 032324 (2012): https://doi.org/10.1103/PhysRevA.86.032324; https://arxiv.org/abs/1208.0928
- Gidney and Ekerå, "How to factor 2048 bit RSA integers in 8 hours using 20 million noisy qubits", Quantum 5, 433 (2021): https://doi.org/10.22331/q-2021-04-15-433; https://arxiv.org/abs/1905.09749
- Google Quantum AI, "Suppressing quantum errors by scaling a surface code logical qubit", Nature 614, 676 (2023): https://doi.org/10.1038/s41586-022-05434-1; https://arxiv.org/abs/2207.06431
- Harrigan et al., "Quantum approximate optimization of non-planar graph problems on a planar superconducting processor", Nature Physics 17, 332 (2021): https://doi.org/10.1038/s41567-020-01105-y; https://arxiv.org/abs/2004.04197
- Kandala et al., "Hardware-efficient variational quantum eigensolver for small molecules and quantum magnets", Nature 549, 242 (2017): https://doi.org/10.1038/nature23879; https://arxiv.org/abs/1704.05018
- Kim et al., "Evidence for the utility of quantum computing before fault tolerance", Nature 618, 500 (2023): https://doi.org/10.1038/s41586-023-06096-3

Tools and notation:

- quantikz: https://ctan.org/pkg/quantikz; Kay, "Tutorial on the Quantikz package": https://arxiv.org/abs/1809.03842
- qcircuit: https://github.com/CQuIC/qcircuit
- yquant: https://ctan.org/pkg/yquant
- Qiskit `circuit_drawer`: https://quantum.cloud.ibm.com/docs/en/api/qiskit/qiskit.visualization.circuit_drawer
- Cirq circuits and `CircuitOperation`: https://quantumai.google/cirq/build/circuits; qcircuit export: https://quantumai.google/reference/python/cirq/contrib/qcircuit/circuit_to_latex_using_qcircuit
- PennyLane `draw_mpl`: https://docs.pennylane.ai/en/stable/code/api/pennylane.draw_mpl.html; `draw`: https://docs.pennylane.ai/en/stable/code/api/pennylane.draw.html; `specs`: https://docs.pennylane.ai/en/stable/code/api/pennylane.specs.html
- pytket display: https://docs.quantinuum.com/tket/api-docs/display.html; source https://github.com/CQCL/tket/blob/main/pytket/pytket/circuit/display/__init__.py
- Stim: Gidney, Quantum 5, 497 (2021): https://doi.org/10.22331/q-2021-07-06-497; API reference https://github.com/quantumlib/Stim/blob/main/doc/python_api_reference_vDev.md; file format https://github.com/quantumlib/Stim/blob/main/doc/file_format_stim_circuit.md; timeline drawer https://github.com/quantumlib/Stim/blob/main/src/stim/diagram/timeline/timeline_ascii_drawer.cc
- Quirk: https://github.com/Strilanc/Quirk; gate forge https://github.com/Strilanc/Quirk/blob/master/html/forge.partial.html
- Classiq visualizer: https://docs.classiq.io/user-guide/analysis/visualization-of-quantum-programs; APS March Meeting 2025 abstract (search excerpt only): https://archive.aps.org/smt/2025/mar-t36/8
- OpenQASM 3 loops: https://openqasm.com/language/classical.html; `box`: https://openqasm.com/language/delays.html
- PyZX: Kissinger and van de Wetering, EPTCS 318 (2020): https://arxiv.org/abs/1904.04735; docs https://pyzx.readthedocs.io/en/latest/representations.html and https://pyzx.readthedocs.io/en/latest/api.html; parser https://github.com/zxcalc/pyzx/blob/master/pyzx/circuit/qasmparser.py
- van de Wetering, "ZX-calculus for the working quantum computer scientist": https://arxiv.org/abs/2012.13966
- Carette, Horsman and Perdrix, "SZX-calculus: Scalable graphical quantum reasoning": https://arxiv.org/abs/1905.00041
- Cowtan et al., "Phase gadget synthesis for shallow circuits": https://arxiv.org/abs/1906.01734
- de Beaudrap, Kissinger and van de Wetering, "Circuit extraction for ZX-diagrams can be #P-hard": https://arxiv.org/abs/2202.09194
- Li, Ding and Xie, "Tackling the qubit mapping problem for NISQ-era quantum devices": https://arxiv.org/abs/1809.02573

Visualization research on quantum circuits:

- Wen et al., "Quantivine": https://arxiv.org/abs/2307.08969; https://doi.org/10.1109/TVCG.2023.3327148
- Kim and Battle, "A design space for quantum circuit visualizations": https://arxiv.org/abs/2607.24042
- Ruan et al., QuantumEyes: https://arxiv.org/abs/2311.07980; VIOLET: https://arxiv.org/abs/2312.15276; VACSEN: https://arxiv.org/abs/2207.14135
- Lin, Hao and Sun, "QuFlow" (not read): https://doi.org/10.1109/SCIVIS.2018.8823602
- McGuffin and Robert, "Visualizing quantum circuits: state vector difference highlighting and the half-matrix": https://arxiv.org/abs/2510.00895
- Chae, Steed and Humble, "Visual analytics of performance of quantum computing systems and circuit optimization": https://arxiv.org/abs/2409.06159
- Bethel et al., "Quantum computing and visualization: a disruptive technological change ahead": https://arxiv.org/abs/2310.04937; Bethel, Van Beeumen and Perciano, "Quantum computing and visualization research challenges and opportunities": https://arxiv.org/abs/2601.07872

Studies of learners and readers:

- Plueger, Wilcox and Pollock, "Can a CNOT gate affect the control qubit?": https://arxiv.org/abs/2604.16624
- Dündar-Coecke, Puca and Yeh, "Making the quantum world accessible to young learners through Quantum Picturalism": https://arxiv.org/abs/2504.01013
- Kilde-Westberg, Johansson and Pearson, "Making sense of quantum teleportation": https://arxiv.org/abs/2511.21443
- Bley, Rexigel and Arias, "Visualization enhances problem solving in multi-qubit systems": https://arxiv.org/abs/2505.21508

Visualization principles:

- Cleveland and McGill, "Graphical perception", JASA 79, 531 (1984): https://doi.org/10.1080/01621459.1984.10478080
- Cockburn, Karlson and Bederson, "A review of overview+detail, zooming, and focus+context interfaces", ACM Computing Surveys 41 (2009): https://doi.org/10.1145/1456650.1456652
- Elmqvist and Fekete, "Hierarchical aggregation for information visualization", IEEE TVCG 16, 439 (2010): https://doi.org/10.1109/TVCG.2009.84; PDF https://cs.au.dk/~elm/pdf/hieragg.pdf
- Foote, "Visualizing music and audio using self-similarity", ACM Multimedia 1999: https://doi.org/10.1145/319463.319472
- Furnas, "Generalized fisheye views", CHI 1986: https://doi.org/10.1145/22627.22342
- Ghoniem, Fekete and Castagliola, "A comparison of the readability of graphs using node-link and matrix-based representations", InfoVis 2004: https://doi.org/10.1109/INFVIS.2004.1
- Javed and Elmqvist, "Exploring the design space of composite visualization", PacificVis 2012: https://doi.org/10.1109/PacificVis.2012.6183556
- Keim, "Designing pixel-oriented visualization techniques", IEEE TVCG 6, 59 (2000): https://doi.org/10.1109/2945.841121
- Lam et al., "Empirical studies in information visualization: seven scenarios", IEEE TVCG 18, 1520 (2012): https://doi.org/10.1109/TVCG.2011.279
- Moody, "The 'physics' of notations", IEEE TSE 35, 756 (2009): https://doi.org/10.1109/TSE.2009.67; principles as tabulated in https://arxiv.org/abs/2304.08654
- Munzner, "A nested model for visualization design and validation", IEEE TVCG 15, 921 (2009): https://doi.org/10.1109/TVCG.2009.111
- Nevill-Manning and Witten, "Identifying hierarchical structure in sequences: a linear-time algorithm", JAIR 7, 67 (1997): https://doi.org/10.1613/jair.374
- Okoe, Jianu and Kobourov, "Revisited experimental comparison of node-link and matrix representations": https://arxiv.org/abs/1709.00293
- Purchase, "Which aesthetic has the greatest effect on human understanding?", Graph Drawing 1997, LNCS 1353, 248: https://doi.org/10.1007/3-540-63938-1_67
- Shneiderman, "The eyes have it", IEEE Symposium on Visual Languages 1996, 336: https://doi.org/10.1109/VL.1996.545307
- Tufte, Envisioning Information (Graphics Press, 1990), "Small multiples", p. 67; The Visual Display of Quantitative Information, 2nd ed. (Graphics Press, 2001), "Data density and small multiples", p. 161 (pages not checked in the books)
- Wattenberg, "Arc diagrams: visualizing structure in strings", InfoVis 2002, 110: https://doi.org/10.1109/INFVIS.2002.1173155
- "Repeat sign", Wikipedia: https://en.wikipedia.org/wiki/Repeat_sign

Benchmarks:

- Li et al., "QASMBench", ACM Transactions on Quantum Computing 4 (2023): https://doi.org/10.1145/3550488; https://github.com/pnnl/QASMBench
- Quetschlich, Burgholzer and Wille, "MQT Bench", Quantum 7, 1062 (2023): https://doi.org/10.22331/q-2023-07-20-1062; https://www.cda.cit.tum.de/mqtbench/

Publishing:

- Nature figure guide: https://research-figure-guide.nature.com/figures/preparing-figures-our-specifications/ and https://research-figure-guide.nature.com/figures/building-and-exporting-figure-panels/
- IEEE Author Center, graphics size: https://journals.ieeeauthorcenter.ieee.org/create-your-ieee-journal-article/create-graphics-for-your-article/resolution-and-size/
- APS information for contributors (refused automated fetch; seen as search excerpts): https://journals.aps.org/prl/info/infoL.html
- acmart: https://ctan.org/pkg/acmart; quantumarticle: https://ctan.org/pkg/quantumarticle
- arXiv accessible HTML: https://info.arxiv.org/about/accessible_HTML.html
- CTAN upload guide: https://ctan.org/help/upload-pkg
