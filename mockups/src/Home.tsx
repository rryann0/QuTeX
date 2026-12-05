import { FileText, FolderOpen } from 'lucide-react';
import { grover, homework, homeworkTemplate, paperTemplate, pdfUrl, type Doc } from './sample.ts';
import { PdfPage } from './PdfCanvas.tsx';

const folder = '~/Documents/GitHub/Quantum-LaTeX/mockups/public/sample';

// Shows the top of the template's first page at a size that can be read:
// the page is drawn `width` wide and shifted so its text column fills the tile.
type Crop = { width: number; left: number; top: number };

function TemplateTile({ doc, name, about, crop }: { doc: Doc; name: string; about: string; crop: Crop }) {
  return (
    <button type="button" className="tpl">
      <span className="tpl-page">
        <span className="tpl-canvas" style={{ left: crop.left, top: crop.top }}>
          <PdfPage url={pdfUrl(doc)} width={crop.width} label={`Top of the ${name} template's first page, compiled by pdfLaTeX`} />
        </span>
      </span>
      <span className="tpl-name">{name}</span>
      <span className="tpl-about">{about}</span>
    </button>
  );
}

// The window the app opens to when no document is open, and that ⌘N shows.
export function Home() {
  const recent = [grover, homework];
  return (
    <div className="window home">
      <header className="titlebar">
        <div className="lights" aria-hidden>
          <i />
          <i />
          <i />
        </div>
        <div className="docname">quantum-latex</div>
      </header>
      <main className="home-main">
        <div className="home-col">
          <div className="home-row">
            <h1>New document</h1>
            <div className="spacer" />
            <button type="button" className="text-btn bordered">
              <FolderOpen size={15} aria-hidden /> Open…
              <kbd>⌘O</kbd>
            </button>
          </div>
          <div className="tpls">
            <TemplateTile
              doc={paperTemplate}
              name="Paper"
              about="Title, abstract and numbered sections"
              crop={{ width: 578, left: -101, top: -105 }}
            />
            <TemplateTile
              doc={homeworkTemplate}
              name="Homework"
              about="Course, your name and the date, then a heading per problem"
              crop={{ width: 444, left: -34, top: -30 }}
            />
          </div>
          <h2>Recent</h2>
          <ul className="recent">
            {recent.map((d) => (
              <li key={d.key}>
                <button type="button">
                  <FileText size={16} aria-hidden />
                  <span className="r-name">{d.fileName}</span>
                  <span className="tag">Sample</span>
                  <span className="r-path">{folder}</span>
                  <span className="r-when">Edited today</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </main>
    </div>
  );
}
