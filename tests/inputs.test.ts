// The files a document brings in with \input (docs/SPEC.md, "Files a document
// brings in"): read into the page, written back each to its own, saved and
// noticed together, and kept whole in the editor.

import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode, Slice } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { readLog } from '../src/compile/log.ts';
import { placeErrors } from '../src/compile/place.ts';
import { deleteBlock, moveBlock } from '../src/editor/blockMenu.ts';
import { fromEditor, toEditorContent } from '../src/editor/convert.ts';
import { copiedSlice } from '../src/editor/copies.ts';
import { againLines, filesPlugin, folderAt, outerFiles, ownBlocks } from '../src/editor/files.ts';
import { schemaExtensions } from '../src/editor/schema.ts';
import { makeFake } from '../src/file/fake.ts';
import { withInputs } from '../src/file/inputs.ts';
import { blockChanges } from '../src/git/changes.ts';
import { docFiles } from '../src/git/files.ts';
import { bringIn, definedBy, inputPath, lineIn, mainText, namesOn, pack, readAll, rootNamed, saved, unpack, wholePreamble, writeAll } from '../src/latex/inputs.ts';
import type { FileText } from '../src/latex/inputs.ts';
import type { Block, TexDocument } from '../src/latex/model.ts';
import type { TableData } from '../src/latex/table.ts';
import { counting } from '../src/latex/numbering.ts';
import { macrosOf } from '../src/latex/printed.ts';
import { emptyLayout } from '../src/latex/write.ts';
import { asOneFile } from '../src/sync/lines.ts';
import { readSynctex } from '../src/sync/synctex.ts';

const dir = new URL('./fixtures/files/', import.meta.url);
const main = readFileSync(new URL('paper.tex', dir), 'utf8');
const files = readdirSync(dir, { recursive: true })
  .map(String)
  .filter((p) => p.endsWith('.tex') && p !== 'paper.tex')
  .map((path) => ({ path, text: readFileSync(new URL(path, dir), 'utf8') }));
const paper = pack({ main, files });
const kinds = (doc: TexDocument) => doc.blocks.map((b) => (b.kind === 'file' ? `${b.edge === 'start' ? '<' : '>'} ${b.path}` : b.kind));
const textOf = (packed: string, path: string) => unpack(packed).files.find((f) => f.path === path)?.text;

