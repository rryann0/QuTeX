// The Settings window (QuTeX > Settings…, ⌘,; built in step 5): "Layout for
// documents" (docs/SPEC.md, "The main window"), which applies to the
// documents opened from then on, Autosave (docs/SPEC.md, "Files"), the same
// switch as File > Autosave, which applies at once, and the |ψ⟩ menu's "Put
// in the symbol alone" (docs/SPEC.md, "Notation helpers"; v0.2 step 4), which
// applies the next time the menu opens, and the Python that draws Bloch
// spheres and runs Qiskit code (docs/SPEC.md, "Bloch sphere"; v0.3 step 4),
// which applies at once (a document window asks again when it comes
// forward), and which TeX compiles (docs/SPEC.md, "Compiling"; v0.4 step 2),
// which applies at once: each document compiles again with it. "Show the
// samples" brings back the home screen's samples taken off with their Recent
// menu (his ask of 2026-12-08).

import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { LogicalPosition, LogicalSize, currentMonitor, getCurrentWindow } from '@tauri-apps/api/window';
import { SAMPLES } from './view/Home.tsx';
import {
  LAYOUT_MODES,
  autosaveSetting,
  hiddenSamples,
  onRecentChange,
  setSamplesShown,
  ketSymbolsSetting,
  layoutMode,
  noOwnTexLine,
  onAutosaveChange,
  setAutosaveSetting,
  setKetSymbolsSetting,
  setLayoutMode,
  setTexChoice,
  TEX_CHOICES,
  texSettings,
} from './settings.ts';
import type { LayoutMode } from './settings.ts';
import type { TexChoice, TexInfo } from './compile/backend.ts';
import { pickPythonFile, python, pythonPlace } from './file/python.ts';
import type { PythonStatus } from './file/python.ts';

// The window grows to fit what it shows. Asked for 460 high, macOS 27 gives
// a window 460 high with its title bar, so the page came 12 short and the
// last setting was cut off; this measures the page instead of guessing the
// title bar's height. It only grows, by what is missing, a few times at most,
// and no taller than the screen's free area (under the menu bar, over the
// Dock): moved up into it if need be, the page scrolls the rest (since v0.4
// step 4's Home screen group, 934 high, past the foot of a 956-high screen).
async function fitWindow() {
  const w = getCurrentWindow();
  for (let i = 0; i < 3; i++) {
    // To the last setting's foot and the page's padding under it (WebKit's
    // scrollHeight leaves that padding out).
    const page = document.querySelector<HTMLElement>('.settings-window');
    const last = page?.lastElementChild;
    if (!page || !last) return;
    const short = last.getBoundingClientRect().bottom + page.scrollTop + parseFloat(getComputedStyle(page).paddingBottom) - window.innerHeight;
    if (short < 1) return;
    const scale = await w.scaleFactor();
    const inner = (await w.innerSize()).toLogical(scale);
    const outer = (await w.outerSize()).toLogical(scale);
    const at = (await w.outerPosition()).toLogical(scale);
    const screen = await currentMonitor();
    const area = screen && {
      top: screen.workArea.position.toLogical(screen.scaleFactor).y,
      height: screen.workArea.size.toLogical(screen.scaleFactor).height,
    };
    const height = area ? Math.min(outer.height + short, area.height) : outer.height + short;
    const top = area ? Math.max(area.top, Math.min(at.y, area.top + area.height - height)) : at.y;
    if (height - outer.height < 1 && Math.abs(top - at.y) < 1) return;
    if (Math.abs(top - at.y) >= 1) await w.setPosition(new LogicalPosition(at.x, top));
    await w.setSize(new LogicalSize(inner.width, inner.height + height - outer.height));
    await new Promise((done) => setTimeout(done, 120));
  }
}

