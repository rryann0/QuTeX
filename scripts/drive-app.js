// Drives the real QuTeX app through System Events (Accessibility), for
// trying a build in the real window (HANDOFF.md, "What helps"). Needs
// Accessibility permission for the app running it (VS Code has it).
// osascript -l JavaScript scripts/drive-app.js <pid> <action> [arg]
//   front                 bring the app forward
//   keys <text>           type text as real keystrokes
//   key <code> [mods]     one key code, mods like "command,shift"
//   clickat <x,y>         click at a point on the screen
//   dclickat <x,y>        double-click at a point on the screen
//   rclickat <x,y>        right-click at a point on the screen
//   moveat <x,y>          move the pointer to a point on the screen
//   click <name>          click the first element whose description or name is <name>
//   find <name>           say whether such an element exists, and its role
//   pos <name>            the element's position and size on the screen
//   names <role>          list descriptions of elements with that role (AXButton, AXCheckBox, AXMenuItem)
//   windows               list the app's on-screen windows: number, title, bounds
//   resize <w,h>          make the app's first window w by h points (title bar included)
/* global Application, ObjC, $, delay */
/* eslint-disable no-empty -- an element without a description or name throws; it is skipped */
ObjC.import('CoreGraphics');

// osascript calls run with the arguments.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function run(argv) {
  const [pidText, action, arg, mods] = argv;
  const pid = Number(pidText);
  const se = Application('System Events');
  const p = se.processes.whose({ unixId: pid })[0];
  const label = (e) => {
    let d = '';
    let n = '';
    try { d = e.description(); } catch {}
    try { n = e.name(); } catch {}
    if (!n) try { n = String(e.value()); } catch {}
    return [d, n];
  };
  const all = () => {
    const out = [];
    for (const w of p.windows()) for (const e of w.entireContents()) out.push(e);
    return out;
  };
  if (action === 'clickat') {
    const [x, y] = arg.split(',').map(Number);
    p.frontmost = true;
    const pt = $.CGPointMake(x, y);
    for (const type of [$.kCGEventLeftMouseDown, $.kCGEventLeftMouseUp]) {
      $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, type, pt, $.kCGMouseButtonLeft));
      delay(0.05);
    }
    return 'ok';
  }
  if (action === 'dclickat') {
    const [x, y] = arg.split(',').map(Number);
    p.frontmost = true;
    const pt = $.CGPointMake(x, y);
    // The second press says it is the second click (kCGMouseEventClickState).
    for (const n of [1, 2]) {
      for (const type of [$.kCGEventLeftMouseDown, $.kCGEventLeftMouseUp]) {
        const e = $.CGEventCreateMouseEvent(null, type, pt, $.kCGMouseButtonLeft);
        $.CGEventSetIntegerValueField(e, 1, n);
        $.CGEventPost($.kCGHIDEventTap, e);
        delay(0.03);
      }
    }
    return 'ok';
  }
  if (action === 'rclickat') {
    const [x, y] = arg.split(',').map(Number);
    p.frontmost = true;
    const pt = $.CGPointMake(x, y);
    for (const type of [$.kCGEventRightMouseDown, $.kCGEventRightMouseUp]) {
      $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, type, pt, $.kCGMouseButtonRight));
      delay(0.05);
    }
    return 'ok';
  }
  if (action === 'moveat') {
    const [x, y] = arg.split(',').map(Number);
    $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, $.CGPointMake(x, y), $.kCGMouseButtonLeft));
    return 'ok';
  }
  if (action === 'front') {
    p.frontmost = true;
    return 'ok';
  }
  if (action === 'keys') {
    se.keystroke(arg);
    return 'ok';
  }
  if (action === 'key') {
    const using = (mods || '').split(',').filter(Boolean).map((m) => `${m} down`);
    se.keyCode(Number(arg), using.length ? { using } : {});
    return 'ok';
  }
  if (action === 'click' || action === 'find') {
    for (const e of all()) {
      const [d, n] = label(e);
      if (d === arg || n === arg) {
        if (action === 'click') e.click();
        let role = '';
        try { role = e.role(); } catch {}
        return `${action === 'click' ? 'clicked' : 'found'} ${role}`;
      }
    }
    return 'not found';
  }
  if (action === 'pos') {
    for (const e of all()) {
      const [d, n] = label(e);
      if (d === arg || n === arg) {
        const [x, y] = e.position();
        const [w, h] = e.size();
        return `${x},${y} ${w}x${h}`;
      }
    }
    return 'not found';
  }
  if (action === 'names') {
    const out = [];
    for (const e of all()) {
      let role = '';
      try { role = e.role(); } catch {}
      if (role === arg) out.push(label(e).filter(Boolean).join(' / '));
    }
    return out.join('\n');
  }
  if (action === 'resize') {
    const [w, h] = arg.split(',').map(Number);
    const win = p.windows()[0];
    win.size = [w, h];
    return `${win.size().join('x')} at ${win.position().join(',')}`;
  }
  if (action === 'windows') {
    const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)));
    return list
      .filter((w) => w.kCGWindowOwnerPID === pid && w.kCGWindowLayer === 0)
      .map((w) => `${w.kCGWindowNumber} ${w.kCGWindowName || ''} ${JSON.stringify(w.kCGWindowBounds)}`)
      .join('\n');
  }
  return 'unknown action';
}