describe('reading and writing', () => {
  test('the files it brings in stand in their places, the preamble’s does not', () => {
    expect(kinds(readAll(paper))).toEqual([
      ...['title', '< sections/intro.tex', 'heading', 'paragraph', 'paragraph', '> sections/intro.tex'],
      ...['heading', 'paragraph', '< sections/algorithm.tex', 'heading', 'paragraph', 'equation', 'theorem'],
      ...['< sections/oracle.tex', 'heading', 'paragraph', '> sections/oracle.tex', 'paragraph', '> sections/algorithm.tex'],
      ...['< sections/summary.tex', 'heading', 'paragraph', '> sections/summary.tex'],
    ]);
  });

  test('unedited, every file is written back byte for byte', () => {
    expect(writeAll(readAll(paper))).toBe(paper);
    const odd = pack({ main: '\\begin{document}\r\n\\input{a}\r\n\\end{document}', files: [{ path: 'a.tex', text: '\ufeffNo line break at the end' }] });
    expect(writeAll(readAll(odd))).toBe(odd);
  });

  test('an edit goes to its own file only, with the main file’s way of writing letters', () => {
    const doc = readAll(paper);
    const at = doc.blocks.findIndex((b) => b.kind === 'heading' && b.source?.includes('oracle'));
    doc.blocks[at] = { ...doc.blocks[at], source: undefined, content: [{ type: 'text', text: 'Gödel', marks: [] }] } as TexDocument['blocks'][number];
    const out = writeAll(doc);
    expect(textOf(out, 'sections/oracle.tex')).toBe(files.find((f) => f.path === 'sections/oracle.tex')!.text.replace('The oracle}', 'Gödel}'));
    expect(unpack(out).files.filter((f) => f.text !== textOf(paper, f.path)).map((f) => f.path)).toEqual(['sections/oracle.tex']);
    expect(mainText(out)).toBe(main);
  });

  test('a file stays an \\input line when it can’t be shown', () => {
    const kindsOf = (body: string, a: string) => kinds(readAll(pack({ main: `\\begin{document}\n${body}\n\\end{document}\n`, files: [{ path: 'a.tex', text: a }] })));
    expect(kindsOf('\\input{a}', '\\documentclass{article}\\begin{document}x\\end{document}')).toEqual(['raw']);
    expect(kindsOf('\\input{a}\n\n\\input{a}', 'Text.')).toEqual(['< a.tex', 'paragraph', '> a.tex', 'raw']); // twice
    expect(kindsOf('\\begin{center}\n\\input{a}\n\\end{center}', 'Text.')).toEqual(['raw']);
    expect(kindsOf('\\input{a}', '\\input{a}')).toEqual(['< a.tex', 'raw', '> a.tex']); // itself
    expect(kindsOf('\\input{b}', 'Text.')).toEqual(['raw']); // not there
  });

  test('an empty file has a line to type on, which is not written', () => {
    for (const text of ['', '\n']) {
      const packed = pack({ main: '\\begin{document}\n\\input{a}\n\nAfter.\n\\end{document}\n', files: [{ path: 'a.tex', text }] });
      const doc = readAll(packed);
      expect(kinds(doc)).toEqual(['< a.tex', 'paragraph', '> a.tex', 'paragraph']);
      expect(writeAll(doc)).toBe(packed);
      doc.blocks[1] = { ...doc.blocks[1], source: undefined, content: [{ type: 'text', text: 'Typed.', marks: [] }] } as TexDocument['blocks'][number];
      expect(unpack(writeAll(doc))).toEqual({ main: unpack(packed).main, files: [{ path: 'a.tex', text: `Typed.${text}` }] });
    }
  });

  test('a chapter opened by itself is read by its document’s preamble', () => {
    const text = '\\begin{claimlike}\nWords of $\\half$.\n\\end{claimlike}\n';
    const within = '\\documentclass{article}\n\\newtheorem{claimlike}{Lemma}\n';
    expect(kinds(readAll(text))).toEqual(['raw']);
    const doc = readAll(text, within);
    expect(kinds(doc)).toEqual(['theorem']);
    expect(writeAll(doc)).toBe(text);
    expect(readAll(`${within}\\begin{document}\nA.\n\\end{document}`, 'other').within).toBeUndefined();
  });

  test('a comment can name a chapter’s main file', () => {
    expect(rootNamed('/a/b/c.tex', '% !TEX root = ../main.tex\nWords')).toBe('/a/main.tex');
    expect(rootNamed('/a/b/c.tex', 'x\r\n%!TeX root=./main.tex \r\n')).toBe('/a/b/main.tex');
    expect(rootNamed('/a/b/c.tex', 'The TEX root = none')).toBeNull();
  });

  test('which names mean a file below the document’s folder', () => {
    expect(['a', './a.tex', 'sections/a', ' a '].map(inputPath)).toEqual(['a.tex', 'a.tex', 'sections/a.tex', 'a.tex']);
    for (const no of ['', '../a', '/etc/a', 'a/../../b', 'main.bbl', 'fig.tikz', '\\jobname', 'a//b', '~/a', 'C:\\a']) expect(inputPath(no), no).toBeNull();
  });

  test('what the preamble’s own files define is known, and their text isn’t written', () => {
    const whole = wholePreamble('\\usepackage{amsmath,mine}\n% \\input{not}\n\\input{commands}\n', [
      { path: 'mine.sty', text: '\\RequirePackage{more}' },
      { path: 'more.sty', text: '\\newcommand{\\deep}{d}' },
      { path: 'not.tex', text: '\\newcommand{\\commented}{c}' },
      { path: 'commands.tex', text: '\\newtheorem{lem}{Lemma}' },
    ]);
    expect(macrosOf(whole!).get('deep')).toMatchObject({ body: 'd' });
    expect(macrosOf(whole!).has('commented')).toBe(false);
    expect(counting(whole).theorems.has('lem')).toBe(true);
  });
});