export function SettingsWindow() {
  const [mode, setMode] = useState<LayoutMode | null>(null);
  const [autosave, setAutosave] = useState<boolean | null>(null);
  const [symbols, setSymbols] = useState<boolean | null>(null);
  const [samples, setSamples] = useState<boolean | null>(null); // both shown on the home screen
  const [problem, setProblem] = useState<string | null>(null);
  const [py, setPy] = useState<PythonStatus | null>(null);
  const [pyBusy, setPyBusy] = useState<string | null>(null); // what it is doing
  const [pyProblem, setPyProblem] = useState<string | null>(null);
  const [tex, setTex] = useState<TexInfo | null>(null);

  useEffect(() => {
    document.title = 'Settings';
    void layoutMode().then(setMode);
    void autosaveSetting().then(setAutosave);
    void ketSymbolsSetting().then(setSymbols);
    void python.status(false).then(setPy, (e) => setPyProblem(String(e)));
    void texSettings().then(setTex);
    const readSamples = () => void hiddenSamples().then((h) => setSamples(h.length === 0));
    readSamples();
    const stops = [onAutosaveChange(setAutosave), onRecentChange(readSamples)];
    return () => stops.forEach((stop) => stop());
  }, []);

  const pythonDo = async (doing: string, job: () => Promise<unknown>) => {
    setPyBusy(doing);
    setPyProblem(null);
    try {
      await job();
    } catch (e) {
      setPyProblem(String(e));
    }
    setPy(await python.status(false).catch(() => null));
    setPyBusy(null);
  };
  const choosePython = async () => {
    const path = await pickPythonFile(py?.home ?? null);
    if (path) await pythonDo('Checking that Python…', () => python.pick(path));
  };

  const loaded = mode !== null && autosave !== null && symbols !== null;
  useEffect(() => {
    if (loaded && isTauri()) void fitWindow().catch(() => {});
  }, [loaded, problem, py, pyProblem, tex]);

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

  const tickSamples = (on: boolean) => {
    setSamples(on);
    saved(setSamplesShown(on, SAMPLES));
  };

  const tickSymbols = (on: boolean) => {
    setSymbols(on);
    saved(setKetSymbolsSetting(on));
  };

  const chooseTex = (choice: TexChoice) => {
    setTex((t) => t && { ...t, choice });
    saved(setTexChoice(choice).then(() => void texSettings().then(setTex)));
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
      <fieldset className="settings-group" disabled={samples === null}>
        <legend>Home screen</legend>
        <label className="settings-choice">
          <input type="checkbox" tabIndex={0} checked={samples ?? false} onChange={(e) => tickSamples(e.target.checked)} />
          <span>
            <span className="settings-label">Show the samples</span>
            <span className="settings-about">grover-sample.tex and homework-sample.tex, under Recent. Remove from Recent in a sample’s menu takes it off.</span>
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
      <fieldset className="settings-group" disabled={tex === null}>
        <legend>TeX, for the PDF</legend>
        {tex?.own === false && <p className="settings-about tex-line">{noOwnTexLine(tex.installed ?? null)}</p>}
        {tex?.own !== false && TEX_CHOICES.map((c) => (
          <label key={c.choice} className="settings-choice">
            <input type="radio" tabIndex={0} name="tex" value={c.choice} checked={tex?.choice === c.choice} onChange={() => chooseTex(c.choice)} />
            <span>
              <span className="settings-label">{c.label}</span>
              <span className="settings-about">{c.about(tex?.installed ?? null)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="settings-group" disabled={py === null || pyBusy !== null}>
        <legend>Python, for Bloch spheres and Qiskit code</legend>
        <p className="settings-about python-line">
          {pyBusy ??
            (py?.python
              ? `Qiskit ${py.python.qiskit}, with the Python in ${pythonPlace(py.python.path, py.home)}${py.picked ? ', picked here' : ', found by QuTeX'}.`
              : py?.problem
                ? py.problem
                : py
                  ? 'QuTeX found no Python with Qiskit and matplotlib. Install Qiskit, then look again, or choose its Python.'
                  : 'Looking for Python with Qiskit…')}
        </p>
        <div className="insp-actions">
          <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => void choosePython()}>
            Choose Python…
          </button>
          {py?.picked ? (
            <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => void pythonDo('Looking for Python with Qiskit…', () => python.forget().then(() => python.status(true)))}>
              Use the one QuTeX finds
            </button>
          ) : (
            <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => void pythonDo('Looking for Python with Qiskit…', () => python.status(true))}>
              Look again
            </button>
          )}
        </div>
        {pyProblem && <p className="settings-note warn">{pyProblem}</p>}
      </fieldset>
      {problem && <p className="settings-note warn">{problem}</p>}
    </div>
  );
}
