# Round 1 of v0.3's pictures: the real data the looks show, made by real code.
# Run with the Python that has Qiskit, Qiskit Aer, QuTiP and matplotlib:
#   ~/anaconda3/envs/qiskit_jupyter/bin/python scripts/looks/v0.3/make_data.py
# Writes into scripts/looks/v0.3/round1/: data.json (counts, probabilities,
# Bloch vectors) and figures/ (the Bloch spheres and the sample image).

import json
import math
import os

import matplotlib

matplotlib.use("pdf")
import matplotlib.pyplot as plt
import numpy as np
import qiskit
import qiskit_aer
import qutip
from qiskit import QuantumCircuit, qasm2, transpile
from qiskit.quantum_info import DensityMatrix, Statevector, partial_trace
from qiskit.visualization import plot_bloch_vector
from qiskit_aer import AerSimulator

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "round1")
FIG = os.path.join(OUT, "figures")
os.makedirs(FIG, exist_ok=True)

# Grover's search on three qubits, one iteration, marking q0 = 1, q1 = 1,
# q2 = 0 (Qiskit writes it as the bit string 011: c[2] c[1] c[0]).
QASM = """OPENQASM 2.0;
include "qelib1.inc";
qreg q[3];
creg c[3];
h q;
barrier q;
x q[2];
h q[2];
ccx q[0],q[1],q[2];
h q[2];
x q[2];
barrier q;
h q;
x q;
h q[2];
ccx q[0],q[1],q[2];
h q[2];
x q;
h q;
measure q -> c;
"""

qc = QuantumCircuit.from_qasm_str(QASM)
shots, seed = 1000, 1
sim = AerSimulator(seed_simulator=seed)
counts = sim.run(transpile(qc, sim), shots=shots).result().get_counts()
counts = {k: counts.get(k, 0) for k in (format(i, "03b") for i in range(8))}

unmeasured = qc.remove_final_measurements(inplace=False)
probs = Statevector(unmeasured).probabilities_dict()
probs = {format(i, "03b"): float(probs.get(format(i, "03b"), 0.0)) for i in range(8)}


def bloch(rho1):
    m = rho1.data
    return [float(2 * m[0, 1].real), float(2 * m[1, 0].imag), float((m[0, 0] - m[1, 1]).real)]


# Each qubit's Bloch vector after each instruction (barriers skipped), from
# the state's reduced density matrix.
steps = []
state = Statevector.from_label("000")
for i, inst in enumerate(unmeasured.data):
    if inst.operation.name == "barrier":
        continue
    sub = QuantumCircuit(3)
    sub.append(inst.operation, [unmeasured.find_bit(q).index for q in inst.qubits])
    state = state.evolve(sub)
    rho = DensityMatrix(state)
    vecs = [bloch(partial_trace(rho, [j for j in range(3) if j != q])) for q in range(3)]
    steps.append({"after": i, "gate": inst.operation.name, "qubits": [unmeasured.find_bit(q).index for q in inst.qubits], "bloch": vecs})

# The typed state of the Bloch sphere looks: (|0> + e^{i pi/4}|1>)/sqrt(2).
typed = Statevector([1 / math.sqrt(2), np.exp(1j * math.pi / 4) / math.sqrt(2)])
typed_vec = bloch(DensityMatrix(typed))

fig = plot_bloch_vector(typed_vec)
fig.savefig(os.path.join(FIG, "bloch-qiskit.pdf"), bbox_inches="tight")
plt.close(fig)

b = qutip.Bloch()
b.add_vectors(typed_vec)
b.save(name=os.path.join(FIG, "bloch-qutip.pdf"), format="pdf")
plt.close("all")

# One qubit of the circuit, at a chosen step: q0 at the end, before the
# measurements. It leans towards |1> (q0 is 1 in the marked state) and sits
# inside the sphere, as it is entangled with the other two.
last = steps[-1]
v = last["bloch"][0]
pick = {"after": last["after"], "gate": last["gate"], "qubit": 0, "bloch": v, "length": math.sqrt(sum(x * x for x in v))}
if pick:
    fig = plot_bloch_vector(pick["bloch"])
    fig.savefig(os.path.join(FIG, "bloch-circuit-qiskit.pdf"), bbox_inches="tight")
    plt.close(fig)

# The sample image: the chance of measuring the marked item after k
# iterations, sin^2((2k+1) theta) with sin theta = 1/sqrt(N).
fig, ax = plt.subplots(figsize=(5, 3))
ks = np.arange(0, 9)
for n in (3, 4, 5):
    N = 2**n
    th = math.asin(1 / math.sqrt(N))
    ax.plot(ks, np.sin((2 * ks + 1) * th) ** 2, marker="o", label=f"$n = {n}$ ($N = {N}$)")
ax.set_xlabel("Iterations $k$")
ax.set_ylabel("Probability of the marked item")
ax.set_ylim(0, 1.05)
ax.legend(frameon=False, loc="lower center", bbox_to_anchor=(0.5, 1.0), ncol=3)
fig.tight_layout()
fig.savefig(os.path.join(FIG, "grover-success.pdf"))
plt.close(fig)

json.dump(
    {
        "made_with": {"qiskit": qiskit.__version__, "qiskit_aer": qiskit_aer.__version__, "qutip": qutip.__version__, "matplotlib": matplotlib.__version__},
        "qasm": QASM,
        "shots": shots,
        "seed": seed,
        "counts": counts,
        "probabilities": probs,
        "typed_state": {"latex": r"\frac{1}{\sqrt{2}}\left(\ket{0} + e^{i\pi/4}\ket{1}\right)", "bloch": typed_vec},
        "from_circuit": pick,
        "steps": steps,
    },
    open(os.path.join(OUT, "data.json"), "w"),
    indent=1,
)
print("counts", counts)
print("probabilities", {k: round(v, 5) for k, v in probs.items()})
print("typed", [round(x, 4) for x in typed_vec])
print("pick", pick)