describe('lines, errors and the PDF', () => {
  const doc = readAll(paper);
  const layout = emptyLayout();
  const text = writeAll(doc, layout);
  const idOf = (source: string) => doc.blocks.find((b) => b.source?.includes(source))!.id;
  const lineOf = (file: string | undefined, has: string) => (file ? textOf(text, file)! : main).split('\n').findIndex((l) => l.includes(has)) + 1;

  test('the lines of all the files make one count, in the order of the page', () => {
    expect(layout.blocks.map((b) => b.id)).toEqual(doc.blocks.map((b) => b.id));
    const lines = layout.blocks.map((b) => b.line);
    expect(lines).toEqual([...lines].sort((a, b) => a - b));
    for (const [file, has] of [[undefined, 'How many'], ['sections/algorithm.tex', 'The algorithm'], ['sections/oracle.tex', 'flips'], ['sections/algorithm.tex', 'two reflections'], ['sections/summary.tex', 'Summary']] as const)
      expect(layout.blocks.find((b) => b.id === idOf(has))!.line, has).toBe(lineIn(layout, lineOf(file, has), file));
    expect(lineIn(layout, 3, 'elsewhere.tex')).toBeNull();
  });

  test('an error in a file goes on its block, with the file’s own line', () => {
    const line = lineOf('sections/oracle.tex', 'flips');
    const log = [
      `/b/./sections/oracle.tex:${line}: Undefined control sequence.\nl.${line} \\oops`,
      `/b/paper.tex:${lineOf(undefined, 'Counting')}: Missing $ inserted.\nl.1 x`,
      '/b/other.sty:4: Bad thing.\nl.4 x',
    ].join('\n\n');
    expect(placeErrors(readLog(log), '/b/paper.tex', layout)).toMatchObject([
      { where: { kind: 'block', id: idOf('flips') }, line, part: 'sections/oracle.tex' },
      { where: { kind: 'block', id: idOf('Counting') } },
      { where: { kind: 'file', name: 'other.sty' } },
    ]);
  });

  test('SyncTeX’s record reads as one file’s', () => {
    const line = lineOf('sections/oracle.tex', 'flips');
    const sync = readSynctex(`Input:1:/b/paper.tex\nInput:7:/b/./sections/oracle.tex\nInput:8:/tex/article.cls\nContent:\n{1\n(7,${line}:0,0:100,10,0\ng7,${line}:0,0\ng8,2:0,0\n)\n}1\n`);
    const [box] = asOneFile(sync, 1, '/b/paper.tex', layout).pages.get(1)!.roots;
    expect([box.tag, box.line]).toEqual([1, lineIn(layout, line, 'sections/oracle.tex')]);
    expect(box.kids!.map((k) => k.tag)).toEqual([1, 8]);
  });
});

describe('a line typed in the page', () => {
  const body = (text: string) => `\\documentclass{article}\n\\begin{document}\n\n${text}\n\n\\end{document}\n`;
  const at = (doc: TexDocument) => doc.blocks.findIndex((b) => b.kind === 'raw');
  const bring = (doc: TexDocument, files: FileText[], shown: string[] = []) => {
    const i = at(doc);
    const blocks = bringIn(doc, doc.blocks[i], files, new Set(shown), doc.preamble);
    return blocks && { ...doc, blocks: doc.blocks.flatMap((b, j) => (j === i ? blocks : b)) };
  };
  const files = [
    { path: 'new.tex', text: '  New   text.\n\n\\input{deeper}\n' },
    { path: 'deeper.tex', text: '\\section{Deeper}\n' },
  ];

  test('brings in the file and those it brings in, all saved as they were', () => {
    const doc = readAll(body('One.\n\n\\input{new} % here\n\nTwo.'));
    const now = bring(doc, files)!;
    expect(now.blocks.map((b) => (b.kind === 'file' ? `${b.edge} ${b.path}` : b.kind))).toEqual(['paragraph', 'start new.tex', 'paragraph', 'start deeper.tex', 'heading', 'end deeper.tex', 'end new.tex', 'paragraph']);
    expect(unpack(writeAll(now))).toEqual({ main: body('One.\n\n\\input{new} % here\n\nTwo.'), files: [files[1], files[0]] });
  });

  test('stays a line when the file is in the page already, is missing, or is a document of its own', () => {
    expect(bring(readAll(body('\\input{new}')), [])).toBeNull();
    expect(bring(readAll(body('\\input{new}')), [{ path: 'new.tex', text: body('x') }])).toBeNull();
    const doc = readAll(pack({ main: body('\\input{new}\n\n\\input{new}'), files }));
    expect(bring(doc, files, ['new.tex', 'deeper.tex'])).toBeNull();
  });

  test('several in one block each bring theirs, the rest of it as blocks', () => {
    const typed = '% two of them\n\\input{new}\n\\input{gone}\n\nWords.\n\\input{deeper}';
    const doc = readAll(body('One.\n\n\\input{x}\n\nTwo.'));
    const i = at(doc);
    doc.blocks[i] = { ...doc.blocks[i], source: undefined, latex: typed } as TexDocument['blocks'][number];
    const now = bring(doc, [{ path: 'new.tex', text: 'New.\n' }, files[1]])!;
    expect(now.blocks.map((b) => (b.kind === 'file' ? `${b.edge} ${b.path}` : b.kind))).toEqual(
      ['paragraph', 'raw', 'start new.tex', 'paragraph', 'end new.tex', 'raw', 'paragraph', 'start deeper.tex', 'heading', 'end deeper.tex', 'paragraph'],
    );
    expect(unpack(writeAll(now)).main).toBe(body(`One.\n\n${typed}\n\nTwo.`));
  });

  test('which lines name files', () => {
    expect(namesOn('\\input{a} % here')).toEqual(['a']);
    expect(namesOn('\\input{}')).toEqual(['']);
    expect(namesOn('\\input{a}\n\\include{b}\n')).toEqual(['a', 'b']);
    expect(namesOn('\\begin{center}\n\\input{a}\n\\end{center}')).toEqual([]);
    expect(namesOn('See \\input{a} here')).toEqual([]);
  });

  test('an undone one is no change to save, one typed in is', () => {
    const disk = pack({ main: 'a', files });
    expect(saved('a', disk)).toBe(true);
    expect(saved('b', disk)).toBe(false);
    expect(saved(pack({ main: 'a', files: [files[0], { ...files[1], text: 'x' }] }), disk)).toBe(false);
    expect(saved(pack({ main: 'a', files }), 'a')).toBe(false);
    expect(saved('a', null)).toBe(false);
  });
});

