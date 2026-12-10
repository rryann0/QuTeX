// A Bloch sphere's state and settings (docs/SPEC.md, "Bloch sphere"; round
// 1's look A, his pick of 2026-12-06), shared by Page's panels on the block
// and Three panes' Selected block.
//
// The state is typed as a ket, or taken from one qubit of a circuit in the
// document after a chosen gate. A typed state is used on Return or on leaving
// its box; the gate slider's place when it is let go. Then the vector
// changes, and the sphere is drawn again (blochDrawing.ts).

import { useContext, useId, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import type { BlochState, Vec3 } from '../latex/model.ts';
import { mathHtml } from '../editor/katex.ts';
import { COMMON_STATES, anglesLatex, lengthOf, readState, vectorShown } from '../bloch/state.ts';
import { BLOCH_MAX_QUBITS, blochSteps, stepName } from '../sim/bloch.ts';
import { readQasm } from '../circuit/qasm.ts';
import { listGate } from '../circuit/edit.ts';
import { blochFromKept, changeBloch, circuitChoices } from '../editor/bloch.ts';
import type { CircuitChoice } from '../editor/bloch.ts';
import { numbersKey } from '../editor/plugins.ts';
import { CircuitContext } from '../editor/views/circuitContext.ts';
import { downloadOwn, drawnBy, offersOwn, ownOffer, ownUnderway, stopOwn, usePythonStatus } from './pythonStatus.ts';
import type { OwnPython, PythonStatus } from '../file/python.ts';
import { FigureFields } from './CircuitFields.tsx';
import { FileLine, WidthSlider } from './ImageFields.tsx';
import type { ImageAttrs } from './ImageFields.tsx';

export interface BlochAttrs extends ImageAttrs {
  marker: string;
  state: BlochState;
  vector: Vec3;
}

export const blochAttrs = (a: Record<string, unknown>): BlochAttrs => ({
  id: a.id as string,
  path: a.path as string,
  width: a.width as number | null,
  unit: a.unit as ImageAttrs['unit'],
  label: a.label as string | null,
  placement: a.placement as string | null,
  wide: a.wide as boolean,
  marker: a.marker as string,
  state: a.state as BlochState,
  vector: a.vector as Vec3,
});

const keep = (e: React.MouseEvent) => e.preventDefault();

// LaTeX we wrote ourselves, set by KaTeX.
export function Tex({ src }: { src: string }) {
  const html = mathHtml(src, false);
  return html ? <span className="bloch-tex" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{src}</code>;
}

// "Bloch vector (0.71, 0.71, 0.00), on the sphere: a pure state."
function whereLine(v: Vec3, qubit: number | null): string {
  const length = lengthOf(v);
  if (length > 1 - 1e-6) return qubit === null ? 'on the sphere: a pure state.' : `on the sphere: q${qubit} isn’t entangled with the other qubits.`;
  if (length < 1e-6) return `at the centre, as q${qubit} is entangled as much as it can be.`;
  return `length ${length.toFixed(2)}: inside the sphere, as q${qubit} is entangled with the other qubits.`;
}

// "Figure 2", or the label when the circuit has no number, or "Circuit 1".
function circuitName(c: CircuitChoice, figure: Map<string, string> | undefined, i: number): string {
  const n = figure?.get(c.id);
  return n ? `Figure ${n}` : (c.label ?? `Circuit ${i + 1}`);
}

// ---- The state ------------------------------------------------------------------

export function BlochStateFields({ editor, attrs, autoFocus = false }: { editor: Editor; attrs: BlochAttrs; autoFocus?: boolean }) {
  const fromCircuit = 'from' in attrs.state;
  // The tab shows where the state comes from, but "From a circuit" with no
  // circuit to take it from shows why, and changes nothing.
  const [asked, setAsked] = useState<'typed' | 'circuit' | null>(null);
  const tab = asked ?? (fromCircuit ? 'circuit' : 'typed');
  if (asked && asked === (fromCircuit ? 'circuit' : 'typed')) setAsked(null);
  const [lastTyped, setLastTyped] = useState('typed' in attrs.state ? attrs.state.typed : '|0>');
  const circuits = useEditorState({ editor, selector: ({ editor: e }) => circuitChoices(e.state), equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  const status = usePythonStatus();

  const toTyped = () => {
    const typed = 'typed' in attrs.state ? attrs.state.typed : lastTyped;
    const read = readState(typed);
    if ('error' in read) return;
    changeBloch(editor.view, attrs.id, { state: { typed }, vector: read.vector });
  };
  const toCircuit = () => {
    if ('typed' in attrs.state) setLastTyped(attrs.state.typed);
    // The circuit nearest above the sphere, else the first below it.
    let pick: CircuitChoice | null = null;
    let passed = false;
    editor.state.doc.forEach((n) => {
      if (n.attrs.id === attrs.id) passed = true;
      else if (n.type.name === 'circuit' && (!passed || !pick)) pick = circuits.find((c) => c.id === n.attrs.id) ?? pick;
    });
    const c = pick as CircuitChoice | null;
    if (!c) return setAsked('circuit');
    const read = readQasm(c.qasm);
    if ('error' in read || read.circuit.qubits > BLOCH_MAX_QUBITS) return setAsked('circuit');
    const after = blochSteps(read.circuit).steps.length;
    const got = blochFromKept(c.qasm, 0, after);
    if ('error' in got) return setAsked('circuit');
    changeBloch(editor.view, attrs.id, { state: { from: c.marker, qubit: 0, after }, vector: got.vector });
  };

  return (
    <div className="bloch-state">
      <div className="seg-tabs" role="radiogroup" aria-label="The state comes from">
        <button type="button" tabIndex={0} role="radio" aria-checked={tab === 'typed'} onMouseDown={keep} onClick={() => (fromCircuit ? toTyped() : setAsked(null))}>
          Type a state
        </button>
        <button type="button" tabIndex={0} role="radio" aria-checked={tab === 'circuit'} onMouseDown={keep} onClick={() => (fromCircuit ? setAsked(null) : toCircuit())}>
          From a circuit
        </button>
      </div>
      {tab === 'typed' && 'typed' in attrs.state && <TypedFields key={attrs.id} editor={editor} attrs={attrs} typed={attrs.state.typed} autoFocus={autoFocus} />}
      {tab === 'circuit' && 'from' in attrs.state && <CircuitFields editor={editor} attrs={attrs} from={attrs.state} circuits={circuits} />}
      {tab === 'circuit' && !fromCircuit && (
        <p className="bloch-why">
          {circuits.length
            ? `A Bloch sphere is taken from a circuit of up to ${BLOCH_MAX_QUBITS} qubits, with no error in its OpenQASM.`
            : 'There is no circuit in the document to take a qubit from. Put one in with the toolbar’s Circuit button.'}
        </p>
      )}
      <p className="bloch-python">
        {ownUnderway(status) ??
          drawnBy(status) ??
          (!status
            ? 'Looking for Python with Qiskit…'
            : status.choice === 'own'
              ? 'QuTeX’s own Python, picked in Settings, isn’t downloaded yet: the sphere is drawn once it is.'
              : 'No Python with Qiskit found yet: the sphere is drawn once there is one.')}
      </p>
    </div>
  );
}

function TypedFields({ editor, attrs, typed, autoFocus }: { editor: Editor; attrs: BlochAttrs; typed: string; autoFocus: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const hint = useId();
  // Undo, or the other panel, may change the state meanwhile.
  const [was, setWas] = useState(typed);
  if (was !== typed) {
    setWas(typed);
    setDraft(null);
    setProblem(null);
  }
  const text = draft ?? typed;
  const preview = readState(text);
  const use = (value: string) => {
    const read = readState(value);
    if ('error' in read) return setProblem(read.error);
    setProblem(null);
    setDraft(null);
    changeBloch(editor.view, attrs.id, { state: { typed: value.trim() }, vector: read.vector });
  };
  return (
    <>
      <label className="field">
        <span>State, typed as you would a ket</span>
        <input
          type="text"
          tabIndex={0}
          name="state"
          className="mono"
          spellCheck={false}
          autoComplete="off"
          // A new sphere's state, as the panel opens on it.
          autoFocus={autoFocus}
          value={text}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? hint : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setProblem(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (draft !== null) use(draft);
            }
          }}
          onBlur={() => draft !== null && draft.trim() !== typed && use(draft)}
        />
        {problem && (
          <span className="field-problem" id={hint}>
            {problem}
          </span>
        )}
      </label>
      {'latex' in preview && (
        <div className="bloch-shown">
          <Tex src={`\\ket{\\psi} = ${preview.latex}`} />
        </div>
      )}
      <p className="bloch-readout">
        <Tex src={anglesLatex(attrs.vector)} />. Bloch vector <b>{vectorShown(attrs.vector)}</b>, {whereLine(attrs.vector, null)}
      </p>
      <div className="bloch-presets" role="group" aria-label="Common states">
        {COMMON_STATES.map((s) => (
          <button
            key={s.typed}
            type="button"
            tabIndex={0}
            className="text-btn bordered"
            aria-pressed={typed === s.typed}
            aria-label={`Use ${s.typed}`}
            title={`Use ${s.typed}`}
            onMouseDown={keep}
            onClick={() => use(s.typed)}
          >
            <Tex src={s.latex} />
          </button>
        ))}
      </div>
    </>
  );
}

function CircuitFields(props: { editor: Editor; attrs: BlochAttrs; from: Extract<BlochState, { from: string }>; circuits: CircuitChoice[] }) {
  const { editor, attrs, from, circuits } = props;
  const figure = useEditorState({ editor, selector: ({ editor: e }) => numbersKey.getState(e.state)?.numbers.figure, equalityFn: (a, b) => JSON.stringify([...(a ?? [])]) === JSON.stringify([...(b ?? [])]) });
  const [moving, setMoving] = useState<number | null>(null);
  const chosen = circuits.find((c) => c.marker === from.from);
  const read = chosen ? readQasm(chosen.qasm) : null;
  const circuit = read && !('error' in read) ? read.circuit : null;
  const { steps, end } = circuit ? blochSteps(circuit) : { steps: [], end: null };
  const after = moving ?? from.after;
  const set = (c: CircuitChoice, qubit: number, gates: number | 'all') => {
    const r = readQasm(c.qasm);
    if ('error' in r) return;
    const n = gates === 'all' ? blochSteps(r.circuit).steps.length : gates;
    const got = blochFromKept(c.qasm, qubit, n);
    if ('error' in got) return;
    changeBloch(editor.view, attrs.id, { state: { from: c.marker, qubit, after: n }, vector: got.vector });
  };
  const commit = () => {
    if (moving === null || !chosen) return;
    setMoving(null);
    if (moving !== from.after) set(chosen, from.qubit, moving);
  };
  const shownAfter = moving === null ? attrs.vector : (() => {
    const got = chosen && blochFromKept(chosen.qasm, from.qubit, moving);
    return got && !('error' in got) ? got.vector : attrs.vector;
  })();
  const where =
    after === 0
      ? 'Before any gate'
      : `After gate ${after} of ${steps.length}: ${steps[after - 1] ? stepName(steps[after - 1]) : ''}${after === steps.length && end ? `, before the ${end === 'measure' ? 'measurements' : 'reset'}` : ''}`;
  return (
    <>
      <div className="field-row">
        <label className="field">
          <span>Circuit</span>
          <select
            name="circuit"
            value={chosen?.marker ?? ''}
            onChange={(e) => {
              const c = circuits.find((x) => x.marker === e.target.value);
              if (c) set(c, 0, 'all');
            }}
          >
            {!chosen && <option value="">{from.from}, not in the document</option>}
            {circuits.map((c, i) => (
              <option key={c.id} value={c.marker}>
                {circuitName(c, figure, i)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Qubit</span>
          <select name="qubit" value={from.qubit} disabled={!circuit} onChange={(e) => chosen && set(chosen, Number(e.target.value), from.after)}>
            {Array.from({ length: circuit?.qubits ?? from.qubit + 1 }, (_, q) => (
              <option key={q} value={q}>
                q{q}
              </option>
            ))}
          </select>
        </label>
      </div>
      {circuit && circuit.qubits > BLOCH_MAX_QUBITS && (
        <p className="bloch-why">This circuit has {circuit.qubits} qubits; a Bloch sphere is taken from a circuit of up to {BLOCH_MAX_QUBITS}.</p>
      )}
      {circuit && circuit.qubits <= BLOCH_MAX_QUBITS && (
        <>
          <label className="field">
            <span>{where}</span>
            <input
              type="range"
              tabIndex={0}
              name="after"
              className="bloch-range"
              min={0}
              max={steps.length}
              value={after}
              aria-valuetext={where}
              onChange={(e) => setMoving(Number(e.target.value))}
              onPointerUp={commit}
              onKeyUp={commit}
              onBlur={commit}
            />
          </label>
          {steps.length > 0 && steps.length <= 60 && (
            <div className="bloch-steps" role="group" aria-label="Gates">
              {steps.map((o, i) => (
                <button
                  key={i}
                  type="button"
                  tabIndex={-1}
                  className={i + 1 === after ? 'on' : undefined}
                  title={`After ${stepName(o)}`}
                  onMouseDown={keep}
                  onClick={() => chosen && set(chosen, from.qubit, i + 1)}
                >
                  {listGate.get(o.gate)?.short ?? o.gate}
                  <sub>{o.qubits.join('')}</sub>
                </button>
              ))}
            </div>
          )}
          <p className="bloch-readout">
            Bloch vector <b>{vectorShown(shownAfter)}</b>, {whereLine(shownAfter, from.qubit)}
          </p>
        </>
      )}
    </>
  );
}

// ---- No Python ---------------------------------------------------------------------

// In the sphere's place while there is no Python with Qiskit to draw it:
// QuTeX's own Python offered first (v0.5 step 5), unless Settings says to use
// the user's own only, or the one picked there can't be used.
export function NoPython({ problem }: { problem: string | null }) {
  const ctx = useContext(CircuitContext);
  const status = usePythonStatus();
  if (offersOwn(status) && !problem) return <OwnPythonBox status={status} />;
  return (
    <div className="bloch-nopython" role="note">
      <p className="bloch-np-h">Bloch spheres are drawn by Python, with Qiskit.</p>
      <p>{problem ?? 'QuTeX looked for a Python with Qiskit and matplotlib and found none. Install Qiskit, then pick its Python here or in Settings.'}</p>
      <div className="insp-actions">
        <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={keep} onClick={() => ctx?.bloch.choosePython()}>
          Choose Python…
        </button>
        <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={keep} onClick={() => ctx?.bloch.installPage()}>
          How to install Qiskit
        </button>
      </div>
      <p className="muted">The state is kept in the file, so the sphere is drawn once Python is found.</p>
    </div>
  );
}

// QuTeX's own Python offered in the sphere's place; nothing is downloaded
// before Download Python is pressed (his pick of 2026-12-09). Then its
// download, with Stop, and its setting up.
function OwnPythonBox({ status }: { status: PythonStatus & { own: OwnPython } }) {
  const ctx = useContext(CircuitContext);
  const own = status.own;
  const underway = ownUnderway(status);
  const [why, setWhy] = useState<string | null>(null);
  const run = (job: () => Promise<string | null>) => void job().then(setWhy);
  if (underway)
    return (
      <div className="bloch-nopython own" role="status">
        <p className="bloch-np-h">{underway}</p>
        {own.state === 'downloading' && (
          <>
            <progress className="own-progress" max={own.size} value={own.got} aria-label="QuTeX’s own Python downloaded" />
            <div className="insp-actions">
              <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={keep} onClick={() => run(stopOwn)}>
                Stop
              </button>
            </div>
          </>
        )}
        <p className="muted">Every sphere in the document is drawn once it’s ready. Qiskit code waits for it too.</p>
      </div>
    );
  return (
    <div className="bloch-nopython own" role="note">
      <p className="bloch-np-h">Bloch spheres are drawn by Python, with Qiskit.</p>
      <p>{ownOffer(status, 'QuTeX found no Python with Qiskit on this Mac.')}</p>
      {why && <p className="field-problem">{why}</p>}
      <div className="insp-actions">
        <button type="button" tabIndex={0} className="text-btn primary" onMouseDown={keep} onClick={() => run(downloadOwn)}>
          {own.state === 'failed' ? 'Download again' : 'Download Python'}
        </button>
        <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={keep} onClick={() => ctx?.bloch.choosePython()}>
          Choose Python…
        </button>
        <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={keep} onClick={() => ctx?.bloch.installPage()}>
          How to install Qiskit
        </button>
      </div>
      <p className="muted">The state is kept in the file, so the sphere is drawn once Python is there.</p>
    </div>
  );
}

// ---- Settings ----------------------------------------------------------------------

// Page's Settings panel: Label and Placement, the width, and the file.
export function BlochSettings({ editor, attrs }: { editor: Editor; attrs: BlochAttrs }) {
  return (
    <>
      <FigureFields editor={editor} attrs={attrs} />
      <WidthSlider editor={editor} attrs={attrs} />
      <FileLine path={attrs.path} />
    </>
  );
}
