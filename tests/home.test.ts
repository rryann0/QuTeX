// Step 5's small rules: which layout a document opens in (Settings' "Layout
// for documents"), how Recent says when a file was edited, and Recent on the
// in-memory disk the checks use.

import { describe, expect, it } from 'vitest';
import { openingLayout } from '../src/settings.ts';
import { editedLine } from '../src/file/status.ts';
import { makeFake } from '../src/file/fake.ts';

describe('Layout for documents', () => {
  it('by document: as last switched, or else Page', () => {
    expect(openingLayout('document', null)).toBe('page');
    expect(openingLayout('document', 'panes')).toBe('panes');
    expect(openingLayout('document', 'page')).toBe('page');
  });
  it('always Page or always Three panes, whatever the document remembers', () => {
    expect(openingLayout('page', 'panes')).toBe('page');
    expect(openingLayout('panes', 'page')).toBe('panes');
    expect(openingLayout('panes', null)).toBe('panes');
  });
});

describe('Recent', () => {
  const now = new Date(2026, 11, 5, 23, 30);
  it('says when a file was edited', () => {
    expect(editedLine(new Date(2026, 11, 5, 0, 1).getTime(), now)).toBe('Edited today');
    expect(editedLine(new Date(2026, 11, 4, 23, 59).getTime(), now)).toBe('Edited yesterday');
    expect(editedLine(new Date(2026, 10, 28, 12, 0).getTime(), now)).toBe('Edited 2026-11-28');
    expect(editedLine(null, now)).toBe('');
  });

  it('lists each document once, newest first, leaving out files that are gone', async () => {
    const f = makeFake();
    f.put('/a/one.tex', 'x');
    f.put('/a/b/two.tex', 'y');
    await f.disk.remember('/a/one.tex');
    await f.disk.remember('/a/b/two.tex');
    await f.disk.remember('/a/one.tex');
    expect((await f.disk.recent()).map((r) => [r.path, r.folder])).toEqual([
      ['/a/one.tex', '/a'],
      ['/a/b/two.tex', '/a/b'],
    ]);
    f.remove('/a/b/two.tex');
    expect((await f.disk.recent()).map((r) => r.path)).toEqual(['/a/one.tex']);
    expect((await f.disk.recent())[0].modified).toBeTypeOf('number');
  });
});
