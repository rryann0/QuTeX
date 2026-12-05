import {
  Atom,
  Bold,
  Braces,
  ChevronDown,
  CircleCheck,
  Copy,
  ExternalLink,
  FileDown,
  FileText,
  Heading,
  Italic,
  Minus,
  PanelLeft,
  PanelRight,
  Pencil,
  Pilcrow,
  Play,
  Plus,
  Sigma,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { blocks, circuit, fileName } from './sample.ts';
import { numbers } from './Blocks.tsx';
import { PdfPage, usePageCount } from './PdfCanvas.tsx';
import { CodeBox } from './RawLatex.tsx';

export const paperPdf = '/sample/grover-sample.pdf';
// Measured on this Mac (2026-12-05): one pdfLaTeX pass over the sample page.
export const compileSeconds = '0.5 s';

function IconButton({ label, children, pressed }: { label: string; children: ReactNode; pressed?: boolean }) {
  return (
    <button type="button" className="icon-btn" aria-label={label} title={label} aria-pressed={pressed}>
      {children}
    </button>
  );
}

export function TitleBar({
  left,
  right,
  outlineMenu = false,
}: {
  left?: ReactNode;
  right?: ReactNode;
  outlineMenu?: boolean;
}) {
  return (
    <header className="titlebar">
      <div className="lights" aria-hidden>
        <i />
        <i />
        <i />
      </div>
      {left}
      <div className="docname">
        <FileText size={15} aria-hidden />
        <span>{fileName}</span>
        <span className="tag">Sample</span>
      </div>
      {outlineMenu && (
        <button type="button" className="menu-btn" aria-haspopup="menu">
          <span className="muted">2</span> One iteration <ChevronDown size={14} aria-hidden />
        </button>
      )}
      <div className="tb-group" role="toolbar" aria-label="Text">
        <button type="button" className="menu-btn" aria-haspopup="listbox">
          Paragraph <ChevronDown size={14} aria-hidden />
        </button>
        <IconButton label="Bold">
          <Bold size={16} />
        </IconButton>
        <IconButton label="Italic">
          <Italic size={16} />
        </IconButton>
      </div>
      <div className="tb-group" role="toolbar" aria-label="Insert">
        <button type="button" className="text-btn">
          <Sigma size={15} aria-hidden /> Equation
        </button>
        <button type="button" className="text-btn">
          <Braces size={15} aria-hidden /> Raw LaTeX
        </button>
        <button type="button" className="text-btn">
          <Atom size={15} aria-hidden /> Circuit
        </button>
        <button type="button" className="text-btn ket" title="Insert a ket: type |psi> anywhere">
          |ψ⟩
        </button>
      </div>
      <div className="spacer" />
      <div className="compile-state">
        <CircleCheck size={15} aria-hidden /> PDF up to date
      </div>
      <button type="button" className="text-btn">
        <Play size={15} aria-hidden /> Compile
      </button>
      {right}
    </header>
  );
}

export function SidebarToggle() {
  return (
    <IconButton label="Show sidebar" pressed>
      <PanelLeft size={17} />
    </IconButton>
  );
}

export function PdfToggle({ on }: { on: boolean }) {
  return (
    <IconButton label="Show PDF" pressed={on}>
      <PanelRight size={17} />
    </IconButton>
  );
}

export function OpenPdfButton() {
  return (
    <button type="button" className="text-btn">
      <ExternalLink size={15} aria-hidden /> Open PDF
    </button>
  );
}

export function StatusBar() {
  const pages = usePageCount(paperPdf);
  return (
    <footer className="statusbar">
      <span>Saved</span>
      <span>pdfLaTeX, TeX Live 2026</span>
      <span>Last compile {compileSeconds}</span>
      <div className="spacer" />
      <span>{pages ? `${pages} pages` : ''}</span>
    </footer>
  );
}

// Sections, figures and equations, in document order.
export function Outline({ activeHeading }: { activeHeading: string }) {
  const items: { label: string; num?: string; depth: number; active?: boolean }[] = [];
  blocks.forEach(({ block }, i) => {
    const n = numbers.per[i];
    if (block.kind === 'title') items.push({ label: 'Title', depth: 0 });
    if (block.kind === 'abstract') items.push({ label: 'Abstract', depth: 0 });
    if (block.kind === 'heading')
      items.push({ label: block.text, num: n, depth: block.level - 1, active: block.text === activeHeading });
    if (block.kind === 'equation') items.push({ label: `Equation (${n})`, depth: 1 });
    if (block.kind === 'circuit') items.push({ label: `Figure ${n}, circuit`, depth: 1 });
  });
  return (
    <nav className="outline" aria-label="Outline">
      <div className="side-h">Outline</div>
      <ul>
        {items.map((it, k) => (
          <li key={k}>
            <a
              href="#"
              className={it.active ? 'active' : undefined}
              style={{ paddingLeft: 12 + it.depth * 14 }}
              aria-current={it.active ? 'location' : undefined}
            >
              {it.num && <span className="muted num">{it.num}</span>}
              {it.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function InsertList() {
  const items: { label: string; icon: ReactNode }[] = [
    { label: 'Paragraph', icon: <Pilcrow size={15} /> },
    { label: 'Heading', icon: <Heading size={15} /> },
    { label: 'Equation', icon: <Sigma size={15} /> },
    { label: 'Raw LaTeX', icon: <Braces size={15} /> },
    { label: 'Circuit', icon: <Atom size={15} /> },
  ];
  return (
    <div className="insert">
      <div className="side-h">Insert</div>
      <ul>
        {items.map((it) => (
          <li key={it.label}>
            <button type="button">
              <span aria-hidden>{it.icon}</span>
              {it.label}
              <Plus size={14} className="plus" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div className="side-note">
        Type <kbd>/</kbd> in the text for the same list.
      </div>
    </div>
  );
}

export function FolderList() {
  return (
    <div className="folder">
      <div className="side-h">Paper folder</div>
      <ul>
        <li>
          <FileText size={14} aria-hidden /> {fileName}
        </li>
        <li className="muted">
          <FileText size={14} aria-hidden /> grover-sample.pdf
        </li>
      </ul>
    </div>
  );
}

export function PdfPane({ width, pdfRef }: { width: number; pdfRef?: React.Ref<HTMLDivElement> }) {
  const pages = usePageCount(paperPdf);
  const pageWidth = width - 56;
  return (
    <section className="pdfpane" aria-label="PDF preview">
      <div className="pane-h">
        <span className="pane-title">grover-sample.pdf</span>
        <span className="muted">Page 2 of {pages ?? 2}</span>
        <div className="spacer" />
        <IconButton label="Zoom out">
          <Minus size={15} />
        </IconButton>
        <button type="button" className="menu-btn">
          Fit width <ChevronDown size={14} aria-hidden />
        </button>
        <IconButton label="Zoom in">
          <Plus size={15} />
        </IconButton>
      </div>
      <div className="pdf-scroll" ref={pdfRef}>
        {Array.from({ length: pages ?? 0 }, (_, i) => (
          <div className="pdf-sheet" key={i} data-page={i + 1}>
            <PdfPage url={paperPdf} page={i + 1} width={pageWidth} label={`Page ${i + 1} of the compiled PDF`} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function Inspector() {
  const c = blocks.find((p) => p.block.kind === 'circuit')!.block;
  if (c.kind !== 'circuit') return null;
  return (
    <section className="inspector" aria-label="Selected block">
      <div className="insp-h">
        <Atom size={16} aria-hidden />
        <span className="pane-title">Circuit</span>
        <span className="muted">Figure {numbers.labels.get(c.label)}</span>
      </div>
      <div className="insp-actions">
        <button type="button" className="text-btn primary">
          <Pencil size={14} aria-hidden /> Edit circuit
        </button>
        <button type="button" className="text-btn">
          <Copy size={14} aria-hidden /> Copy as quantikz
        </button>
        <button type="button" className="text-btn">
          <FileDown size={14} aria-hidden /> Save as .tex figure
        </button>
      </div>
      <label className="field">
        <span>Caption</span>
        <input type="text" defaultValue={c.caption} />
      </label>
      <div className="field-row">
        <label className="field">
          <span>Label</span>
          <input type="text" defaultValue={c.label} />
        </label>
        <label className="field">
          <span>Placement</span>
          <select defaultValue="ht">
            <option value="ht">Here or top</option>
            <option value="t">Top of page</option>
            <option value="b">Bottom of page</option>
            <option value="p">Own page</option>
          </select>
        </label>
      </div>
      <div className="field">
        <span>Circuit, as OpenQASM 2</span>
        <CodeBox source={circuit.qasm} label="Circuit as OpenQASM 2" numbers plain />
      </div>
      <div className="field">
        <span>LaTeX it writes</span>
        <CodeBox source={circuit.quantikz} label="quantikz the circuit writes" />
      </div>
      <div className="insp-foot">
        <button type="button" className="text-btn" disabled title="Arrives in v0.3">
          <Play size={14} aria-hidden /> Run and add a histogram
        </button>
      </div>
    </section>
  );
}

export function PaneTabs({ active }: { active: 'pdf' | 'block' }) {
  return (
    <div className="pane-tabs" role="tablist" aria-label="Right pane">
      <button type="button" role="tab" aria-selected={active === 'pdf'}>
        PDF
      </button>
      <button type="button" role="tab" aria-selected={active === 'block'}>
        Selected block
      </button>
    </div>
  );
}
