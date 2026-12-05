import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles.css';
import './circuit/circuit.css';
import { Home } from './Home.tsx';
import { PageLayout, PanesLayout } from './Layouts.tsx';
import { docs, type Doc } from './sample.ts';
import { EditorProvider } from './circuit/state.tsx';
import { circuits, type CircuitKey } from './circuit/samples.ts';

// ?view=home | page | panes, &doc=grover | homework, &tab=pdf | block
// v0.2, the circuit editor (docked at the window's foot): &circuit=grover2 |
// grover3 | new turns it on, &open=0 starts with it closed.
const q = new URLSearchParams(location.search);
const view = q.get('view') ?? 'home';
const circuitKey = q.get('circuit') as CircuitKey | null;
const baseDoc = docs[(q.get('doc') ?? 'grover') as keyof typeof docs] ?? docs.grover;
const doc = circuitKey ? withCircuit(baseDoc, circuitKey) : baseDoc;
const tab = q.get('tab') === 'pdf' ? 'pdf' : 'block';

// The sample page, with its text and caption fitting the circuit shown.
function withCircuit(d: Doc, key: CircuitKey): Doc {
  if (key === 'grover2') return d;
  const blocks = d.blocks.flatMap((p) => {
    const b = p.block;
    if (b.kind === 'list') return [];
    if (b.kind === 'paragraph' && b.text.startsWith('The circuit in Figure')) {
      if (key === 'new') return [];
      return [{ ...p, block: { ...b, text: 'The circuit in Figure~\\ref{fig:grover-2q} marks $\\ket{111}$ on three qubits and runs two iterations.' } }];
    }
    if (b.kind === 'circuit')
      return [
        {
          ...p,
          block: {
            ...b,
            caption: key === 'new' ? '[Caption]' : "Grover's search for $\\ket{111}$ on three qubits, two iterations.",
          },
        },
      ];
    return [p];
  });
  return { ...d, blocks };
}

// Which block each mockup shows as selected, and the outline entry it sits under.
const selectedIn = (kind: string) => doc.blocks.findIndex((p) => p.block.kind === kind);
const selected = doc.key === 'grover' ? selectedIn('circuit') : selectedIn('list');
const activeHeading = doc.key === 'grover' ? 'One iteration' : 'Problem 1';

function Window() {
  if (view === 'page') return <PageLayout doc={doc} selected={selected} activeHeading={activeHeading} />;
  if (view === 'panes')
    return <PanesLayout doc={doc} selected={selected} activeHeading={activeHeading} tab={tab} />;
  return <Home />;
}

function App() {
  if (!circuitKey) return <Window />;
  return (
    <EditorProvider initial={(circuits[circuitKey] ?? circuits.grover2)()} startOpen={q.get('open') !== '0'}>
      <Window />
    </EditorProvider>
  );
}

// Scrolls each pane to the spot the mockup shows: the selected block in view
// in the editor, and the PDF where a circuit's figure sits (the middle of page 2).
function settle() {
  const ed = document.querySelector<HTMLElement>('[data-scroll="editor"]');
  const sel = document.querySelector<HTMLElement>('.block.selected');
  if (ed && sel) {
    const bottom = sel.offsetTop + sel.offsetHeight;
    ed.scrollTop = Math.max(0, bottom - ed.clientHeight + 56);
  }
  const pdf = document.querySelector<HTMLElement>('.pdf-scroll');
  const p2 = document.querySelector<HTMLElement>('.pdf-sheet[data-page="2"]');
  if (pdf && p2) pdf.scrollTop = Math.max(0, p2.offsetTop + p2.offsetHeight * 0.55 - pdf.clientHeight / 2);
}
(window as unknown as { settle: () => void }).settle = settle;

createRoot(document.getElementById('root')!).render(<App />);
setTimeout(settle, 800);
