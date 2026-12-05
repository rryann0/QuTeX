// Things placed over the page by measuring it (the list toolbar, the /
// menu) measure again when the document's height changes after the editor
// has drawn: an error note under a block above them is drawn a moment later
// (src/editor/errors.ts), as are KaTeX's fonts.

import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';

export function useRelayout(editor: Editor, on: boolean): void {
  const [, setTimes] = useState(0);
  useEffect(() => {
    if (!on) return;
    const ro = new ResizeObserver(() => setTimes((n) => n + 1));
    ro.observe(editor.view.dom);
    return () => ro.disconnect();
  }, [editor, on]);
}
