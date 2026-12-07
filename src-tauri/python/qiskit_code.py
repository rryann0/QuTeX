# Runs Qiskit code the user pasted or typed (docs/SPEC.md, "Circuit", pasting
# Qiskit code) and gives back each QuantumCircuit it leaves in a variable as
# OpenQASM 2, written by Qiskit's own qasm2.dumps.
#
#   python qiskit_code.py <code.py>
#
# The code runs as a script would, in a folder of its own. What it prints goes
# to stderr, so stdout holds only this script's one line of JSON:
#   {"circuits": [{"name": "qc", "qasm": "OPENQASM 2.0; ..."},
#                 {"name": "ansatz", "error": "..."}]}
#   {"error": "NameError: name 'qc' is not defined", "line": 4}
# The circuits come in the order their variables were first set; a circuit
# held by two variables comes once, under the first name.

import json
import sys
import traceback

FILE = "<pasted code>"


def main():
    with open(sys.argv[1], encoding="utf-8") as f:
        code = f.read()
    out = sys.stdout
    sys.stdout = sys.stderr

    def report(answer):
        out.write(json.dumps(answer) + "\n")
        out.flush()

    namespace = {"__name__": "__main__", "__file__": FILE, "__builtins__": __builtins__}
    try:
        exec(compile(code, FILE, "exec"), namespace)
    except SyntaxError as e:
        return report({"error": "SyntaxError: %s" % e.msg, "line": e.lineno})
    except BaseException as e:  # SystemExit and KeyboardInterrupt too: the code stopped
        lines = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename == FILE]
        said = str(e)
        return report({"error": type(e).__name__ + (": " + said if said else ""), "line": lines[-1] if lines else None})

    from qiskit import QuantumCircuit, qasm2

    circuits = []
    seen = set()
    for name, value in list(namespace.items()):
        if name.startswith("__") or not isinstance(value, QuantumCircuit) or id(value) in seen:
            continue
        seen.add(id(value))
        try:
            circuits.append({"name": name, "qasm": qasm2.dumps(value)})
        except Exception as e:
            circuits.append({"name": name, "error": "%s: %s" % (type(e).__name__, e)})
    report({"circuits": circuits})


if __name__ == "__main__":
    main()
