// The menu of a row in the home screen's Recent list (his ask and picks of
// 2026-12-08): right-click the row, or click the ⋯ button that shows while
// the pointer is on it (Tab reaches the button too). It is macOS's own menu,
// as Finder's right-click menu is: it takes the Mac's light or dark look,
// and its keys and VoiceOver work as in every Mac menu. In a plain browser
// (the checks in scripts/), the menu macOS would show is kept in
// `fake.menu`, for the check to read and pick from.

import { Menu, PredefinedMenuItem } from '@tauri-apps/api/menu';
import type { MenuItemOptions } from '@tauri-apps/api/menu';
import { LogicalPosition } from '@tauri-apps/api/dpi';
import type { Fake } from '../file/fake.ts';

export interface RowAction {
  label: string;
  pick: () => void;
  group?: boolean; // starts a new group, with a line above it
}

// Shows a menu of `actions` with its top left at (x, y) in the window.
export type ShowMenu = (actions: RowAction[], x: number, y: number) => void;

export const macMenu: ShowMenu = (actions, x, y) => {
  void (async () => {
    const items: (MenuItemOptions | PredefinedMenuItem)[] = [];
    for (const a of actions) {
      if (a.group && items.length) items.push(await PredefinedMenuItem.new({ item: 'Separator' }));
      items.push({ text: a.label, action: () => a.pick() });
    }
    const menu = await Menu.new({ items });
    await menu.popup(new LogicalPosition(x, y));
  })();
};

export const fakeMenu =
  (fake: Fake): ShowMenu =>
  (actions) => {
    fake.menu = {
      items: actions.map((a) => (a.group ? `— ${a.label}` : a.label)),
      pick: (label) => {
        fake.menu = null;
        actions.find((a) => a.label === label)?.pick();
      },
    };
  };
