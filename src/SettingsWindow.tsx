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
import { FileType, RefreshCw, Settings, SquareTerminal } from 'lucide-react';
import { SyncPane, SyncSettings } from './view/SyncSettings.tsx';
import { gitScene, lookSettings } from './looks/git.ts';
import { SAMPLES } from './view/Home.tsx';
import { setWindowTitle } from './view/title.ts';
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
import type { LayoutMode, SettingsPane } from './settings.ts';
import type { TexChoice, TexInfo } from './compile/backend.ts';
import { megabytes, pickPythonFile, pickRefused, python, pythonPlace } from './file/python.ts';
import type { OwnPython, PythonChoice } from './file/python.ts';
import { downloadOwn, refreshPython, removeOwn, stopOwn, usePythonStatus } from './view/pythonStatus.ts';
import { listenHere } from './file/windows.ts';

// The window fits the pane it shows, growing or shrinking, as a Mac
// Settings window does, with its top edge kept where it is. Asked for 460
// high, macOS 27 gives a window 460 high with its title bar, so this
// measures the page instead of guessing the title bar's height. It is never
// taller than the screen's free area (under the menu bar, over the Dock):
// moved up into it if need be, the pane scrolls the rest (since v0.4 step
// 4's Home screen group, which made the one page 934 high, past the foot of
// a 956-high screen).
const WIDTH = 460; // as lib.rs makes the window; it can't be resized
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function fitWindow() {
  const w = getCurrentWindow();
  for (let i = 0; i < 4; i++) {
    // To the pane's last setting's foot and the padding under it (WebKit's
    // scrollHeight leaves that padding out).
    const pane = document.querySelector<HTMLElement>('.settings-pane');
    const last = pane?.lastElementChild;
    if (!pane || !last) return;
    const need = last.getBoundingClientRect().bottom + pane.scrollTop + parseFloat(getComputedStyle(pane).paddingBottom);
    const change = need - window.innerHeight;
    if (Math.abs(change) < 1) return;
    const scale = await w.scaleFactor();
    const inner = (await w.innerSize()).toLogical(scale);
    const outer = (await w.outerSize()).toLogical(scale);
    const at = (await w.outerPosition()).toLogical(scale);
    // Just made, macOS may not have laid the window out yet: its size reads
    // 0 (in the real app, a first Settings window came out 0 wide).
    if (inner.height < 1 || outer.height < 1) {
      await wait(120);
      continue;
    }
    const screen = await currentMonitor();
    const area = screen && {
      top: screen.workArea.position.toLogical(screen.scaleFactor).y,
      height: screen.workArea.size.toLogical(screen.scaleFactor).height,
    };
    const height = area ? Math.min(outer.height + change, area.height) : outer.height + change;
    const top = area ? Math.max(area.top, Math.min(at.y, area.top + area.height - height)) : at.y;
    if (Math.abs(height - outer.height) < 1 && Math.abs(top - at.y) < 1) return;
    await w.setSize(new LogicalSize(WIDTH, inner.height + height - outer.height));
    // macOS keeps a window's foot where it was when its size changes.
    await w.setPosition(new LogicalPosition(at.x, top));
    await wait(120);
  }
}
// One fit at a time: the page asks again as each setting loads.
let fitting = Promise.resolve();
const fitSoon = () => {
  fitting = fitting.then(fitWindow).catch(() => {});
};

// The window's panes (his yes of 2026-12-08: Settings had grown taller than
// his screen), with tabs as a Mac app's Settings window has them, an icon
// over each name (look A of screens/settings-tabs-1/, his pick). The
// window's title is the pane's name, and it opens at the pane looked at
// last, or at the one it is asked for (openSettings).
type Pane = SettingsPane;
const PANES: { pane: Pane; label: string; Icon: typeof Settings }[] = [
  { pane: 'general', label: 'General', Icon: Settings },
  { pane: 'tex', label: 'TeX', Icon: FileType },
  { pane: 'python', label: 'Python', Icon: SquareTerminal },
  // Git sync (v0.5 step 6); round 1's sample states with ?git= (src/looks/git.ts).
  { pane: 'sync', label: 'Sync', Icon: RefreshCw },
];
const PANE_KEY = 'qutex-settings-pane';
const isPane = (p: string | null): p is Pane => PANES.some((x) => x.pane === p);
function firstPane(): Pane {
  const asked = new URLSearchParams(location.search).get('pane');
  if (isPane(asked)) return asked;
  const last = localStorage.getItem(PANE_KEY);
  return isPane(last) ? last : 'general';
}

