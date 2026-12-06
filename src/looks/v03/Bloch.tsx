// Round 1 of v0.3: a Bloch sphere's state, typed or taken from one qubit of a
// circuit at a chosen step. Look A edits it in a panel on the block; look B in
// a dock along the window's foot, as the circuit editor is, with the sphere
// beside it. The numbers are Qiskit's (make_data.py): the typed state's Bloch
// vector, and each qubit's after each gate of Figure 2, from its reduced
// density matrix.

import type { Editor } from '@tiptap/core';
import { Check, Orbit } from 'lucide-react';
import { mathHtml } from '../../editor/katex.ts';
import type { RoundData } from './parts.tsx';
import { PdfPicture, Select, blochPicture, useFile, useRound } from './parts.tsx';
import { hasScene } from './flag.ts';
import { setLook } from './store.ts';
import { numbersKey } from '../../editor/plugins.ts';

const Tex = ({ src, className }: { src: string; className?: string }) => <span className={className} dangerouslySetInnerHTML={{ __html: mathHtml(src, false) ?? src }} />;

// An angle as LaTeX: a simple fraction of π when it is one.
function angle(rad: number): string {
  const f = rad / Math.PI;
  for (let d = 1; d <= 12; d++) {
    const n = Math.round(f * d);
    if (Math.abs(f * d - n) < 1e-9) {
      if (n === 0) return '0';
      const top = n === 1 ? '\\pi' : n === -1 ? '-\\pi' : `${n}\\pi`;
      return d === 1 ? top : `${top}/${d}`;
    }
  }
  return rad.toFixed(3);
}
const num = (x: number) => (Math.abs(x) < 5e-3 ? '0.00' : x.toFixed(2)).replace('-', '−');
const vector = (v: number[]) => `(${v.map(num).join(', ')})`;
const length = (v: number[]) => Math.hypot(...v);

const PRESETS = ['\\ket{0}', '\\ket{1}', '\\ket{+}', '\\ket{-}', '\\ket{+i}', '\\ket{-i}'];

const GATE_NAMES: Record<string, string> = { h: 'H', x: 'X', ccx: 'Toffoli' };
const stepName = (s: RoundData['steps'][number]) => `${GATE_NAMES[s.gate] ?? s.gate} on ${s.qubits.map((q) => `q${q}`).join(', ')}`;

export function BlochState({ data, fromCircuit, figure = '2' }: { data: RoundData; fromCircuit: boolean; figure?: string }) {
  const typed = data.typed_state.bloch;
  const pick = data.from_circuit;
  const steps = data.steps;
  return (
    <div className="look-bloch-state">
      <div className="look-seg" role="radiogroup" aria-label="The state comes from">
        <button type="button" tabIndex={0} role="radio" aria-checked={!fromCircuit} onMouseDown={(e) => e.preventDefault()}>
          Type a state
        </button>
        <button type="button" tabIndex={0} role="radio" aria-checked={fromCircuit} onMouseDown={(e) => e.preventDefault()}>
          From a circuit
        </button>
      </div>
      {fromCircuit ? (
        <>
          <div className="field-row">
            <Select label="Circuit" value={`Figure ${figure}`} />
            <Select label="Qubit" value={`q${pick.qubit}`} />
          </div>
          <label className="field">
            <span>
              After gate {steps.length} of {steps.length}: {stepName(steps[steps.length - 1])}, before the measurements
            </span>
            <input type="range" tabIndex={0} min={0} max={steps.length} value={steps.length} readOnly className="look-range" />
          </label>
          <div className="look-steps" aria-hidden>
            {steps.map((s, i) => (
              <span key={s.after} className={i === steps.length - 1 ? 'on' : undefined}>
                {GATE_NAMES[s.gate] ?? s.gate}
                <sub>{s.qubits.join('')}</sub>
              </span>
            ))}
          </div>
          <p className="look-readout-line">
            Bloch vector <b>{vector(pick.bloch)}</b>, length {num(length(pick.bloch))}: inside the sphere, as q{pick.qubit} is entangled with the other qubits.
          </p>
        </>
      ) : (
        <>
          <label className="field">
            <span>State, typed as you would a ket</span>
            <input type="text" tabIndex={0} readOnly className="mono" value="(|0> + e^(i pi/4)|1>)/sqrt(2)" />
          </label>
          <div className="look-state-shown">
            <Tex src={`\\ket{\\psi} = ${data.typed_state.latex}`} />
          </div>
          <p className="look-readout-line">
            <Tex src={`\\theta = ${angle(Math.acos(typed[2]))},\\ \\varphi = ${angle(Math.atan2(typed[1], typed[0]))}`} />. Bloch vector <b>{vector(typed)}</b>, on the sphere: a pure state.
          </p>
          <div className="look-presets" role="group" aria-label="Common states">
            {PRESETS.map((p) => (
              <button key={p} type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(e) => e.preventDefault()}>
                <Tex src={p} />
              </button>
            ))}
          </div>
        </>
      )}
      <p className="look-python muted">Drawn by Qiskit {data.made_with.qiskit}, with the Python in ~/anaconda3/envs/qiskit_jupyter</p>
    </div>
  );
}

// Look B: the dock along the window's foot.
export function BlochDock({ editor }: { editor: Editor }) {
  const round = useRound();
  const fromCircuit = hasScene('fromcircuit');
  const pdf = useFile(blochPicture(fromCircuit));
  const labels = numbersKey.getState(editor.state)?.numbers.labels;
  if (!round) return null;
  const v = fromCircuit ? round.data.from_circuit.bloch : round.data.typed_state.bloch;
  return (
    <section className="ce ce-dock look-bloch-dock" aria-label="Bloch sphere">
      <div className="ce-bar">
        <Orbit size={16} aria-hidden />
        <span className="pane-title" data-kind="Bloch sphere">
          Bloch sphere
        </span>
        <span className="muted">Figure {labels?.get('fig:bloch') ?? ''}</span>
        <div className="spacer" />
        <span className="ce-note">Drawn by Qiskit {round.data.made_with.qiskit}</span>
        <button type="button" tabIndex={0} className="text-btn primary" onClick={() => setLook({ blochDock: false })}>
          <Check size={14} aria-hidden /> Done
        </button>
      </div>
      <div className="ce-body">
        <div className="look-dock-left">
          <BlochState data={round.data} fromCircuit={fromCircuit} figure={labels?.get('fig:grover-3q') ?? ''} />
        </div>
        <div className="look-dock-sphere">
          {pdf && <PdfPicture pdf={pdf} width={250} label="Preview of the Bloch sphere, drawn by Qiskit" />}
          <div className="look-dock-vec">
            <Tex src={`(x, y, z) = ${vector(v).replace(/−/g, '-')}`} />
          </div>
        </div>
      </div>
    </section>
  );
}
