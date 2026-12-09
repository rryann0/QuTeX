// A window's title, as the page shows it and as macOS does (the Window menu,
// Mission Control). Each change is sent after the one before has landed: two
// sent at once can arrive in either order, and a window reopened at start
// shows Home ("QuTeX") just before its document, so its title was sometimes
// left at "QuTeX" (seen in the real app with eleven windows, v0.5 step 1).

import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

let last: Promise<unknown> = Promise.resolve();

export function setWindowTitle(title: string) {
  document.title = title;
  if (!isTauri()) return;
  last = last.then(() => getCurrentWindow().setTitle(title)).catch(() => {});
}
