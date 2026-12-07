# The results QuTeX's simulator is checked against (tests/sim.test.ts), made
# by Qiskit and Qiskit Aer. Run with the Python that has both:
#   ~/anaconda3/envs/qiskit_jupyter/bin/python scripts/sim/make_reference.py
# Writes tests/fixtures/sim/reference.json:
#   states: circuits without measurements, each with Qiskit's final state
#     (Statevector), to check every gate's matrix and angles.
#   runs: circuits with measurements, each with the exact chance of every
#     outcome and Qiskit Aer's counts for some shots and seeds.
#   bloch: circuits with each qubit's Bloch vector after each gate before the
#     first measurement or reset (its reduced state's <X>, <Y>, <Z>), for
#     Bloch spheres taken from a circuit (tests/bloch.test.ts).
# An outcome is the classical bits some measurement writes, highest first, as
# Qiskit writes its counts; bits no measurement writes are left out.

import json
import math
import os

import numpy as np
import qiskit
import qiskit_aer
from qiskit import QuantumCircuit, transpile
from qiskit.circuit.library import XGate
from qiskit.quantum_info import Pauli, Statevector
from qiskit_aer import AerSimulator

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "tests", "fixtures", "sim")
os.makedirs(OUT, exist_ok=True)

HEAD = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n'

# A 5-qubit state with no zeros and different phases everywhere, so that a
# gate's matrix and phases all show in the state after it.
SCRAMBLE = """qreg q[5];
u(0.3,0.5,0.7) q[0];
u(1.1,-0.4,0.2) q[1];
u(2.0,0.9,-1.3) q[2];
u(0.7,1.7,0.4) q[3];
u(1.4,-2.1,0.6) q[4];
cx q[0],q[2];
cx q[3],q[1];
cx q[4],q[0];
u(0.6,0.2,-0.8) q[0];
u(0.9,1.3,0.1) q[1];
u(1.6,-0.3,0.5) q[2];
u(0.4,0.8,1.9) q[3];
u(1.2,0.6,-0.7) q[4];
"""

# Each gate of qelib1.inc on chosen qubits (controls not next to their
# target, and in either order), and the angle forms OpenQASM 2 allows.
GATE_LINES = [
    "U(0.3,0.7,-1.1) q[2];",
    "u3(1.3,-0.2,0.9) q[1];",
    "u(0.8,2.2,-0.4) q[4];",
    "u2(0.4,-0.9) q[0];",
    "u1(0.8) q[3];",
    "p(-1.3) q[2];",
    "id q[1];",
    "u0(2) q[1];",
    "x q[0];",
    "y q[1];",
    "z q[2];",
    "h q[3];",
    "s q[4];",
    "sdg q[0];",
    "t q[1];",
    "tdg q[2];",
    "rx(0.9) q[3];",
    "ry(-0.6) q[4];",
    "rz(1.7) q[0];",
    "sx q[1];",
    "sxdg q[2];",
    "CX q[2],q[0];",
    "cx q[0],q[3];",
    "cy q[3],q[1];",
    "cz q[4],q[2];",
    "ch q[1],q[4];",
    "csx q[2],q[3];",
    "crx(0.7) q[0],q[4];",
    "cry(-1.2) q[4],q[1];",
    "crz(2.3) q[3],q[0];",
    "cu1(0.6) q[1],q[2];",
    "cp(-0.9) q[2],q[4];",
    "cu3(0.5,0.6,0.7) q[3],q[2];",
    "cu(0.5,0.6,0.7,0.8) q[0],q[1];",
    "swap q[1],q[3];",
    "cswap q[0],q[3],q[2];",
    "rxx(0.9) q[0],q[2];",
    "rzz(1.3) q[3],q[1];",
    "ccx q[3],q[1],q[0];",
    "rccx q[1],q[2],q[0];",
    "c3x q[4],q[0],q[2],q[1];",
    "c3sqrtx q[2],q[4],q[1],q[3];",
    "rc3x q[0],q[3],q[4],q[2];",
    "c4x q[1],q[4],q[0],q[3],q[2];",
    "ry(3*pi/4) q[0];",
    "rz(-pi/2) q[1];",
    "p(sqrt(2)/2) q[2];",
    "u(pi/3,ln(2),exp(0.1)^2) q[3];",
    "rx(-pi^2/8) q[4];",
    "ry(2^-1) q[0];",
    "rz(cos(pi/3)+sin(0.2)*tan(0.1)) q[1];",
    "rx(2^3^0.5) q[2];",
    "ry(-(1.5e-1)*4) q[3];",
    "p(.5*pi-1) q[4];",
]

