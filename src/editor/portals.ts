// The editor's list of React views, for Tiptap's EditorContent. Tiptap's own
// (createContentComponent in @tiptap/react 3.35) copies the whole list for
// each view put in, so the 2,446 formulas of a long paper took a second to
// open on their own. This one copies it once each time React reads it after
// a change. EditorContent sets `contentComponent` when it is put in the page
// and clears it when taken out: that setter gives this list instead.
//   shortcut: leans on @tiptap/react's unexported ContentComponent; if an
//   update changes its shape, tests/portals.test.ts fails.

import { createPortal } from 'react-dom';
import type { ReactPortal } from 'react';
import type { Editor } from '@tiptap/core';
import type { ReactRenderer } from '@tiptap/react';

export function portalList() {
  const subscribers = new Set<() => void>();
  const portals = new Map<string, ReactPortal>();
  let shown: Record<string, ReactPortal> = {};
  let changed = false;
  let queued = false;
  const snapshot = () => {
    if (changed) shown = Object.fromEntries(portals);
    changed = false;
    return shown;
  };
  const notify = () => {
    changed = true;
    if (queued || !subscribers.size) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      subscribers.forEach((s) => s());
    });
  };
  return {
    subscribe(callback: () => void) {
      subscribers.add(callback);
      return () => void subscribers.delete(callback);
    },
    getSnapshot: snapshot,
    getServerSnapshot: snapshot,
    setRenderer(id: string, renderer: ReactRenderer) {
      portals.set(id, createPortal(renderer.reactElement, renderer.element, id));
      notify();
    },
    removeRenderer(id: string) {
      portals.delete(id);
      notify();
    },
  };
}

export function keepPortals(editor: Editor) {
  let list: ReturnType<typeof portalList> | null = null;
  Object.defineProperty(editor, 'contentComponent', {
    configurable: true,
    get: () => list,
    set: (v: unknown) => void (list = v ? portalList() : null),
  });
}
