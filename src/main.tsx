import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles.css';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { App } from './App.tsx';
import { PdfWindow } from './PdfWindow.tsx';

// Page's PDF window loads the same page; its label (or, in a plain browser,
// ?window=pdf) says which it is.
const pdfWindow = isTauri() ? getCurrentWindow().label === 'pdf' : new URLSearchParams(location.search).get('window') === 'pdf';

createRoot(document.getElementById('root')!).render(<StrictMode>{pdfWindow ? <PdfWindow /> : <App />}</StrictMode>);