STATES = [(f"gate: {line}", HEAD + SCRAMBLE + line + "\n") for line in GATE_LINES]

# Gates the file defines, with angles, one calling another.
STATES.append(
    (
        "defined gates",
        HEAD
        + "gate foo(a,b) x,y { rx(a) x; cx x,y; ry(b*2) y; }\n"
        + "gate bar(t) a,b,c { foo(t, t/2) a,c; h b; barrier a,b; u1(-t) c; }\n"
        + SCRAMBLE
        + "bar(0.3) q[4],q[0],q[2];\nfoo(pi/5, -0.4) q[1],q[3];\n",
    )
)
# Several qregs, a whole register standing for each of its qubits.
STATES.append(("two registers", HEAD + "qreg a[2];\nqreg b[3];\nh a;\nry(0.4) b;\ncx a[1],b[0];\ncx a,b[1];\nrzz(0.7) b[2],a[0];\n"))

with open(os.path.join(ROOT, "tests", "fixtures", "qsound", "harmony-walk.qasm")) as f:
    HARMONY = f.read()

GROVER_2Q = HEAD + "qreg q[2];\ncreg c[2];\nh q;\ncz q[0],q[1];\nh q;\nx q;\ncz q[0],q[1];\nx q;\nh q;\nmeasure q -> c;\n"
GROVER_3Q = HEAD + (
    "qreg q[3];\ncreg c[3];\nh q;\nbarrier q;\nx q[2];\nh q[2];\nccx q[0],q[1],q[2];\nh q[2];\nx q[2];\nbarrier q;\n"
    "h q;\nx q;\nh q[2];\nccx q[0],q[1],q[2];\nh q[2];\nx q;\nh q;\nmeasure q -> c;\n"
)
BIG = HEAD + "qreg q[20];\ncreg c[4];\n" + "".join(f"ry({0.1 + 0.07 * k:.2f}) q[{k}];\n" for k in range(20)) + "".join(
    f"cx q[{k}],q[{k + 1}];\n" for k in range(19)
) + "".join(f"rz({0.3 * k:.1f}) q[{k}];\nh q[{k}];\n" for k in range(16, 20)) + "".join(f"measure q[{16 + k}] -> c[{k}];\n" for k in range(4))

