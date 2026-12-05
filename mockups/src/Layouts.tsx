import { BlockList, selectedCircuit } from './Blocks.tsx';
import {
  FolderList,
  InsertList,
  Inspector,
  OpenPdfButton,
  Outline,
  PaneTabs,
  PdfPane,
  PdfToggle,
  SidebarToggle,
  StatusBar,
  TitleBar,
} from './Chrome.tsx';

// Option A, "Page": outline on the left, the paper as one page in the middle,
// the PDF in its own window (it can go on a second screen).
export function LayoutA() {
  return (
    <div className="window layout-a">
      <TitleBar left={<SidebarToggle />} right={<OpenPdfButton />} />
      <div className="main">
        <aside className="sidebar" style={{ width: 240 }}>
          <Outline activeHeading="One iteration" />
          <FolderList />
        </aside>
        <main className="editor-scroll page-bg" data-scroll="editor">
          <article className="sheet" aria-label="Paper">
            <BlockList selected={selectedCircuit} mode="toolbar" figureWidth={520} />
          </article>
        </main>
      </div>
      <StatusBar />
    </div>
  );
}

// Option B, "Side by side": blocks on the left, the compiled PDF on the right,
// outline in a menu in the toolbar.
export function LayoutB() {
  return (
    <div className="window layout-b">
      <TitleBar outlineMenu right={<PdfToggle on />} />
      <div className="main">
        <main className="editor-scroll plain-bg" data-scroll="editor" style={{ width: 760 }}>
          <article className="column" aria-label="Paper">
            <BlockList selected={selectedCircuit} mode="toolbar" figureWidth={500} />
          </article>
        </main>
        <PdfPane width={710} />
      </div>
      <StatusBar />
    </div>
  );
}

// Option C, "Three panes": outline and insert list on the left, blocks in the
// middle, and a right pane that switches between the PDF and the selected
// block's settings (shown here with the circuit selected).
export function LayoutC() {
  return (
    <div className="window layout-c">
      <TitleBar left={<SidebarToggle />} right={<PdfToggle on />} />
      <div className="main">
        <aside className="sidebar" style={{ width: 220 }}>
          <Outline activeHeading="One iteration" />
          <InsertList />
        </aside>
        <main className="editor-scroll plain-bg" data-scroll="editor" style={{ width: 690 }}>
          <article className="column" aria-label="Paper">
            <BlockList selected={selectedCircuit} mode="inspector" figureWidth={470} />
          </article>
        </main>
        <div className="rightpane" style={{ width: 560 }}>
          <PaneTabs active="block" />
          <Inspector />
        </div>
      </div>
      <StatusBar />
    </div>
  );
}

export function LayoutCPdf() {
  return (
    <div className="window layout-c">
      <TitleBar left={<SidebarToggle />} right={<PdfToggle on />} />
      <div className="main">
        <aside className="sidebar" style={{ width: 220 }}>
          <Outline activeHeading="One iteration" />
          <InsertList />
        </aside>
        <main className="editor-scroll plain-bg" data-scroll="editor" style={{ width: 690 }}>
          <article className="column" aria-label="Paper">
            <BlockList selected={selectedCircuit} mode="inspector" figureWidth={470} />
          </article>
        </main>
        <div className="rightpane" style={{ width: 560 }}>
          <PaneTabs active="pdf" />
          <PdfPane width={560} />
        </div>
      </div>
      <StatusBar />
    </div>
  );
}
