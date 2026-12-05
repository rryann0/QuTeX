import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles.css';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { App } from './App.tsx';
import { PdfWindow } from './PdfWindow.tsx';
import { SettingsWindow } from './SettingsWindow.tsx';

// Page's PDF window and the Settings window load the same page; the window's
// label (or, in a plain browser, ?window=pdf or ?window=settings) says which
// it is.
const which = isTauri() ? getCurrentWindow().label : (new URLSearchParams(location.search).get('window') ?? 'main');
const page = which === 'pdf' ? <PdfWindow /> : which === 'settings' ? <SettingsWindow /> : <App />;

createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>);