RUNS = [
    ("grover, 2 qubits (the spec's sample)", GROVER_2Q),
    ("grover, 3 qubits (round 1's sample)", GROVER_3Q),
    ("QSound's harmony walk", HARMONY),
    ("bell pair", HEAD + "qreg q[2];\ncreg c[2];\nh q[0];\ncx q[0],q[1];\nmeasure q -> c;\n"),
    ("ghz, 5 qubits, with angles", HEAD + "qreg q[5];\ncreg c[5];\nry(1.1) q[0];\ncx q[0],q[1];\ncx q[1],q[2];\nrx(0.4) q[2];\ncx q[2],q[3];\ncx q[3],q[4];\nmeasure q -> c;\n"),
    ("one qubit of three measured", HEAD + "qreg q[3];\ncreg c[3];\nh q;\nccx q[0],q[2],q[1];\nmeasure q[1] -> c[1];\n"),
    ("measurements into other bits", HEAD + "qreg q[3];\ncreg c[3];\nry(0.5) q[0];\nry(1.5) q[1];\nry(2.5) q[2];\ncx q[0],q[2];\nmeasure q[0] -> c[2];\nmeasure q[1] -> c[0];\nmeasure q[2] -> c[1];\n"),
    ("two cregs", HEAD + "qreg q[3];\ncreg a[1];\ncreg b[2];\nh q[0];\ncx q[0],q[1];\nry(0.8) q[2];\nmeasure q[0] -> b[1];\nmeasure q[1] -> a[0];\nmeasure q[2] -> b[0];\n"),
    ("a measurement in the middle", HEAD + "qreg q[2];\ncreg c[3];\nh q[0];\nmeasure q[0] -> c[0];\ncx q[0],q[1];\nh q[0];\nmeasure q[0] -> c[1];\nmeasure q[1] -> c[2];\n"),
    ("reset", HEAD + "qreg q[2];\ncreg c[2];\nh q[0];\ncx q[0],q[1];\nreset q[0];\nry(0.9) q[0];\nmeasure q -> c;\n"),
    ("a reset at the start", HEAD + "qreg q[2];\ncreg c[2];\nreset q;\nh q[1];\nmeasure q -> c;\n"),
    ("a bit written twice", HEAD + "qreg q[2];\ncreg c[1];\nh q[0];\nry(0.6) q[1];\nmeasure q[0] -> c[0];\nmeasure q[1] -> c[0];\n"),
    ("a qubit measured twice", HEAD + "qreg q[1];\ncreg c[2];\nry(1.1) q[0];\nmeasure q[0] -> c[0];\nmeasure q[0] -> c[1];\n"),
    ("a gate after a measurement", HEAD + "qreg q[1];\ncreg c[2];\nh q[0];\nmeasure q[0] -> c[0];\nh q[0];\nmeasure q[0] -> c[1];\n"),
    ("an early measurement", HEAD + "qreg q[2];\ncreg c[2];\nry(0.7) q[0];\nmeasure q[0] -> c[0];\nx q[1];\nbarrier q;\nh q[1];\nmeasure q[1] -> c[1];\n"),
    ("20 qubits, 4 measured", BIG),
]


def outcome_bits(qc):
    """The classical bits some measurement writes, lowest first."""
    return sorted({qc.find_bit(i.clbits[0]).index for i in qc.data if i.operation.name == "measure"})


def project(sv, q, v, p):
    data = sv.data.copy()
    idx = np.arange(len(data))
    data[((idx >> q) & 1) != v] = 0
    return Statevector(data / math.sqrt(p))


def exact(qc):
    """Each outcome's chance: from the final state when every measurement
    comes at the end, else by following both results of each measurement and
    reset."""
    bits = outcome_bits(qc)
    m = len(bits)
    chances = np.zeros(2**m)
    final_only = qc.remove_final_measurements(inplace=False)
    n_measures = sum(1 for i in qc.data if i.operation.name == "measure")
    n_kept = sum(1 for i in final_only.data if i.operation.name in ("measure", "reset"))
    if n_kept == 0 and all(i.operation.name != "reset" for i in qc.data):
        # q -> c pairs of the final measurements, in order (a later one wins).
        pairs = {}
        for i in qc.data:
            if i.operation.name == "measure":
                pairs[qc.find_bit(i.clbits[0]).index] = qc.find_bit(i.qubits[0]).index
        probs = Statevector(final_only).probabilities()
        for idx, p in enumerate(probs):
            out = 0
            for k, c in enumerate(bits):
                if (idx >> pairs[c]) & 1:
                    out |= 1 << k
            chances[out] += p
        return chances
    assert n_measures > 0
    parts = [(1.0, Statevector.from_int(0, 2**qc.num_qubits), {})]
    for inst in qc.data:
        op = inst.operation
        qs = [qc.find_bit(q).index for q in inst.qubits]
        if op.name == "barrier":
            continue
        if op.name in ("measure", "reset"):
            q = qs[0]
            new = []
            for ch, sv, written in parts:
                probs = sv.probabilities([q])
                for v in (0, 1):
                    if probs[v] * ch <= 1e-14:
                        continue
                    nsv = project(sv, q, v, probs[v])
                    nw = dict(written)
                    if op.name == "measure":
                        nw[qc.find_bit(inst.clbits[0]).index] = v
                    elif v == 1:
                        nsv = nsv.evolve(XGate(), [q])
                    new.append((ch * probs[v], nsv, nw))
            parts = new
        else:
            parts = [(ch, sv.evolve(op, qs), w) for ch, sv, w in parts]
    for ch, _, written in parts:
        out = 0
        for k, c in enumerate(bits):
            if written.get(c, 0):
                out |= 1 << k
        chances[out] += ch
    return chances


