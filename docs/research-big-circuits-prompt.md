# Prompt: carrying the big-circuit research on in a Claude chat

Written 2026-12-06 for Ryan to paste into a new chat on claude.ai, with these files attached:

- `docs/research-big-circuits.md` (the research)
- `tests/fixtures/qsound/piece.qasm` (QSound's download of one piece)
- `tests/fixtures/circuits.tex` (how QuTeX writes a circuit figure)

The prompt:

---

I'm building QuTeX, an open-source (MIT) Mac app that's like Microsoft Word for LaTeX papers, with quantum tools. You write in blocks, each block exports clean LaTeX, and the app compiles to PDF. Its circuit block stores a circuit as OpenQASM 2 (the format exported by QSound, the quantum-music project my circuits come from) and draws it with quantikz. I'm also writing a short paper on quantum algorithms and music harmony, and its circuit figures are the first real use.

The problem: some circuits are too big for a figure. QuTeX shrinks a wide circuit to the text width. For QSound's harmony walk (4 qubits, 70 operations) that means 21% of full size, so its labels print at about 2 pt. QSound's other circuits have 48 to 96 qubits and can't be drawn gate by gate at all.

I asked for research first, because I want to treat this as a proposal to change how the field draws large circuits, not a feature tweak. The research is attached. In short:

- Papers already fold repeated steps, but each in its own way, and neither quantikz nor qcircuit has a repeat notation.
- The academic work is thin and has no reader studies.
- The three most promising schemes: (1) a structured circuit, with repeats drawn once and marked ×k and the file's own gate definitions as named boxes; (2) a stage schematic with one block magnified; (3) a circuit map, one small mark per gate, for circuits with no structure to find.

Where things stand: it's on hold in the app, which keeps shrinking wide circuits for now. I'm going to read further, and maybe write to some of the people in the research, before coming back to it.

What's attached:

- research-big-circuits.md: the research, with its sources, 11 schemes compared, what adoption would take, open questions and a test set. Each claim is marked as checked in a source, run on my Mac, or inference, and it ends with a list of what couldn't be verified.
- piece.qasm: QSound's download of one piece: Groove (80 qubits), Melody (96), Glitch (48), Crash groove (80) and six harmony walks (4 qubits), each after a `// name` comment.
- circuits.tex: a test file showing how QuTeX writes a circuit figure: the OpenQASM in comment lines, then the quantikz. The harmony walk is `fig:harmony-walk`.

What I'd like help with:

1. A reading plan: which sources to read first and what to look for in each, starting with the ones the research couldn't fully check.
2. Who to contact and why: for each person or group, what I'd ask them and what I could offer (QSound's circuits as test cases, QuTeX as a place to try a notation). Then short, plain first emails I can edit.
3. Sharpening the proposal: what a written "repeat" notation would have to define (exact and shifted repeats, a last pass that differs, how it reads in black and white at 5 pt), and what would get the field to use it (a CTAN package, generators that read OpenQASM, journals' figure rules).
4. A small reader study I could realistically run, to test whether a folded or summary drawing reads as well as the full circuit.

How to work with me: keep to what the sources say, and say when something is your own reasoning. Don't invent papers, quotes or numbers; if you're not sure a source exists or says something, tell me to check it. Use plain words and short sentences. Ask me before going deep in one direction.
