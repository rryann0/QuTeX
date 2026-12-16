// The Settings window's settings (built in step 5). "Layout for documents"
// (docs/SPEC.md, "The main window"): by document (each opens as it was last
// switched to, or else as a Page), always Page, or always Three panes. The
// toggle still switches a document that is open, and the document still
// remembers it. Autosave (docs/SPEC.md, "Files"), also in the File menu. And
// since v0.2 step 4, "Put in the symbol alone" for the |ψ⟩ menu's states and
// gates (docs/SPEC.md, "Notation helpers"), which the menu reads as it opens.
// Since v0.4 step 2, which TeX compiles (docs/SPEC.md, "Compiling"): the
// installed one when there is one, else QuTeX's own, or either always.
// Since v0.5 step 3, the PDF header's Follow cursor (docs/SPEC.md, "Going
// between the PDF and the text"), which the button itself switches.
//
// The app keeps both in its settings file (src-tauri/src/settings.rs); in a
// plain browser, for the checks in scripts/, the page keeps them in
// localStorage, which the Settings page (?window=settings) shares.

import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { LayoutName } from './view/TitleBar.tsx';
import { NO_TEX_INFO, TEX_CHOICE_KEY } from './compile/backend.ts';
import type { TexChoice, TexInfo } from './compile/backend.ts';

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

// Follow cursor: on until turned off, for every document's PDF.
const FOLLOW_KEY = 'qutex-follow-cursor';

export async function followSetting(): Promise<boolean> {
  return isTauri() ? invoke<boolean>('follow_setting').catch(() => true) : localStorage.getItem(FOLLOW_KEY) !== 'off';
}

export async function setFollowSetting(on: boolean): Promise<void> {
  if (isTauri()) await invoke('set_follow_setting', { on });
  else localStorage.setItem(FOLLOW_KEY, on ? 'on' : 'off');
}

// Calls `then` when Follow cursor is switched in another window.
export function onFollowChange(then: (on: boolean) => void): () => void {
  if (isTauri()) {
    const stop = listen<boolean>('follow-changed', (e) => then(e.payload));
    return () => void stop.then((unlisten) => unlisten());
  }
  const changed = (e: StorageEvent) => {
    if (e.key === FOLLOW_KEY) then(e.newValue !== 'off');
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

// Settings' panes (src/SettingsWindow.tsx).
export type SettingsPane = 'general' | 'tex' | 'python' | 'sync';

// Opens the Settings window, or brings it forward, as QuTeX > Settings…
// does: at `pane`, else at the pane looked at last. In a plain browser, a
// page of its own.
export function openSettings(pane?: SettingsPane): void {
  if (isTauri()) void invoke('open_settings', { pane: pane ?? null }).catch(() => {});
  else window.open(`/?window=settings${pane ? `&pane=${pane}` : ''}`, 'qutex-settings', 'width=460,height=630');
}

// Settings' "TeX" (v0.4 step 2). What each choice says depends on what is
// installed: `installed` is the installed TeX's name ("TeX Live 2026").
export const TEX_CHOICES: { choice: TexChoice; label: string; about: (installed: string | null) => string }[] = [
  {
    choice: 'auto',
    label: 'Automatic',
    about: (installed) =>
      installed ? `The TeX installed on this Mac, ${installed}. Without it, QuTeX’s own.` : 'No TeX is installed on this Mac, so QuTeX’s own.',
  },
  {
    choice: 'installed',
    label: 'The installed TeX',
    about: (installed) =>
      installed ? `pdfLaTeX, from ${installed}.` : 'None is installed on this Mac, so documents don’t compile until one is. MacTeX is the usual way to install it.',
  },
  {
    choice: 'tectonic',
    label: 'QuTeX’s own TeX',
    about: () => 'Tectonic, with XeLaTeX, inside QuTeX. It downloads each TeX file the first time a document needs it: about 23 MB for the first.',
  },
];

// Settings' TeX group in the copy of QuTeX without its own TeX: nothing to
// choose, only which TeX compiles.
export const noOwnTexLine = (installed: string | null) =>
  installed
    ? `pdfLaTeX, from ${installed}.`
    : 'No TeX is installed on this Mac, so documents don’t compile until one is. MacTeX is the usual way to install it. QuTeX also comes as a larger download with a TeX of its own.';

// Which TeX compiles and what is installed, for Settings.
export async function texSettings(): Promise<TexInfo> {
  if (isTauri()) return invoke<TexInfo>('tex_info').catch(() => NO_TEX_INFO);
  const choice = localStorage.getItem(TEX_CHOICE_KEY) ?? 'auto';
  return fetch(`/__qutex/info?choice=${choice}`)
    .then((r) => r.json() as Promise<TexInfo>)
    .catch(() => NO_TEX_INFO);
}

// Saved, and every document window told (src/compile/compiler.ts,
// texChanged): in the app by the back end's event, in a plain browser by
// localStorage's storage event.
export async function setTexChoice(choice: TexChoice): Promise<void> {
  if (isTauri()) await invoke('set_tex_setting', { choice });
  else localStorage.setItem(TEX_CHOICE_KEY, choice);
}

// The samples taken off the home screen with Remove from Recent in their
// menu (his ask of 2026-12-08); Settings' "Show the samples" brings them
// back. In a plain browser, kept in the browser as the other settings are.
const HIDDEN_SAMPLES_KEY = 'qutex-hidden-samples';

export async function hiddenSamples(): Promise<string[]> {
  if (isTauri())
    return invoke<unknown>('hidden_samples').then(
      (h) => (Array.isArray(h) ? h.filter((n): n is string => typeof n === 'string') : []),
      () => [],
    );
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(HIDDEN_SAMPLES_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((n): n is string => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

export async function hideSample(name: string): Promise<void> {
  if (isTauri()) return invoke('hide_sample', { name });
  const now = await hiddenSamples();
  if (!now.includes(name)) localStorage.setItem(HIDDEN_SAMPLES_KEY, JSON.stringify([...now, name]));
}

// Both samples shown, or neither (`all` names them).
export async function setSamplesShown(on: boolean, all: string[]): Promise<void> {
  if (isTauri()) return invoke('show_samples', { on, all });
  localStorage.setItem(HIDDEN_SAMPLES_KEY, JSON.stringify(on ? [] : all));
}

// Recent changed in any window: a file renamed, duplicated, moved to the
// Trash or taken off it, or a sample hidden or shown.
export function onRecentChange(then: () => void): () => void {
  if (isTauri()) {
    const stop = listen('recent-changed', () => then());
    return () => void stop.then((unlisten) => unlisten());
  }
  const changed = (e: StorageEvent) => {
    if (e.key === HIDDEN_SAMPLES_KEY) then();
  };
  addEventListener('storage', changed);
  return () => removeEventListener('storage', changed);
}