describe('the disk', () => {
  const open = async () => {
    const fake = makeFake();
    for (const f of [{ path: 'paper.tex', text: main }, ...files]) fake.put(`/p/${f.path}`, f.text);
    const disk = withInputs(fake.disk);
    return { fake, disk, opened: await disk.read('/p/paper.tex') };
  };
  const stamps = (fake: ReturnType<typeof makeFake>) => Object.fromEntries([...fake.files].map(([p, f]) => [p, f.stamp]));

  test('a document with its files is one text, and one alone is read as before', async () => {
    const { fake, disk, opened } = await open();
    expect(opened.text).toBe(paper);
    expect(await disk.stamp('/p/paper.tex')).toBe(opened.stamp);
    fake.put('/p/alone.tex', 'Text.');
    expect(await disk.read('/p/alone.tex')).toEqual(await fake.disk.read('/p/alone.tex'));
  });

  test('a save writes only the files that changed', async () => {
    const { fake, disk } = await open();
    const before = stamps(fake);
    const next = pack({ main, files: files.map((f) => (f.path === 'sections/intro.tex' ? { ...f, text: 'New.' } : f)) });
    const stamp = await disk.write('/p/paper.tex', next);
    expect(await disk.stamp('/p/paper.tex')).toBe(stamp);
    const after = stamps(fake);
    expect(Object.keys(after).filter((p) => after[p] !== before[p])).toEqual(['/p/sections/intro.tex']);
    expect((await disk.read('/p/paper.tex')).text).toBe(next);
  });

  test('a change to any of them, or one gone, is noticed', async () => {
    const { fake, disk, opened } = await open();
    fake.put('/p/commands.tex', '% other');
    expect(await disk.stamp('/p/paper.tex')).not.toBe(opened.stamp);
    const again = await disk.read('/p/paper.tex');
    expect(textOf(again.text, 'commands.tex')).toBe('% other');
    fake.remove('/p/sections/intro.tex');
    expect(await disk.stamp('/p/paper.tex')).not.toBe(again.stamp);
    const without = await disk.read('/p/paper.tex');
    expect(textOf(without.text, 'sections/intro.tex')).toBeUndefined();
    fake.put('/p/sections/intro.tex', 'Back.');
    expect(await disk.stamp('/p/paper.tex')).not.toBe(without.stamp);
    fake.remove('/p/paper.tex');
    expect(await disk.stamp('/p/paper.tex')).toBeNull();
    // ⌘S puts a document that is gone back.
    await disk.write('/p/paper.tex', paper);
    expect(fake.files.get('/p/paper.tex')!.text).toBe(main);
  });

  test('a file a typed line brings in is read with its own, and watched and saved with the rest', async () => {
    const { fake, disk, opened } = await open();
    fake.put('/p/new.tex', 'New.\n\n\\input{deeper}\n');
    fake.put('/p/deeper.tex', 'Deeper.\n');
    const { files: got, stamp } = await disk.bring!('/p/paper.tex', 'new');
    expect(got.map((f) => f.path)).toEqual(['new.tex', 'deeper.tex']);
    expect(stamp).not.toBe(opened.stamp);
    expect(await disk.stamp('/p/paper.tex')).toBe(stamp);
    const before = stamps(fake);
    await disk.write('/p/paper.tex', pack({ main: `${main}\\input{new}\n`, files: [...files, ...got] }));
    const after = stamps(fake);
    expect(Object.keys(after).filter((p) => after[p] !== before[p])).toEqual(['/p/paper.tex']);
    const now = await disk.stamp('/p/paper.tex');
    fake.put('/p/deeper.tex', 'Changed.\n');
    expect(await disk.stamp('/p/paper.tex')).not.toBe(now);
  });

  test('one that isn’t there yet is looked for', async () => {
    const { fake, disk } = await open();
    const { files: got, stamp } = await disk.bring!('/p/paper.tex', 'later');
    expect(got).toEqual([]);
    expect(await disk.stamp('/p/paper.tex')).toBe(stamp);
    fake.put('/p/later.tex', 'Here.\n');
    expect(await disk.stamp('/p/paper.tex')).not.toBe(stamp);
    expect((await disk.bring!('/p/paper.tex', 'later')).files).toEqual([{ path: 'later.tex', text: 'Here.\n' }]);
  });

  test('a new one is made empty, never over another, and then brought in', async () => {
    const { fake, disk } = await open();
    expect(await disk.missing!('/p/paper.tex', 'parts/new')).toBe(true);
    await disk.make('/p/paper.tex', 'parts/new');
    expect(await disk.missing!('/p/paper.tex', 'parts/new')).toBe(false);
    expect((await disk.bring!('/p/paper.tex', 'parts/new')).files).toEqual([{ path: 'parts/new.tex', text: '\n' }]);
    await expect(disk.make('/p/paper.tex', 'sections/intro')).rejects.toContain('there already');
    await expect(disk.make('/p/paper.tex', '../out')).rejects.toContain('document’s folder');
    expect(fake.files.has('/out.tex')).toBe(false);
  });

  test('a chapter’s document is found by what it brings in, or as the chapter names it', async () => {
    const { fake, disk } = await open();
    fake.put('/p/another.tex', '\\begin{document}\n\\end{document}');
    const found = await disk.mainOf!('/p/sections/oracle.tex', textOf(paper, 'sections/oracle.tex')!); // in a file it brings in
    expect(found?.path).toBe('/p/paper.tex');
    expect(macrosOf(found!.whole).size).toBeGreaterThan(0);
    fake.put('/p/sections/loose.tex', 'Words.');
    expect(await disk.mainOf!('/p/sections/loose.tex', 'Words.')).toBeNull();
    expect((await disk.mainOf!('/p/sections/loose.tex', '% !TEX root = ../another.tex\nWords.'))?.path).toBe('/p/another.tex');
  });

  test('a subfile’s document is the one its class names, and it has both preambles', async () => {
    const { fake, disk } = await open();
    const sub = '\\documentclass[../paper]{subfiles}\n\\newcommand{\\here}{mine}\n\\begin{document}\nA \\here{} word.\n\\end{document}\n';
    fake.put('/p/sections/sub.tex', sub);
    const main = (await disk.mainOf!('/p/sections/sub.tex', sub))!;
    expect(main).toMatchObject({ path: '/p/paper.tex', subfile: true });
    const doc = readAll(sub, main.whole);
    expect(macrosOf(definedBy(doc, doc.preamble)!).has('here')).toBe(true);
    expect(macrosOf(definedBy(doc, doc.preamble)!).size).toBe(macrosOf(main.whole).size + 1);
    expect(writeAll(doc)).toBe(sub);
    // A document of its own isn't part of one near it, and neither is a
    // subfile whose main document isn't there.
    expect(await disk.mainOf!('/p/sections/own.tex', '\\begin{document}\n\\end{document}')).toBeNull();
    expect(await disk.mainOf!('/p/sections/sub.tex', sub.replace('../paper', '../gone'))).toBeNull();
    // Its files are its own folder's, as TeX's are.
    const alone = sub.replace('A ', '\\input{part}\n\nA ');
    fake.put('/p/sections/sub.tex', alone);
    fake.put('/p/sections/part.tex', 'Here.\n');
    expect(unpack((await disk.read('/p/sections/sub.tex')).text).files).toEqual([{ path: 'part.tex', text: 'Here.\n' }]);
  });

  test('the files a chapter’s document keeps its preamble in are told apart from the rest', async () => {
    const { fake, disk } = await open();
    const main = (await disk.mainOf!('/p/sections/oracle.tex', ''))!;
    expect([...main.from.keys()]).toContain('/p/paper.tex');
    expect([...main.from.keys()].some((p) => p.includes('/sections/'))).toBe(false);
    for (const [p, stamp] of main.from) expect(await fake.disk.stamp(p)).toBe(stamp);
  });

  test('a chapter opened by itself finds its files from its document’s folder', async () => {
    const { fake, disk } = await open();
    const { text } = await disk.read('/p/sections/algorithm.tex');
    expect(unpack(text).files.map((f) => f.path)).toEqual(['sections/oracle.tex']);
    expect(await disk.missing!('/p/sections/algorithm.tex', 'sections/oracle')).toBe(false);
    await disk.make!('/p/sections/algorithm.tex', 'sections/new');
    expect(fake.files.has('/p/sections/new.tex')).toBe(true);
    const { main, files: own } = unpack(text);
    await disk.write('/p/sections/algorithm.tex', pack({ main, files: own.map((f) => ({ ...f, text: `${f.text}More.\n` })) }));
    expect(fake.files.get('/p/sections/oracle.tex')!.text).toMatch(/More\.\n$/);
    expect(fake.files.has('/p/sections/sections/oracle.tex')).toBe(false);
  });

  test('one that can’t be saved doesn’t make the others look changed elsewhere', async () => {
    const { fake, disk, opened } = await open();
    const next = pack({ main: `${main}% end\n`, files: files.map((f) => ({ ...f, text: `${f.text}% x\n` })) });
    fake.failing.add('/p/sections/summary.tex');
    await expect(disk.write('/p/paper.tex', next)).rejects.toContain('summary.tex');
    expect(await disk.stamp('/p/paper.tex')).toBe(opened.stamp);
    fake.failing.clear();
    await disk.write('/p/paper.tex', next);
    expect((await disk.read('/p/paper.tex')).text).toBe(next);
  });
});

