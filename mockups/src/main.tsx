import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles.css';
import { Home } from './Home.tsx';
import { PageLayout, PanesLayout } from './Layouts.tsx';
import { docs } from './sample.ts';

// ?view=home | page | panes, &doc=grover | homework, &tab=pdf | block
const q = new URLSearchParams(location.search);
const view = q.get('view') ?? 'home';
const doc = docs[(q.get('doc') ?? 'grover') as keyof typeof docs] ?? docs.grover;
const tab = q.get('tab') === 'pdf' ? 'pdf' : 'block';

// Which block each mockup shows as selected, and the outline entry it sits under.
const selectedIn = (kind: string) => doc.blocks.findIndex((p) => p.block.kind === kind);
const selected = doc.key === 'grover' ? selectedIn('circuit') : selectedIn('list');
const activeHeading = doc.key === 'grover' ? 'One iteration' : 'Problem 1';

function App() {
  if (view === 'page') return <PageLayout doc={doc} selected={selected} activeHeading={activeHeading} />;
  if (view === 'panes')
    return <PanesLayout doc={doc} selected={selected} activeHeading={activeHeading} tab={tab} />;
  return <Home />;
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
