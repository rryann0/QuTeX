// The Settings window (QuTeX > Settings…, ⌘,; built in step 5): "Layout for
// documents" (docs/SPEC.md, "The main window"), which applies to the
// documents opened from then on, and Autosave (docs/SPEC.md, "Files"), the
// same switch as File > Autosave, which applies at once.

import { useEffect, useState } from 'react';
import { LAYOUT_MODES, autosaveSetting, layoutMode, onAutosaveChange, setAutosaveSetting, setLayoutMode } from './settings.ts';
import type { LayoutMode } from './settings.ts';

export function SettingsWindow() {
  const [mode, setMode] = useState<LayoutMode | null>(null);
  const [autosave, setAutosave] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Settings';
    void layoutMode().then(setMode);
    void autosaveSetting().then(setAutosave);
    return onAutosaveChange(setAutosave);
  }, []);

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
      {problem && <p className="settings-note warn">{problem}</p>}
    </div>
  );
}