describe('in the editor', () => {
  const schema = getSchema(schemaExtensions);
  const said: string[] = [];
  // Enough of a view for the commands, which dispatch one transaction.
  const open = (text = paper) => {
    const doc = readAll(text);
    const view = {
      state: EditorState.create({ doc: schema.nodeFromJSON(toEditorContent(doc)), plugins: [filesPlugin(() => (t) => void said.push(t))] }),
      dispatch(tr: EditorState['tr']) {
        this.state = this.state.apply(tr);
      },
    };
    const at = (has: string) => {
      let found = -1;
      view.state.doc.forEach((n, pos) => void (found < 0 && (n.textContent.includes(has) || (n.type.name === 'file' && `${n.attrs.edge} ${n.attrs.path as string}` === has)) && (found = pos)));
      return found;
    };
    return { view: view as unknown as EditorView, at, saved: () => writeAll(fromEditor(view.state.doc, doc)), shown: () => kinds(fromEditor(view.state.doc, doc)) };
  };

  test('unedited, the same bytes', () => expect(open().saved()).toBe(paper));

  test('a file inside others names them: all where it starts, the one that goes on where it ends', () => {
    const deep = pack({
      main: '\\documentclass{article}\n\\begin{document}\n\\input{a}\n\\end{document}\n',
      files: [['a', 'One.\n\n\\input{b}\n'], ['b', 'Two.\n\n\\input{c}\n'], ['c', 'Three.\n']].map(([p, text]) => ({ path: `${p}.tex`, text })),
    });
    expect(outerFiles(open(deep).view.state.doc).map((f) => f.text)).toEqual(['a.tex', 'a.tex › b.tex', 'b.tex', 'a.tex']);
  });

  test('a line that brings in a file again names it', () => {
    const twice = pack({ main: '\\documentclass{article}\n\\begin{document}\n\\input{a}\n\n\\input{a}\n\n\\input{gone}\n\\end{document}\n', files: [{ path: 'a.tex', text: 'One.\n' }] });
    expect(againLines(open(twice).view.state.doc).map((l) => l.path)).toEqual(['a.tex']);
  });

  test('a change that cuts into a file is refused, and said', () => {
    const { view, at, saved } = open();
    const edge = at('start sections/intro.tex');
    view.dispatch(view.state.tr.delete(edge, edge + 1));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at('Checking') + 5, at('How many') + 5)).deleteSelection());
    expect(said).toHaveLength(2);
    expect(said[0]).toContain('sections/intro.tex');
    expect(saved()).toBe(paper);
  });

  test('taken out, its line goes and nothing is written to it', () => {
    const { view, at, saved } = open();
    deleteBlock(view, at('end sections/algorithm.tex'));
    const out = unpack(saved());
    expect(out.main).toBe(main.replace('\\input{sections/algorithm} % the main part\n', ''));
    expect(out.files.map((f) => f.path)).toEqual(['commands.tex', 'sections/intro.tex', 'sections/summary.tex']);
  });

  test('a file moves whole, past another whole; a block steps into one', () => {
    const { view, at, shown, saved } = open();
    moveBlock(view, at('start sections/summary.tex'), -1);
    expect(shown().slice(8, 14)).toEqual(['< sections/summary.tex', 'heading', 'paragraph', '> sections/summary.tex', '< sections/algorithm.tex', 'heading']);
    expect(mainText(saved()).indexOf('summary')).toBeLessThan(mainText(saved()).indexOf('algorithm'));
    for (const f of files) expect(textOf(saved(), f.path)).toBe(f.text);
    moveBlock(view, at('How many queries'), -1);
    expect(textOf(saved(), 'sections/intro.tex')).toContain('How many queries');
    expect(mainText(saved())).not.toContain('How many queries');
  });

  test('copied blocks are pasted without a file’s edges', () => {
    const { view, at } = open();
    const slice = view.state.doc.slice(at('start sections/intro.tex'), at('end sections/intro.tex') + 1);
    expect(copiedSlice(view.state, slice).content.content.map((n) => n.type.name)).toEqual(['heading', 'paragraph', 'paragraph']);
    expect(copiedSlice(view.state, Slice.empty).size).toBe(0);
  });

  test('Git counts the document’s own blocks, and sends every file’s', () => {
    const { view } = open();
    expect(ownBlocks(view.state.doc).map((n) => n.type.name)).toEqual(['title', 'file', 'heading', 'paragraph', 'file', 'file', 'paragraph']); // and a line to type on
    const next = pack({ main: main.replace('Counting', 'Adding up'), files: files.map((f) => ({ ...f, text: `${f.text}\nMore.` })) });
    expect(blockChanges(paper, next)).toMatchObject([{ verb: 'changed', kind: 'paragraph', at: 3 }]);
    const deep = pack({ main, files: [{ path: 'sections/intro.tex', text: '\\includegraphics{figures/a.pdf}' }] });
    expect(docFiles('/p/paper.tex', deep)).toContain('/p/figures/a.pdf');
  });
});