def aer_counts(qc, shots, seed):
    bits = outcome_bits(qc)
    sim = AerSimulator(seed_simulator=seed)
    raw = sim.run(transpile(qc, sim), shots=shots).result().get_counts()
    counts = np.zeros(2 ** len(bits), dtype=int)
    for key, n in raw.items():
        full = key.replace(" ", "")[::-1]  # full[c] is clbit c
        out = 0
        for k, c in enumerate(bits):
            if full[c] == "1":
                out |= 1 << k
        counts[out] += n
    return counts


def label(i, m):
    return format(i, f"0{m}b") if m else ""


# Bloch spheres from a circuit: entangled qubits come inside the sphere.
BLOCH = [
    ("bell", HEAD + "qreg q[2];\ncreg c[2];\nh q[0];\ncx q[0],q[1];\nmeasure q -> c;\n"),
    ("scrambled", HEAD + SCRAMBLE),
    (
        "three, with a barrier and gates after the measurements",
        HEAD
        + "qreg q[3];\ncreg c[3];\nh q[0];\nh q[1];\nh q[2];\nbarrier q;\nccx q[0],q[1],q[2];\nrz(0.7) q[1];\n"
        + "cry(1.1) q[1],q[0];\nsx q[2];\nmeasure q -> c;\nx q[0];\n",
    ),
]


def bloch_steps(qasm):
    qc = QuantumCircuit.from_qasm_str(qasm)
    prefix = QuantumCircuit(*qc.qregs, *qc.cregs)
    vectors = []

    def now():
        sv = Statevector(prefix)
        return [[float(sv.expectation_value(Pauli(p), [q]).real) for p in "XYZ"] for q in range(qc.num_qubits)]

    vectors.append(now())
    for inst in qc.data:
        name = inst.operation.name
        if name in ("measure", "reset"):
            break
        prefix.append(inst)
        if name != "barrier":
            vectors.append(now())
    return vectors


states = []
for name, qasm in STATES:
    sv = Statevector(QuantumCircuit.from_qasm_str(qasm))
    states.append({"name": name, "qasm": qasm, "re": sv.data.real.tolist(), "im": sv.data.imag.tolist()})

runs = []
for name, qasm in RUNS:
    qc = QuantumCircuit.from_qasm_str(qasm)
    bits = outcome_bits(qc)
    m = len(bits)
    ch = exact(qc)
    aer = []
    for shots, seed in ((1000, 1), (100000, 7)):
        c = aer_counts(qc, shots, seed)
        aer.append({"shots": shots, "seed": seed, "counts": [[label(i, m), int(n)] for i, n in enumerate(c)]})
    runs.append(
        {
            "name": name,
            "qasm": qasm,
            "clbits": bits[::-1],
            "chances": [[label(i, m), float(p)] for i, p in enumerate(ch)],
            "aer": aer,
        }
    )

with open(os.path.join(OUT, "reference.json"), "w") as f:
    json.dump(
        {
            "made_with": {"qiskit": qiskit.__version__, "qiskit_aer": qiskit_aer.__version__, "numpy": np.__version__},
            "states": states,
            "runs": runs,
            "bloch": [{"name": name, "qasm": qasm, "after": bloch_steps(qasm)} for name, qasm in BLOCH],
        },
        f,
        indent=1,
    )
    f.write("\n")
print(f"{len(states)} states, {len(runs)} runs -> {os.path.relpath(os.path.join(OUT, 'reference.json'), ROOT)}")
