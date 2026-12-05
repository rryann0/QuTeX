import {
  Atom,
  Bold,
  Braces,
  ChevronDown,
  CircleCheck,
  Columns3,
  Copy,
  ExternalLink,
  FileDown,
  FileText,
  Heading,
  Italic,
  List,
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
import { pdfUrl } from './sample.ts';
import { useDoc, useNumbers } from './Blocks.tsx';
import { PdfPage, usePageCount } from './PdfCanvas.tsx';
import { CodeBox } from './RawLatex.tsx';
import { useEditor } from './circuit/state.tsx';

// Measured on this Mac (2026-12-05): one pdfLaTeX pass over each sample.
const compileSeconds: Record<string, string> = { grover: '0.5 s', homework: '0.3 s' };

export type LayoutName = 'page' | 'panes';

function IconButton({ label, children, pressed }: { label: string; children: ReactNode; pressed?: boolean }) {
  return (
    <button type="button" className="icon-btn" aria-label={label} title={label} aria-pressed={pressed}>
      {children}
    </button>
  );
}

// Page or Three panes. The app picks one per document (Page unless the
// document has a circuit); a click here overrides it, and the document
// remembers that.
export function LayoutToggle({ layout }: { layout: LayoutName }) {
  return (
    <div className="seg" role="radiogroup" aria-label="Layout">
      <button type="button" role="radio" aria-checked={layout === 'page'} title="Page">
        <FileText size={15} aria-hidden /> Page
      </button>
      <button type="button" role="radio" aria-checked={layout === 'panes'} title="Three panes">
        <Columns3 size={15} aria-hidden /> Panes
      </button>
    </div>
  );
}

export function TitleBar({ layout }: { layout: LayoutName }) {
  const doc = useDoc();
  return (
    <header className="titlebar">
      <div className="lights" aria-hidden>
        <i />
        <i />
        <i />
      </div>
      <IconButton label="Show sidebar" pressed>
        <PanelLeft size={17} />
      </IconButton>
      <div className="docname">
        <FileText size={15} aria-hidden />
        <span>{doc.fileName}</span>
        <span className="tag">Sample</span>
      </div>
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
          <List size={15} aria-hidden /> List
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
      {layout === 'page' ? (
        <button type="button" className="text-btn">
          <ExternalLink size={15} aria-hidden /> Open PDF
        </button>
      ) : (
        <IconButton label="Show right pane" pressed>
          <PanelRight size={17} />
        </IconButton>
      )}
      <LayoutToggle layout={layout} />
    </header>
  );
}

export function StatusBar() {
  const doc = useDoc();
  const pages = usePageCount(pdfUrl(doc));
  return (
    <footer className="statusbar">
      <span>Saved automatically</span>
      <span>pdfLaTeX, TeX Live 2026</span>
      <span>Last compile {compileSeconds[doc.key]}</span>
      <div className="spacer" />
      <span>{pages ? `${pages} ${pages === 1 ? 'page' : 'pages'}` : ''}</span>
    </footer>
  );
}

// Sections, figures and equations, in document order.
export function Outline({ activeHeading }: { activeHeading: string }) {
  const doc = useDoc();
  const { per } = useNumbers();
  const items: { label: string; num?: string; depth: number; active?: boolean }[] = [];
  doc.blocks.forEach(({ block }, i) => {
    const n = per[i];
    if (block.kind === 'title') items.push({ label: 'Title', depth: 0 });
    if (block.kind === 'abstract') items.push({ label: 'Abstract', depth: 0 });
    if (block.kind === 'heading')
      items.push({ label: block.text, num: n, depth: block.level - 1, active: block.text === activeHeading });
    if (block.kind === 'equation' && block.numbered) items.push({ label: `Equation (${n})`, depth: 1 });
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
    { label: 'List', icon: <List size={15} /> },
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
  const doc = useDoc();
  return (
    <div className="folder">
      <div className="side-h">Folder</div>
      <ul>
        <li>
          <FileText size={14} aria-hidden /> {doc.fileName}
        </li>
        <li className="muted">
          <FileText size={14} aria-hidden /> {doc.fileName.replace(/\.tex$/, '.pdf')}
        </li>
      </ul>
    </div>
  );
}

export function PdfPane({ width }: { width: number }) {
  const doc = useDoc();
  const url = pdfUrl(doc);
  const pages = usePageCount(url);
  const pageWidth = width - 56;
  return (
    <section className="pdfpane" aria-label="PDF preview">
      <div className="pane-h">
        <span className="pane-title">{doc.fileName.replace(/\.tex$/, '.pdf')}</span>
        <span className="muted">
          Page {pages ?? 1} of {pages ?? 1}
        </span>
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
      <div className="pdf-scroll">
        {Array.from({ length: pages ?? 0 }, (_, i) => (
          <div className="pdf-sheet" key={i} data-page={i + 1}>
            <PdfPage url={url} page={i + 1} width={pageWidth} label={`Page ${i + 1} of the compiled PDF`} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function Inspector() {
  const doc = useDoc();
  const { labels } = useNumbers();
  const ed = useEditor();
  const c = doc.blocks.find((p) => p.block.kind === 'circuit')?.block;
  if (!c || c.kind !== 'circuit') return null;
  // With the editor in the demo, the OpenQASM and quantikz follow its circuit.
  const qasm = ed?.qasm ?? c.qasm;
  const quantikz = ed?.quantikz ?? c.quantikz;
  return (
    <section className="inspector" aria-label="Selected block">
      <div className="insp-h">
        <Atom size={16} aria-hidden />
        <span className="pane-title">Circuit</span>
        <span className="muted">Figure {labels.get(c.label)}</span>
      </div>
      <div className="insp-actions">
        <button type="button" className="text-btn primary" aria-pressed={!!ed?.open} onClick={() => ed?.setOpen(true)}>
          <Pencil size={14} aria-hidden /> {ed?.open ? 'Editing below' : 'Edit circuit'}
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
        <CodeBox source={qasm} label="Circuit as OpenQASM 2" numbers plain />
      </div>
      <div className="field">
        <span>LaTeX it writes</span>
        <CodeBox source={quantikz} label="quantikz the circuit writes" />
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
