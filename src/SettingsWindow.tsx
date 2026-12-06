// The Settings window (QuTeX > Settings…, ⌘,; built in step 5): "Layout for
// documents" (docs/SPEC.md, "The main window"), which applies to the
// documents opened from then on, Autosave (docs/SPEC.md, "Files"), the same
// switch as File > Autosave, which applies at once, and the |ψ⟩ menu's "Put
// in the symbol alone" (docs/SPEC.md, "Notation helpers"; v0.2 step 4), which
// applies the next time the menu opens.

import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { LogicalSize, getCurrentWindow } from '@tauri-apps/api/window';
import {
  LAYOUT_MODES,
  autosaveSetting,
  ketSymbolsSetting,
  layoutMode,
  onAutosaveChange,
  setAutosaveSetting,
  setKetSymbolsSetting,
  setLayoutMode,
} from './settings.ts';
import type { LayoutMode } from './settings.ts';

// The window grows to fit what it shows. Asked for 460 high, macOS 27 gives
// a window 460 high with its title bar, so the page came 12 short and the
// last setting was cut off; this measures the page instead of guessing the
// title bar's height. It only grows, by what is missing, a few times at most.
async function fitWindow() {
  const w = getCurrentWindow();
  for (let i = 0; i < 3; i++) {
    // To the last setting's foot and the page's padding under it (WebKit's
    // scrollHeight leaves that padding out).
    const page = document.querySelector<HTMLElement>('.settings-window');
    const last = page?.lastElementChild;
    if (!page || !last) return;
    const short = last.getBoundingClientRect().bottom + parseFloat(getComputedStyle(page).paddingBottom) - window.innerHeight;
    if (short < 1) return;
    const now = (await w.innerSize()).toLogical(await w.scaleFactor());
    await w.setSize(new LogicalSize(now.width, now.height + short));
    await new Promise((done) => setTimeout(done, 120));
  }
}

export function SettingsWindow() {
  const [mode, setMode] = useState<LayoutMode | null>(null);
  const [autosave, setAutosave] = useState<boolean | null>(null);
  const [symbols, setSymbols] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Settings';
    void layoutMode().then(setMode);
    void autosaveSetting().then(setAutosave);
    void ketSymbolsSetting().then(setSymbols);
    return onAutosaveChange(setAutosave);
  }, []);

  const loaded = mode !== null && autosave !== null && symbols !== null;
  useEffect(() => {
    if (loaded && isTauri()) void fitWindow().catch(() => {});
  }, [loaded, problem]);

  const saved = (p: Promise<void>) =>
    p.then(
      () => setProblem(null),
      (e) => setProblem(`Couldn’t save the setting: ${String(e)}`),
    );

  const choose = (m: LayoutMode) => {
    setMode(m);
    saved(setLayoutMode(m));
  };

  const tick = (on: boolean) => {
    setAutosave(on);
    saved(setAutosaveSetting(on));
  };

  const tickSymbols = (on: boolean) => {
    setSymbols(on);
    saved(setKetSymbolsSetting(on));
  };

  return (
    <div className="app settings-window">
      <fieldset className="settings-group" disabled={mode === null}>
        <legend>Layout for documents</legend>
        {LAYOUT_MODES.map((m) => (
          <label key={m.mode} className="settings-choice">
            <input type="radio" tabIndex={0} name="layout" value={m.mode} checked={mode === m.mode} onChange={() => choose(m.mode)} />
            <span>
              <span className="settings-label">{m.label}</span>
              <span className="settings-about">{m.about}</span>
            </span>
          </label>
        ))}
        <p className="settings-note">Applies to documents as they open. The toggle in the toolbar still switches the one in front of you.</p>
      </fieldset>
      <fieldset className="settings-group" disabled={autosave === null}>
        <legend>Saving</legend>
        <label className="settings-choice">
          <input type="checkbox" tabIndex={0} checked={autosave ?? false} onChange={(e) => tick(e.target.checked)} />
          <span>
            <span className="settings-label">Autosave</span>
            <span className="settings-about">Saves a moment after typing stops. When it’s off, ⌘S saves, and a recovery copy is kept. Also in the File menu.</span>
          </span>
        </label>
      </fieldset>
      <fieldset className="settings-group" disabled={symbols === null}>
        <legend>The |ψ⟩ menu</legend>
        <label className="settings-choice">
          <input type="checkbox" tabIndex={0} checked={symbols ?? false} onChange={(e) => tickSymbols(e.target.checked)} />
          <span>
            <span className="settings-label">Put in the symbol alone</span>
            <span className="settings-about">
              A state picked from the menu goes in as its symbol, |+⟩, and a gate as its matrix, instead of the definition |+⟩ = (|0⟩ + |1⟩)/√2.
            </span>
          </span>
        </label>
      </fieldset>
      {problem && <p className="settings-note warn">{problem}</p>}
    </div>
  );
}
