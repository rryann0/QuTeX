// The saving rules (src/file/session.ts), on a disk and dialogs held in
// memory (src/file/fake.ts) and a clock the tests move by hand.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DELAYS, Session } from '../src/file/session.ts';
import { makeFake } from '../src/file/fake.ts';
import { withInputs } from '../src/file/inputs.ts';
import { saveLine } from '../src/file/status.ts';

const PATH = '/papers/paper.tex';

// A session on a file holding `text`, with an "editor" whose text the test sets.
function setup(o: { text?: string; autosave?: boolean; path?: string | null } = {}) {
  const fake = makeFake();
  const path = o.path === undefined ? PATH : o.path;
  const start = o.text ?? 'One.\n';
  if (path) fake.put(path, start);
  let editor = start;
  const reloads: string[] = [];
  const session: Session = new Session({
    path,
    name: path ? 'paper.tex' : 'grover-sample.tex',
    diskText: start,
    stamp: path ? fake.files.get(path)!.stamp : null,
    autosave: o.autosave ?? true,
    disk: fake.disk,
    dialogs: fake.dialogs,
    onReload: (text) => {
      reloads.push(text);
      editor = text; // the app draws a new editor, which attaches
      session.attach(() => editor);
    },
  });
  session.attach(() => editor);
  return {
    fake,
    session,
    reloads,
    type(text: string) {
      editor = text;
      session.edited();
    },
    editor: () => editor,
    onDisk: () => fake.files.get(path ?? '')?.text,
    status: () => session.getStatus(),
    line: () => saveLine(session.getStatus()).text,
    wait: (ms: number) => vi.advanceTimersByTimeAsync(ms),
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('autosave on', () => {
  it('saves a moment after typing stops, not while typing', async () => {
    const t = setup();
    t.type('One');
    await t.wait(DELAYS.autosave - 100);
    t.type('One.');
    await t.wait(DELAYS.autosave - 100);
    t.type('One. Two.\n');
    await t.wait(DELAYS.autosave - 100);
    expect(t.onDisk()).toBe('One.\n');
    expect(t.status().dirty).toBe(true);
    await t.wait(200);
    expect(t.onDisk()).toBe('One. Two.\n');
    expect(t.status().dirty).toBe(false);
    expect(t.line()).toBe('Saved automatically');
  });

  it('writes nothing when the text comes back to what the file holds', async () => {
    const t = setup();
    const stamp = t.fake.files.get(PATH)!.stamp;
    t.type('One. Two.\n');
    t.type('One.\n'); // typed and undone
    await t.wait(DELAYS.autosave * 3);
    expect(t.fake.files.get(PATH)!.stamp).toBe(stamp);
  });

  it('saves at once when the window loses focus', async () => {
    const t = setup();
    t.type('Two.\n');
    t.session.blurred();
    await t.wait(0);
    expect(t.onDisk()).toBe('Two.\n');
  });

  it('saves pending changes on closing, without asking', async () => {
    const t = setup();
    t.type('Two.\n');
    expect(await t.session.close()).toBe(true);
    expect(t.onDisk()).toBe('Two.\n');
    expect(t.fake.asked).toEqual([]);
  });

  it('doesn’t take its own save for a change made in another app', async () => {
    const t = setup();
    t.type('Two.\n');
    await t.wait(DELAYS.autosave);
    await t.wait(DELAYS.look * 3);
    expect(t.reloads).toEqual([]);
    expect(t.fake.asked).toEqual([]);
  });
});

describe('another app changes the file', () => {
  it('is reloaded when nothing here is unsaved', async () => {
    const t = setup();
    t.fake.put(PATH, 'Changed in VS Code.\n');
    await t.wait(DELAYS.look);
    expect(t.reloads).toEqual(['Changed in VS Code.\n']);
    expect(t.status().dirty).toBe(false);
    expect(t.line()).toBe('Reloaded: paper.tex was changed in another app');
    await t.wait(DELAYS.reloadedNote);
    expect(t.line()).toBe('Saved automatically');
    expect(t.fake.asked).toEqual([]);
  });

  it('is looked at again before a save, so autosave never writes over it', async () => {
    const t = setup();
    t.type('Mine.\n');
    t.fake.put(PATH, 'Theirs.\n'); // between two looks
    t.fake.answers.push('keep');
    await t.wait(DELAYS.autosave);
    expect(t.fake.asked).toEqual(['paper.tex was changed in another app']);
    // Kept: QuTeX's version is saved over theirs, as asked.
    await t.wait(DELAYS.autosave);
    expect(t.onDisk()).toBe('Mine.\n');
  });

  it('with unsaved changes here, opens the changed file when asked to', async () => {
    const t = setup({ autosave: false });
    t.type('Mine.\n');
    t.fake.put(PATH, 'Theirs.\n');
    t.fake.answers.push('reload');
    await t.wait(DELAYS.look);
    expect(t.reloads).toEqual(['Theirs.\n']);
    expect(t.status().dirty).toBe(false);
    expect(t.fake.kept.size).toBe(0);
  });

  it('with unsaved changes here, keeps them when asked to, and ⌘S saves them', async () => {
    const t = setup({ autosave: false });
    t.type('Mine.\n');
    t.fake.put(PATH, 'Theirs.\n');
    t.fake.answers.push('keep');
    await t.wait(DELAYS.look);
    expect(t.reloads).toEqual([]);
    expect(t.status().dirty).toBe(true);
    expect(t.onDisk()).toBe('Theirs.\n');
    await t.wait(DELAYS.look * 3); // asked once, not every second
    expect(t.fake.asked.length).toBe(1);
    expect(await t.session.save()).toBe(true);
    expect(t.onDisk()).toBe('Mine.\n');
  });

  it('asks nothing when both say the same', async () => {
    const t = setup({ autosave: false });
    t.type('Same.\n');
    t.fake.put(PATH, 'Same.\n');
    await t.wait(DELAYS.look);
    expect(t.fake.asked).toEqual([]);
    expect(t.status().dirty).toBe(false);
  });

  it('holds autosave when the file was moved or deleted, until ⌘S', async () => {
    const t = setup();
    t.fake.remove(PATH);
    await t.wait(DELAYS.look);
    expect(t.line()).toBe('paper.tex was moved or deleted. ⌘S saves it again where it was.');
    expect(saveLine(t.status()).short).toBe('File moved or deleted');
    t.type('Two.\n');
    await t.wait(DELAYS.autosave * 3);
    expect(t.onDisk()).toBeUndefined();
    expect(t.fake.kept.get(PATH)?.text).toBe('Two.\n'); // a recovery copy instead
    expect(await t.session.save()).toBe(true);
    expect(t.onDisk()).toBe('Two.\n');
    expect(t.status().problem).toBeNull();
    expect(t.fake.kept.size).toBe(0);
  });

  it('takes the file back when it returns unchanged', async () => {
    const t = setup();
    const was = t.fake.files.get(PATH)!;
    t.fake.remove(PATH);
    await t.wait(DELAYS.look);
    t.fake.files.set(PATH, was); // moved back, stamp and all
    await t.wait(DELAYS.look);
    expect(t.status().problem).toBeNull();
    expect(t.reloads).toEqual([]);
  });

  it('holds autosave when the file can’t be read any more, until ⌘S', async () => {
    const t = setup();
    t.fake.put(PATH, 'Schrödinger in Latin-1');
    t.fake.unreadable.add(PATH);
    await t.wait(DELAYS.look);
    expect(t.status().problem?.kind).toBe('unreadable');
    expect(saveLine(t.status()).short).toBe('Can’t read the file');
    t.type('Two.\n');
    await t.wait(DELAYS.autosave * 3);
    expect(t.onDisk()).toBe('Schrödinger in Latin-1');
    t.fake.unreadable.delete(PATH);
    expect(await t.session.save()).toBe(true);
    expect(t.onDisk()).toBe('Two.\n');
  });
});

describe('autosave off', () => {
  it('saves only on ⌘S, and keeps a recovery copy meanwhile', async () => {
    const t = setup({ autosave: false });
    t.type('Two.\n');
    expect(t.line()).toBe('Not saved: ⌘S saves');
    await t.wait(DELAYS.recovery);
    expect(t.onDisk()).toBe('One.\n');
    expect(t.fake.kept.get(PATH)?.text).toBe('Two.\n');
    expect(await t.session.save()).toBe(true);
    expect(t.onDisk()).toBe('Two.\n');
    expect(t.fake.kept.size).toBe(0);
    expect(t.line()).toBe('Saved');
  });

  it('keeps a recovery copy at once when the window loses focus', async () => {
    const t = setup({ autosave: false });
    t.type('Two.\n');
    t.session.blurred();
    await t.wait(0);
    expect(t.fake.kept.get(PATH)?.text).toBe('Two.\n');
  });

  it('asks on closing: Cancel keeps the window open', async () => {
    const t = setup({ autosave: false });
    t.type('Two.\n');
    t.fake.answers.push('cancel');
    expect(await t.session.close()).toBe(false);
    expect(t.fake.asked).toEqual(['Do you want to save the changes to paper.tex?']);
    expect(t.onDisk()).toBe('One.\n');
  });

  it('asks on closing: Save saves', async () => {
    const t = setup({ autosave: false });
    t.type('Two.\n');
    t.fake.answers.push('save');
    expect(await t.session.close()).toBe(true);
    expect(t.onDisk()).toBe('Two.\n');
  });

  it('asks on closing: Don’t Save throws the changes and their recovery copy away', async () => {
    const t = setup({ autosave: false });
    t.type('Two.\n');
    await t.wait(DELAYS.recovery);
    t.fake.answers.push('dont-save');
    expect(await t.session.close()).toBe(true);
    expect(t.onDisk()).toBe('One.\n');
    expect(t.fake.kept.size).toBe(0);
  });

  it('asks once when closing and quitting at the same time', async () => {
    const t = setup({ autosave: false });
    t.type('Two.\n');
    t.fake.answers.push('cancel');
    const [byWindow, byQuit] = await Promise.all([t.session.close(), t.session.close()]);
    expect([byWindow, byQuit]).toEqual([false, false]);
    expect(t.fake.asked).toEqual(['Do you want to save the changes to paper.tex?']);
    // Asked again later, it asks again.
    t.fake.answers.push('dont-save');
    expect(await t.session.close()).toBe(true);
    expect(t.fake.asked.length).toBe(2);
  });

  it('closes without asking when nothing is unsaved', async () => {
    const t = setup({ autosave: false });
    expect(await t.session.close()).toBe(true);
    expect(t.fake.asked).toEqual([]);
  });

  it('saves the unsaved changes when autosave is turned back on', async () => {
    const t = setup({ autosave: false });
    t.type('Two.\n');
    t.session.setAutosave(true);
    await t.wait(DELAYS.autosave);
    expect(t.onDisk()).toBe('Two.\n');
  });
});

describe('a save that fails', () => {
  it('says so, keeps a recovery copy and asks on closing; ⌘S tries again', async () => {
    const t = setup();
    t.fake.failing.add(PATH);
    t.type('Two.\n');
    await t.wait(DELAYS.autosave);
    expect(t.line()).toBe('Couldn’t save paper.tex: permission denied. Your changes are still here; ⌘S tries again.');
    expect(saveLine(t.status()).warn).toBe(true);
    expect(saveLine(t.status()).short).toBe('Couldn’t save'); // the status bar's red words; a notice says it whole
    expect(t.fake.kept.get(PATH)?.text).toBe('Two.\n');
    t.fake.answers.push('cancel');
    expect(await t.session.close()).toBe(false);
    t.fake.failing.delete(PATH);
    expect(await t.session.save()).toBe(true);
    expect(t.onDisk()).toBe('Two.\n');
    expect(t.status().problem).toBeNull();
    expect(t.fake.kept.size).toBe(0);
  });
});

describe('the sample, saved nowhere yet', () => {
  it('is never autosaved; ⌘S asks where, then it is a file like any other', async () => {
    const t = setup({ path: null });
    t.type('Edited sample.\n');
    expect(t.line()).toBe('Sample, not saved: ⌘S saves a copy');
    await t.wait(DELAYS.autosave * 3);
    expect(t.fake.files.size).toBe(0);
    expect(t.fake.kept.size).toBe(0);
    t.fake.answers.push('/papers/grover.tex');
    expect(await t.session.save()).toBe(true);
    expect(t.fake.files.get('/papers/grover.tex')?.text).toBe('Edited sample.\n');
    expect(t.status()).toMatchObject({ name: 'grover.tex', path: '/papers/grover.tex', dirty: false });
    // From now on it is autosaved and looked at.
    t.type('Edited again.\n');
    await t.wait(DELAYS.autosave);
    expect(t.fake.files.get('/papers/grover.tex')?.text).toBe('Edited again.\n');
    t.fake.put('/papers/grover.tex', 'From VS Code.\n');
    await t.wait(DELAYS.look);
    expect(t.reloads).toEqual(['From VS Code.\n']);
  });

  it('asks on closing when edited; Save with no place picked keeps the window open', async () => {
    const t = setup({ path: null });
    t.type('Edited sample.\n');
    t.fake.answers.push('save'); // then the Save dialog gets no answer: cancelled
    expect(await t.session.close()).toBe(false);
    expect(t.fake.asked).toEqual(['Do you want to save the changes to grover-sample.tex?', 'Save grover-sample.tex']);
  });
});

describe('a text restored from a recovery copy', () => {
  it('is unsaved from the start, and autosaved', async () => {
    const fake = makeFake();
    fake.put(PATH, 'On disk.\n');
    const session = new Session({
      path: PATH,
      name: 'paper.tex',
      diskText: 'On disk.\n',
      stamp: fake.files.get(PATH)!.stamp,
      autosave: true,
      disk: fake.disk,
      dialogs: fake.dialogs,
      onReload: () => {},
    });
    session.attach(() => 'Restored.\n');
    expect(session.getStatus().dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(DELAYS.autosave);
    expect(fake.files.get(PATH)?.text).toBe('Restored.\n');
  });

  it('of a file that is gone waits for ⌘S', async () => {
    const fake = makeFake();
    const session = new Session({ path: PATH, name: 'paper.tex', diskText: null, stamp: null, autosave: true, disk: fake.disk, dialogs: fake.dialogs, onReload: () => {} });
    session.attach(() => 'Restored.\n');
    await vi.advanceTimersByTimeAsync(DELAYS.autosave * 3);
    expect(fake.files.size).toBe(0);
    expect(saveLine(session.getStatus()).text).toBe('paper.tex was moved or deleted. ⌘S saves it again where it was.');
    expect(await session.save()).toBe(true);
    expect(fake.files.get(PATH)?.text).toBe('Restored.\n');
  });
});

describe('renamed from the home screen while shown (v0.4 step 4’s follow-up)', () => {
  it('waits for a save under way, then saves and looks under the new name only', async () => {
    const t = setup();
    t.type('One. Two.\n');
    const saving = t.session.save('user');
    const renamed = t.session.rename(async (path) => {
      const f = t.fake.files.get(path)!;
      t.fake.files.delete(path);
      t.fake.files.set('/papers/notes.tex', f);
      return '/papers/notes.tex';
    });
    await saving;
    await renamed;
    expect(t.fake.files.get('/papers/notes.tex')?.text).toBe('One. Two.\n');
    expect(t.fake.files.has(PATH)).toBe(false);
    expect(t.status().path).toBe('/papers/notes.tex');
    expect(t.status().name).toBe('notes.tex');
    t.type('One. Two. Three.\n');
    await t.wait(DELAYS.autosave + 100);
    await t.wait(DELAYS.look + 100);
    expect(t.fake.files.get('/papers/notes.tex')?.text).toBe('One. Two. Three.\n');
    expect(t.fake.files.has(PATH)).toBe(false);
    expect(t.status().problem).toBe(null);
  });

  it('keeps its name when the rename fails', async () => {
    const t = setup();
    await expect(t.session.rename(async () => Promise.reject('There’s already a file called notes.tex in that folder.'))).rejects.toMatch('already');
    expect(t.status().path).toBe(PATH);
    t.type('Two.\n');
    await t.wait(DELAYS.autosave + 100);
    expect(t.onDisk()).toBe('Two.\n');
  });
});

// The chapter in a window by itself, and its document in another (v0.5 step
// 7's limits): two sessions on the same disk.
describe('a chapter open twice', () => {
  const MAIN = '\\documentclass{article}\n\\begin{document}\nOpening.\n\n\\input{part}\n\\end{document}\n';
  const twice = async (autosave = true) => {
    const fake = makeFake();
    fake.put('/t/main.tex', MAIN);
    fake.put('/t/part.tex', 'Part.\n');
    const open = async (path: string) => {
      const disk = withInputs(fake.disk);
      const opened = await disk.read(path);
      let editor = opened.text;
      const session: Session = new Session({
        path,
        name: path.slice(3),
        diskText: opened.text,
        stamp: opened.stamp,
        autosave,
        disk,
        dialogs: fake.dialogs,
        onReload: (text) => {
          editor = text;
          session.attach(() => editor);
        },
      });
      session.attach(() => editor);
      return { session, text: () => editor, type: (from: string, to: string) => ((editor = editor.replace(from, to)), session.edited()) };
    };
    return { fake, main: await open('/t/main.tex'), part: await open('/t/part.tex'), on: (p: string) => fake.files.get(`/t/${p}`)!.text };
  };

  it('each window shows what the other saved', async () => {
    const t = await twice();
    t.part.type('Part.', 'Part, from its own window.');
    await vi.advanceTimersByTimeAsync(3000);
    expect(t.main.text()).toContain('from its own window');
    t.main.type('its own window', 'both windows');
    await vi.advanceTimersByTimeAsync(3000);
    expect(t.part.text()).toBe('Part, from both windows.\n');
    expect(t.fake.asked).toEqual([]);
  });

  it('typing in both at once keeps both, when it is in different files', async () => {
    const t = await twice();
    t.part.type('Part.', 'New part.');
    t.main.type('Opening.', 'New opening.');
    await vi.advanceTimersByTimeAsync(4000);
    expect([t.on('main.tex'), t.on('part.tex')]).toEqual([MAIN.replace('Opening', 'New opening'), 'New part.\n']);
    expect(t.main.text()).toContain('New opening.');
    expect(t.main.text()).toContain('New part.');
    expect(t.main.session.getStatus().dirty).toBe(false);
    expect(t.fake.asked).toEqual([]);
  });

  it('asks when both changed the same file', async () => {
    const t = await twice(false);
    t.main.type('Part.', 'Part here.');
    t.part.type('Part.', 'Part there.');
    await t.part.session.save('user');
    await vi.advanceTimersByTimeAsync(1500);
    expect(t.fake.asked).toHaveLength(1);
  });

  it('closing with edits saves them with the other window’s', async () => {
    const t = await twice();
    t.fake.put('/t/part.tex', 'Another app’s.\n');
    t.main.type('Opening.', 'Last words.');
    expect(await t.main.session.close()).toBe(true);
    expect([t.on('main.tex'), t.on('part.tex')]).toEqual([MAIN.replace('Opening.', 'Last words.'), 'Another app’s.\n']);
  });
});
