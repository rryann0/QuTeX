// The app's window. It opens the paper sample when it starts, or any .tex
// file picked with File > Open… (⌘O), for editing in Page (v0.1, step 2).
// Saving arrives in step 3, compiling in step 4.

import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { message, open } from '@tauri-apps/plugin-dialog';
import type { TexDocument } from './latex/model.ts';
import { readDocument } from './latex/read.ts';
import { Window } from './view/Window.tsx';
import sampleText from '../tests/fixtures/grover-sample.tex?raw';

interface OpenFile {
  name: string;
  doc: TexDocument;
  sample?: boolean;
  serial: number; // a new editor for every file opened
}

let opened = 0;

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

async function pickAndRead(): Promise<OpenFile | null> {
  const path = await open({ multiple: false, directory: false, filters: [{ name: 'LaTeX', extensions: ['tex'] }] });
  if (typeof path !== 'string') return null;
  try {
    const text = await invoke<string>('read_tex', { path });
    return { name: fileName(path), doc: readDocument(text), serial: ++opened };
  } catch (e) {
    await message(String(e), { title: 'Couldn’t open the file', kind: 'error' });
    return null;
  }
}

export function App() {
  const [file, setFile] = useState<OpenFile>(() => ({
    name: 'grover-sample.tex',
    doc: readDocument(sampleText),
    sample: true,
    serial: ++opened,
  }));

  useEffect(() => {
    document.title = file.name;
    if (isTauri()) void getCurrentWindow().setTitle(file.name);
  }, [file.name]);

  useEffect(() => {
    if (!isTauri()) return;
    const stop = listen('menu-open', async () => {
      const opened = await pickAndRead();
      if (opened) setFile(opened);
    });
    return () => void stop.then((unlisten) => unlisten());
  }, []);

  // For the picture script (scripts/shoot.ts), which runs in a browser
  // without the app's back end: show any .tex text.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { showTex?: (name: string, text: string) => void };
    w.showTex = (name, text) => setFile({ name, doc: readDocument(text), serial: ++opened });
    return () => void delete w.showTex;
  }, []);

  return <Window key={file.serial} name={file.name} doc={file.doc} sample={file.sample ?? false} />;
}
