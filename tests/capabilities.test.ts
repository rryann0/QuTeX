// What each kind of window may ask of the back end (src-tauri/capabilities/).
// A call a window's capability leaves out fails without a word in the real
// app and works in a plain browser, so no WebKit check sees it: Settings'
// Choose Python… did nothing until v0.5 step 1's trial in the real app.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../', import.meta.url);
const permissions = (name: string): string[] => JSON.parse(readFileSync(new URL(`src-tauri/capabilities/${name}.json`, root), 'utf8')).permissions;
const source = (path: string) => readFileSync(new URL(path, root), 'utf8');

describe('window capabilities', () => {
  it('let the Settings window do what its page asks', () => {
    const page = source('src/SettingsWindow.tsx');
    // Choose Python… shows the Open dialog (pickPythonFile, src/file/python.ts).
    expect(page).toContain('pickPythonFile(');
    expect(source('src/file/python.ts')).toContain("from '@tauri-apps/plugin-dialog'");
    expect(permissions('settings')).toContain('dialog:allow-open');
    // Each pane fits the window (fitWindow) and names it (setWindowTitle, src/view/title.ts).
    expect(page).toMatch(/setSize\(/);
    expect(page).toMatch(/setPosition\(/);
    expect(page).toMatch(/setWindowTitle\(/);
    expect(source('src/view/title.ts')).toMatch(/setTitle\(/);
    for (const p of ['core:window:allow-set-size', 'core:window:allow-set-position', 'core:window:allow-set-title']) expect(permissions('settings')).toContain(p);
  });

  it('let a document’s window show the Open, Save and message dialogs', () => {
    for (const p of ['dialog:allow-open', 'dialog:allow-save', 'dialog:allow-message']) expect(permissions('default')).toContain(p);
  });
});
