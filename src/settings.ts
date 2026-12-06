// The Settings window's settings (built in step 5). "Layout for documents"
// (docs/SPEC.md, "The main window"): by document (each opens as it was last
// switched to, or else as a Page), always Page, or always Three panes. The
// toggle still switches a document that is open, and the document still
// remembers it. Autosave (docs/SPEC.md, "Files"), also in the File menu. And
// since v0.2 step 4, "Put in the symbol alone" for the |ψ⟩ menu's states and
// gates (docs/SPEC.md, "Notation helpers"), which the menu reads as it opens.
//
// The app keeps both in its settings file (src-tauri/src/settings.rs); in a
// plain browser, for the checks in scripts/, the page keeps them in
// localStorage, which the Settings page (?window=settings) shares.

import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { LayoutName } from './view/TitleBar.tsx';

export type LayoutMode = 'document' | 'page' | 'panes';

export const LAYOUT_MODES: { mode: LayoutMode; label: string; about: string }[] = [
  { mode: 'document', label: 'By document', about: 'Each document opens in the layout you last switched it to, or else as a Page.' },
  { mode: 'page', label: 'Always Page', about: 'The page alone; Open PDF puts the PDF in a window of its own.' },
  { mode: 'panes', label: 'Always Three panes', about: 'The PDF and the selected block in a pane on the right.' },
];

// The layout a document opens in. `kept`: the layout it was last switched to.
export function openingLayout(mode: LayoutMode, kept: LayoutName | null): LayoutName {
  return mode === 'document' ? (kept ?? 'page') : mode;
}

const KEY = 'qutex-layout-mode';
const isMode = (m: unknown): m is LayoutMode => LAYOUT_MODES.some((x) => x.mode === m);

export async function layoutMode(): Promise<LayoutMode> {
  const m = isTauri() ? await invoke<string>('layout_setting').catch(() => 'document') : localStorage.getItem(KEY);
  return isMode(m) ? m : 'document';
}

export async function setLayoutMode(mode: LayoutMode): Promise<void> {
  if (isTauri()) await invoke('set_layout_setting', { mode });
  else localStorage.setItem(KEY, mode);
}

const AUTOSAVE_KEY = 'qutex-autosave';

export async function autosaveSetting(): Promise<boolean> {
  return isTauri() ? invoke<boolean>('autosave_setting').catch(() => true) : localStorage.getItem(AUTOSAVE_KEY) !== 'off';
}

export async function setAutosaveSetting(on: boolean): Promise<void> {
  if (isTauri()) await invoke('set_autosave_setting', { on });
  else localStorage.setItem(AUTOSAVE_KEY, on ? 'on' : 'off');
}

// Calls `then` when Autosave changes in another place: the File menu or the
// Settings window. Returns a function that stops it.
export function onAutosaveChange(then: (on: boolean) => void): () => void {
  if (isTauri()) {
    const stop = listen<boolean>('autosave-changed', (e) => then(e.payload));
    return () => void stop.then((unlisten) => unlisten());
  }
  const changed = (e: StorageEvent) => {
    if (e.key === AUTOSAVE_KEY) then(e.newValue !== 'off');
  };
  addEventListener('storage', changed);
  return () => removeEventListener('storage', changed);
}

const KET_SYMBOLS_KEY = 'qutex-ket-symbols';

export async function ketSymbolsSetting(): Promise<boolean> {
  return isTauri() ? invoke<boolean>('ket_symbols_setting').catch(() => false) : localStorage.getItem(KET_SYMBOLS_KEY) === 'on';
}

export async function setKetSymbolsSetting(on: boolean): Promise<void> {
  if (isTauri()) await invoke('set_ket_symbols_setting', { on });
  else localStorage.setItem(KET_SYMBOLS_KEY, on ? 'on' : 'off');
}

// Opens the Settings window, or brings it forward, as QuTeX > Settings…
// does. In a plain browser, a page of its own.
export function openSettings(): void {
  if (isTauri()) void invoke('open_settings').catch(() => {});
  else window.open('/?window=settings', 'qutex-settings', 'width=460,height=460');
}