describe('a table with its rows in a file of its own', () => {
  const schema = getSchema(schemaExtensions);
  const ROWS = '% made by plot.py\n\\begin{tabular}{@{}lc@{}}\n\\toprule\nState & QFI\\\\\n\\midrule\n$\\ket{00}$ & 8.00\\\\\n\\bottomrule\n\\end{tabular}\n';
  const own = `\\documentclass{article}\n\\usepackage{booktabs}\n\\begin{document}\nText.\n\n\\begin{table}[t]\n \\centering\n \\resizebox{\\columnwidth}{!}{\\input{tables/peak}}\n \\caption{Peak.}\n\\end{table}\n\nAfter.\n\\end{document}\n`;
  const packed = pack({ main: own, files: [{ path: 'tables/peak.tex', text: ROWS }] });
  const edited = (change: (t: TableData) => void) => {
    const doc = readAll(packed);
    const next = { ...doc, blocks: structuredClone(doc.blocks) };
    change(next.blocks[1] as Block & TableData);
    // Through the editor, as a change there goes.
    return unpack(writeAll(fromEditor(PMNode.fromJSON(schema, toEditorContent(next)), doc)));
  };

  test('is read into its table, and written back byte for byte', () => {
    const doc = readAll(packed);
    const t = doc.blocks[1] as Block & TableData;
    expect(doc.blocks.map((b) => b.kind)).toEqual(['paragraph', 'table', 'paragraph']);
    expect(t.file).toEqual({ path: 'tables/peak.tex', line: '\\input{tables/peak}', before: '% made by plot.py\n', after: '\n' });
    expect(t.rows).toHaveLength(2);
    expect(t.source).toBe(own.slice(own.indexOf('\\begin{table}'), own.indexOf('\n\nAfter')));
    const layout = emptyLayout();
    expect(writeAll(doc, layout)).toBe(packed);
    // An error in its file is the table's.
    expect(lineIn(layout, 6, 'tables/peak.tex')).toBe(6);
    expect(lineIn(layout, 12)).toBe(12);
  });

  test('a cell changed changes its file, the caption the document', () => {
    const cell = edited((t) => void (t.rows[1].cells[1] = { content: [{ type: 'text', text: '9', marks: [] }] }));
    expect(cell.main).toBe(own);
    expect(cell.files[0].text).toBe('% made by plot.py\n\\begin{tabular}{@{}lc@{}}\n  \\toprule\n  State & QFI \\\\\n  \\midrule\n  $\\ket{00}$ & 9 \\\\\n  \\bottomrule\n\\end{tabular}\n'.replace('State &', 'State      &'));
    const caption = edited((t) => void (t.caption = [{ type: 'text', text: 'Top.', marks: [] }]));
    expect(caption.files[0].text).toBe(ROWS);
    expect(caption.main).toContain('  \\resizebox{\\columnwidth}{!}{%\n    \\input{tables/peak}%\n  }\n  \\caption{Top.}');
  });

  test('a footnote in its caption, whose text comes after the table, reads back', () => {
    const note = edited((t) => void t.caption!.push({ type: 'footnote', content: [{ type: 'text', text: 'Rounded.', marks: [] }], marks: [] }));
    expect(note.main).toContain('\\end{table}\n\\footnotetext[\\value{footnote}]{Rounded.}');
    expect(note.files[0].text).toBe(ROWS);
    const again = readAll(pack(note));
    expect(again.blocks.map((b) => b.kind)).toEqual(['paragraph', 'table', 'paragraph']);
    expect((again.blocks[1] as Block & TableData).caption![1]).toMatchObject({ type: 'footnote' });
    expect(writeAll(again)).toBe(pack(note));
  });

  test('a file holding more, or used a second time, leaves the table its LaTeX', () => {
    const twice = own.replace('After.', own.slice(own.indexOf('\\begin{table}'), own.indexOf('\n\nAfter')));
    expect(readAll(pack({ main: twice, files: [{ path: 'tables/peak.tex', text: ROWS }] })).blocks.map((b) => b.kind)).toEqual(['paragraph', 'table', 'raw']);
    const more = pack({ main: own, files: [{ path: 'tables/peak.tex', text: `\\small\n${ROWS}` }] });
    expect(readAll(more).blocks.map((b) => b.kind)).toEqual(['paragraph', 'raw', 'paragraph']);
    expect(writeAll(readAll(more))).toBe(more);
  });
});

