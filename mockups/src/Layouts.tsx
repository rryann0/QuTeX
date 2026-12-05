import { BlockList, DocContext } from './Blocks.tsx';
import {
  FolderList,
  InsertList,
  Inspector,
  Outline,
  PaneTabs,
  PdfPane,
  StatusBar,
  TitleBar,
} from './Chrome.tsx';
import type { Doc } from './sample.ts';

type Props = { doc: Doc; selected: number; activeHeading: string };

// Page (layout A): outline on the left, the document as one page in the
// middle, the PDF in its own window (it can go on a second screen). The app
// opens documents without a circuit this way.
export function PageLayout({ doc, selected, activeHeading }: Props) {
  return (
    <DocContext.Provider value={doc}>
      <div className="window layout-a">
        <TitleBar layout="page" />
        <div className="main">
          <aside className="sidebar" style={{ width: 240 }}>
            <Outline activeHeading={activeHeading} />
            <FolderList />
          </aside>
          <main className="editor-scroll page-bg" data-scroll="editor">
            <article className="sheet" aria-label="Document">
              <BlockList selected={selected} mode="toolbar" figureWidth={520} />
            </article>
          </main>
        </div>
        <StatusBar />
      </div>
    </DocContext.Provider>
  );
}

// Three panes (layout C): outline and insert list on the left, blocks in the
// middle, and a right pane that switches between the PDF and the selected
// block's settings. The app opens documents with a circuit this way.
export function PanesLayout({ doc, selected, activeHeading, tab }: Props & { tab: 'pdf' | 'block' }) {
  return (
    <DocContext.Provider value={doc}>
      <div className="window layout-c">
        <TitleBar layout="panes" />
        <div className="main">
          <aside className="sidebar" style={{ width: 220 }}>
            <Outline activeHeading={activeHeading} />
            <InsertList />
          </aside>
          <main className="editor-scroll plain-bg" data-scroll="editor" style={{ width: 690 }}>
            <article className="column" aria-label="Document">
              <BlockList selected={selected} mode="inspector" figureWidth={470} />
            </article>
          </main>
          <div className="rightpane" style={{ width: 560 }}>
            <PaneTabs active={tab} />
            {tab === 'block' ? <Inspector /> : <PdfPane width={560} />}
          </div>
        </div>
        <StatusBar />
      </div>
    </DocContext.Provider>
  );
}