export function SettingsWindow() {
  const [mode, setMode] = useState<LayoutMode | null>(null);
  const [autosave, setAutosave] = useState<boolean | null>(null);
  const [symbols, setSymbols] = useState<boolean | null>(null);
  const [samples, setSamples] = useState<boolean | null>(null); // both shown on the home screen
  const [problem, setProblem] = useState<string | null>(null);
  // The same status every window has, so the download's progress shows here
  // as it does in the window.
  const py = usePythonStatus();
  const [pyBusy, setPyBusy] = useState<string | null>(null); // what it is doing
  const [pyProblem, setPyProblem] = useState<string | null>(null);
  const [tex, setTex] = useState<TexInfo | null>(null);
  const [pane, setPane] = useState<Pane>(firstPane);

  // The title is the pane's name; the pane is the one to open at next time.
  useEffect(() => {
    const label = PANES.find((p) => p.pane === pane)!.label;
    setWindowTitle(label);
    localStorage.setItem(PANE_KEY, pane);
  }, [pane]);

  useEffect(() => {
    void layoutMode().then(setMode);
    void autosaveSetting().then(setAutosave);
    void ketSymbolsSetting().then(setSymbols);
    void texSettings().then(setTex);
    const readSamples = () => void hiddenSamples().then((h) => setSamples(h.length === 0));
    readSamples();
    const stops = [onAutosaveChange(setAutosave), onRecentChange(readSamples)];
    // Asked for a pane while open (the |ψ⟩ menu's Settings item, Open
    // Settings on the note that there is no Python).
    const asked = listenHere<string>('settings-pane', (e) => isPane(e.payload) && setPane(e.payload));
    return () => {
      stops.forEach((stop) => stop());
      void asked.then((stop) => stop());
    };
  }, []);

  const pythonDo = async (doing: string, job: () => Promise<unknown>) => {
    setPyBusy(doing);
    setPyProblem(null);
    try {
      await job();
    } catch (e) {
      setPyProblem(e instanceof Error ? e.message : String(e));
    }
    await refreshPython();
    setPyBusy(null);
  };
  const choosePython = async () => {
    const path = await pickPythonFile(py?.home ?? null);
    const home = py?.home ?? null;
    if (path) await pythonDo('Checking that Python…', () => python.pick(path).catch((e: unknown) => Promise.reject(new Error(pickRefused(path, home, e)))));
  };

  const loaded = mode !== null && autosave !== null && symbols !== null;
  // What changes the Python pane's height (not the bytes downloaded).
  const pyShape = py ? [py.choice, py.own?.state, py.own?.outdated, py.own?.problem, !!py.python, !!py.yours, py.picked, py.problem, pyBusy].join('|') : '';
  useEffect(() => {
    if (loaded && isTauri()) fitSoon();
  }, [loaded, problem, pyShape, pyProblem, tex, pane]);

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

  // ← → (and Home, End) go from tab to tab and show its pane, as in macOS's
  // own tab controls; Tab goes on into the pane.
  const tabKey = (e: React.KeyboardEvent) => {
    const at = PANES.findIndex((p) => p.pane === pane);
    const to = ({ ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: PANES.length - 1 } as Record<string, number>)[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = PANES[(to + PANES.length) % PANES.length].pane;
    setPane(next);
    document.getElementById(`settings-tab-${next}`)?.focus();
  };

  const general = (
    <>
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
    </>
  );

  const texPane = (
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
  );

  // Which Python, as for TeX (v0.5 step 5, his pick 3 of 2026-12-09):
  // Automatic, the user's own, or QuTeX's own, with its download, Stop and
  // Remove.
  const own = py?.own ?? null;
  const yours = py?.yours ?? null;
  const yoursAt = yours && py ? pythonPlace(yours.path, py.home) : null;
  // The choice clicked shows at once, before the back end has answered.
  const [choosing, setChoosing] = useState<PythonChoice | null>(null);
  const shownChoice = choosing ?? py?.choice;
  const chooseWhich = (choice: PythonChoice) => {
    setChoosing(choice);
    setPyProblem(null);
    void python
      .setChoice(choice)
      .then(() => refreshPython(), (e: unknown) => setPyProblem(String(e)))
      .finally(() => setChoosing(null));
  };
  const ownDo = (job: () => Promise<string | null>) => {
    setPyProblem(null);
    void job().then((why) => why && setPyProblem(why));
  };
  // It updates itself at the start when this QuTeX lists other versions (his
  // answer of 2026-12-10); stopped or failed, Update now does it at once.
  const ownUpdate = (o: OwnPython): string => (o.problem ? ` Couldn’t update it: ${o.problem}. QuTeX tries again at its next start.` : ' An update came with this version of QuTeX: it downloads at QuTeX’s next start.');
  const ownLine = (o: OwnPython): string =>
    o.state === 'ready'
      ? `Python ${o.python} with Qiskit ${o.qiskit}, Qiskit Aer and matplotlib, downloaded: ${megabytes(o.disk)} on this Mac.${o.outdated ? ownUpdate(o) : ''}`
      : o.state === 'downloading'
        ? o.updating
          ? `Updating: ${Math.round(o.got / 1e6)} of ${megabytes(o.size)}. Until it’s set up, the one downloaded before is used.`
          : `Downloading: ${Math.round(o.got / 1e6)} of ${megabytes(o.size)}.`
        : o.state === 'setting-up'
          ? 'Downloaded. Setting up, once: about 15 seconds.'
          : o.state === 'failed'
            ? `Couldn’t download it: ${o.problem}. Press Download again.`
            : `Python ${o.python} with Qiskit ${o.qiskit}, Qiskit Aer and matplotlib, kept by QuTeX. Downloaded once, when asked: ${megabytes(o.size)} to download, ${megabytes(o.disk)} on this Mac.`;
  const ownButtons = (o: OwnPython): [string, () => Promise<string | null>][] =>
    o.state === 'absent'
      ? [['Download now', downloadOwn]]
      : o.state === 'downloading'
        ? [['Stop', stopOwn]]
        : o.state === 'ready'
          ? [...(o.outdated ? [['Update now', downloadOwn] as [string, () => Promise<string | null>]] : []), ['Remove', removeOwn]]
          : o.state === 'failed'
            ? [['Download again', downloadOwn]]
            : [];
  const ownActs = own ? ownButtons(own) : [];
  const pythonPane = (
    <fieldset className="settings-group" disabled={py === null || pyBusy !== null}>
      <legend>Python, for Bloch spheres and Qiskit code</legend>
      <label className="settings-choice">
        <input type="radio" tabIndex={0} name="python" value="auto" checked={shownChoice === 'auto'} onChange={() => chooseWhich('auto')} />
        <span>
          <span className="settings-label">Automatic</span>
          <span className="settings-about">
            {!py ? 'Looking for Python with Qiskit…' : yoursAt ? `Your Python with Qiskit, in ${yoursAt}. Without one, QuTeX’s own.` : 'QuTeX found no Python with Qiskit on this Mac, so QuTeX’s own.'}
          </span>
        </span>
      </label>
      <label className="settings-choice">
        <input type="radio" tabIndex={0} name="python" value="yours" checked={shownChoice === 'yours'} onChange={() => chooseWhich('yours')} />
        <span>
          <span className="settings-label">Your Python</span>
          <span className="settings-about python-line">
            {pyBusy ??
              (!py
                ? 'Looking for Python with Qiskit…'
                : yours && yoursAt
                  ? `Qiskit ${yours.qiskit}, with the Python in ${yoursAt}${py.picked ? ', picked here' : ', found by QuTeX'}.`
                  : (py.problem ?? 'QuTeX found none with Qiskit and matplotlib. Install Qiskit, then look again, or choose its Python.'))}
          </span>
        </span>
      </label>
      <div className="insp-actions settings-sub">
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => void choosePython()}>
          Choose Python…
        </button>
        {py?.picked ? (
          <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => void pythonDo('Looking for Python with Qiskit…', () => python.forget().then(() => refreshPython(true)))}>
            Use the one QuTeX finds
          </button>
        ) : (
          <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => void pythonDo('Looking for Python with Qiskit…', () => refreshPython(true))}>
            Look again
          </button>
        )}
      </div>
      <label className="settings-choice">
        <input type="radio" tabIndex={0} name="python" value="own" checked={shownChoice === 'own'} onChange={() => chooseWhich('own')} />
        <span>
          <span className="settings-label">QuTeX’s own Python</span>
          <span className="settings-about">{own ? ownLine(own) : 'QuTeX couldn’t tell whether its own Python is on this Mac.'}</span>
        </span>
      </label>
      {own?.state === 'downloading' && <progress className="own-progress settings-sub" max={own.size} value={own.got} aria-label="QuTeX’s own Python downloaded" />}
      {ownActs.length > 0 && (
        <div className="insp-actions settings-sub">
          {ownActs.map(([label, job]) => (
            <button key={label} type="button" tabIndex={0} className="text-btn bordered" onClick={() => ownDo(job)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {pyProblem && <p className="settings-note warn">{pyProblem}</p>}
    </fieldset>
  );

  return (
    <div className="app settings-window">
      <div className="settings-tabs" role="tablist" aria-label="Settings">
        {PANES.map(({ pane: p, label, Icon }) => (
          <button
            key={p}
            id={`settings-tab-${p}`}
            type="button"
            role="tab"
            className="settings-tab"
            aria-selected={pane === p}
            aria-controls="settings-pane"
            tabIndex={pane === p ? 0 : -1}
            onClick={() => setPane(p)}
            onKeyDown={tabKey}
          >
            <Icon size={22} strokeWidth={1.6} aria-hidden />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="settings-pane" id="settings-pane" role="tabpanel" aria-labelledby={`settings-tab-${pane}`}>
        {pane === 'general' ? general : pane === 'tex' ? texPane : pane === 'sync' ? gitScene ? <SyncSettings state={lookSettings()} /> : <SyncPane /> : pythonPane}
        {problem && <p className="settings-note warn">{problem}</p>}
      </div>
    </div>
  );
}
