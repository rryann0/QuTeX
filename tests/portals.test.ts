// The editor's list of React views (src/editor/portals.ts): the same shape
// as Tiptap's, a list copied only when read after a change, and one notice
// for a run of changes.
import { describe, expect, it } from 'vitest';
import { createContentComponent } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import type { ReactRenderer } from '@tiptap/react';
import { keepPortals, portalList } from '../src/editor/portals.ts';

const view = (n: number) => ({ reactElement: null, element: { nodeType: 1, n } }) as unknown as ReactRenderer;

describe('portalList', () => {
  it('has the shape of Tiptap’s own list', () => {
    expect(Object.keys(portalList()).sort()).toEqual(Object.keys(createContentComponent()).sort());
  });

  it('keeps one portal per view, the same object until something changes', () => {
    const list = portalList();
    for (let i = 0; i < 3000; i++) list.setRenderer(`v${i}`, view(i));
    const first = list.getSnapshot();
    expect(Object.keys(first)).toHaveLength(3000);
    expect(list.getSnapshot()).toBe(first);
    list.removeRenderer('v7');
    const second = list.getSnapshot();
    expect(second).not.toBe(first);
    expect(Object.keys(second)).toHaveLength(2999);
    expect(second.v7).toBeUndefined();
    expect(list.getServerSnapshot()).toBe(second);
  });

  it('tells its subscribers once for a run of changes', async () => {
    const list = portalList();
    let told = 0;
    const stop = list.subscribe(() => told++);
    for (let i = 0; i < 50; i++) list.setRenderer(`v${i}`, view(i));
    expect(told).toBe(0);
    await Promise.resolve();
    expect(told).toBe(1);
    stop();
    list.removeRenderer('v1');
    await Promise.resolve();
    expect(told).toBe(1);
  });
});

describe('keepPortals', () => {
  it('gives the editor this list whenever EditorContent sets one, and none when it clears it', () => {
    const editor = {} as Editor & { contentComponent?: unknown };
    keepPortals(editor);
    editor.contentComponent = createContentComponent();
    expect(Object.keys(editor.contentComponent as object).sort()).toEqual(Object.keys(portalList()).sort());
    const list = editor.contentComponent as ReturnType<typeof portalList>;
    list.setRenderer('a', view(1));
    expect(Object.keys(list.getSnapshot())).toEqual(['a']);
    editor.contentComponent = null;
    expect(editor.contentComponent).toBeNull();
  });
});
