import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles.css';
import { LayoutA, LayoutB, LayoutC, LayoutCPdf } from './Layouts.tsx';

const layouts = { a: LayoutA, b: LayoutB, c: LayoutC, 'c-pdf': LayoutCPdf } as const;
const key = (new URLSearchParams(location.search).get('layout') ?? 'a') as keyof typeof layouts;
const Layout = layouts[key] ?? LayoutA;

// Scrolls each pane to the spot the mockup shows: the selected block near the
// bottom of the editor, and the PDF where that block's figure sits (the middle of page 2).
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

createRoot(document.getElementById('root')!).render(<Layout />);
setTimeout(settle, 800);