describe('a chapter of the subfiles package in its main document', () => {
  const chapter = '\\documentclass[../main.tex]{subfiles}\n\\newcommand{\\here}{x}\n\\begin{document}\n\\section{Queries}\n\nText.\n\n\\input{part}\n\n\\end{document}\nleft\n';
  const all = pack({
    main: '\\documentclass{article}\n\\usepackage{subfiles}\n\\begin{document}\nOne.\n\n\\subfile{sections/queries} % the queries\n\nLast.\n\\end{document}\n',
    files: [
      { path: 'sections/part.tex', text: 'Beside it.\n' },
      { path: 'sections/queries.tex', text: chapter },
    ],
  });

  test('shows its text, with the files of its own folder, and keeps its preamble', () => {
    const doc = readAll(all);
    expect(doc.blocks.map((b) => (b.kind === 'file' ? `${b.edge} ${b.path}` : b.kind))).toEqual([
      'paragraph', 'start sections/queries.tex', 'heading', 'paragraph', 'start sections/part.tex', 'paragraph', 'end sections/part.tex', 'end sections/queries.tex', 'paragraph',
    ]);
    // What each block names is looked for in the chapter's folder first.
    const pm = PMNode.fromJSON(getSchema(schemaExtensions), toEditorContent(doc));
    const folders: string[] = [];
    pm.forEach((_, pos) => void folders.push(folderAt(pm, pos)));
    expect(folders).toEqual(['', '', ...Array(6).fill('sections/'), '']);
    const layout = emptyLayout();
    expect(writeAll(doc, layout)).toBe(all);
    // Its heading is on its line 4; the blocks' lines go up.
    expect(lineIn(layout, 4, 'sections/queries.tex')).toBe(layout.blocks[2].line);
    expect(layout.blocks.map((b) => b.line)).toEqual([...layout.blocks.map((b) => b.line)].sort((a, b) => a - b));
    const heading = doc.blocks[2] as Block & { kind: 'heading' };
    const next = { ...doc, blocks: doc.blocks.map((b) => (b === heading ? { ...heading, source: undefined, content: [{ type: 'text' as const, text: 'New', marks: [] }] } : b)) };
    expect(textOf(writeAll(next), 'sections/queries.tex')).toBe(chapter.replace('Queries', 'New'));
  });

  test('\\input of a whole document stays a line', () => {
    const input = all.replace('\\\\subfile{', '\\\\input{');
    expect(input).not.toBe(all);
    expect(readAll(input).blocks.map((b) => b.kind)).toEqual(['paragraph', 'raw', 'paragraph']);
  });

  test('the disk finds its files in its folder first, then in the document’s', async () => {
    const fake = makeFake();
    const { main, files } = unpack(all);
    for (const f of [{ path: 'main.tex', text: main }, ...files]) fake.put(`/p/${f.path}`, f.text);
    const disk = withInputs(fake.disk);
    expect((await disk.read('/p/main.tex')).text).toBe(all);
    expect((await disk.bring!('/p/main.tex', 'sections/queries')).files.map((f) => f.path)).toEqual(['sections/queries.tex', 'sections/part.tex']);
    fake.put('/p/part.tex', 'The document’s.\n');
    fake.remove('/p/sections/part.tex');
    expect(unpack((await disk.read('/p/main.tex')).text).files.map((f) => f.path)).toEqual(['part.tex', 'sections/queries.tex']);
    expect(readAll((await disk.read('/p/main.tex')).text).blocks.filter((b) => b.kind === 'file').map((b) => b.path)).toEqual(['sections/queries.tex', 'part.tex', 'part.tex', 'sections/queries.tex']);
  });
});
