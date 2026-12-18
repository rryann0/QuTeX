import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles.css';
import './looks/tex.ts';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { App } from './App.tsx';
import { PdfWindow } from './PdfWindow.tsx';
import { SettingsWindow } from './SettingsWindow.tsx';

// Every window loads the same page; the window's label (or, in a plain
// browser, ?window=pdf or ?window=settings) says which it is: `doc-<n>` a
// document's or the home screen's, `pdf-<n>` Page's PDF window for it.
const which = isTauri() ? getCurrentWindow().label : (new URLSearchParams(location.search).get('window') ?? 'doc');
const page = which.startsWith('pdf') ? <PdfWindow /> : which === 'settings' ? <SettingsWindow /> : <App />;

createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>);
