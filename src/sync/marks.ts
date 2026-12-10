// What passes between the PDF pane and the document's window when going
// between the PDF and the blocks (v0.5 step 3). The pane says where it was
// clicked or pointed at; the window works out the block (src/view/useSync.ts)
// and tells the pane what to draw. Page's PDF window gets the same through
// src/pdfLink.ts.

import type { PageRect } from './synctex.ts';

// A spot in the PDF, in PDF points from its page's top-left corner, with
// the text either side of it as the PDF prints it ('' where there is none).
export interface PdfSpot {
  page: number; // 1 for the first
  x: number;
  y: number;
  before: string;
  after: string;
}

// Something drawn over the PDF: the boxes a block takes up.
export interface PdfMark {
  serial: number; // a new number for each mark, so the same place shown again scrolls to it again
  pdf: number; // the serial of the PDF the boxes are for
  rects: PageRect[];
  kind: string; // the block's node type, for its colour
  scroll: boolean; // bring it into view when it isn't
}

// What the pane shows and does for going to the text: a click in the PDF
// goes to the text, and a bar beside the cursor's block keeps the PDF in
// step with the cursor (his pick of 2026-12-09, look B).
export interface PaneSync {
  mark: PdfMark | null; // the cursor's block, while following
  hover: PdfMark | null; // the block under the pointer
  follow: boolean; // the PDF keeps the cursor's block in view (Follow cursor)
  pick(spot: PdfSpot): void; // go to this spot in the text
  point(spot: PdfSpot | null): void; // the pointer is over this spot, or left the pages
  setFollow(on: boolean): void;
}
