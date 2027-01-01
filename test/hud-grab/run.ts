/**
 * The real Windows calls that copy the corner of a window off the screen, against a window of our own that shows one
 * of the drawn sample pictures. Runs in Electron on a build machine only: it looks at that machine's screen.
 * `npm run test:hud-grab`
 */
import { app, BrowserWindow } from 'electron';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import { inflateSync } from 'node:zlib';
import path from 'node:path';
import fixture from '../location/hud-pictures.json';
import { CORNER, loadGrab } from '../../electron/modules/location/hud-grab';
import { readHud } from '../../shared/location/hud-read';

const TITLE = 'hud-grab test';
let failed = 0;
const check = (ok: boolean, what: string, extra = '') => {
  console.log(`${ok ? 'ok' : 'not ok'} - ${what}${extra ? ` (${extra})` : ''}`);
  if (!ok) failed++;
};

app.commandLine.appendSwitch('force-device-scale-factor', '1');

async function main() {
  await app.whenReady();
  const sample = fixture.pictures.find((p) => p.name === 'large')!;
  const gray = inflateSync(Buffer.from(sample.gray, 'base64')).toString('base64');
  const win = new BrowserWindow({ x: 0, y: 0, width: 900, height: 600, frame: false, alwaysOnTop: true, title: TITLE });
  await win.loadURL(`data:text/html,<title>${TITLE}</title><body style="margin:0;background:black;overflow:hidden"><canvas></canvas>`);
  await win.webContents.executeJavaScript(`(() => {
    const c = document.querySelector('canvas'); c.width = innerWidth; c.height = innerHeight;
    const g = c.getContext('2d'), img = g.createImageData(${sample.width}, ${sample.height}), raw = atob('${gray}');
    for (let i = 0; i < raw.length; i++) img.data.set([raw.charCodeAt(i), raw.charCodeAt(i), raw.charCodeAt(i), 255], i * 4);
    g.fillStyle = 'black'; g.fillRect(0, 0, c.width, c.height); g.putImageData(img, c.width - ${sample.width}, 0);
  })()`);
  // above the build machine's own console window, which is on its desktop too
  win.setAlwaysOnTop(true, 'screen-saver');
  win.show();
  win.focus();
  win.moveTop();

  const koffi = createRequire(import.meta.url)('koffi');
  const own = Number(win.getNativeWindowHandle().readBigUInt64LE());
  const screen = loadGrab(koffi, () => own);
  // how much of the drawn picture is what the copy shows: a number only, never what else is on that screen
  const drawn = inflateSync(Buffer.from(sample.gray, 'base64'));
  const shown = (p: ReturnType<typeof screen.grab>) => {
    if (!p || typeof p !== 'object') return 0;
    let same = 0, all = 0;
    for (let y = 0; y < Math.min(sample.height, p.height); y++) {
      for (let x = Math.max(0, sample.width - p.width); x < sample.width; x++, all++) {
        if (Math.abs(p.data[y * p.width + x + p.width - sample.width] - drawn[y * sample.width + x]) <= 8) same++;
      }
    }
    return all ? same / all : 0;
  };
  // a build machine has windows of its own on its desktop, some of them above ours: put away, only there
  const desk = koffi.load('user32.dll');
  const at = desk.func('uintptr_t __stdcall WindowFromPoint(HUD_POINT point)');
  const root = desk.func('uintptr_t __stdcall GetAncestor(uintptr_t hWnd, uint32_t flags)');
  const className = desk.func('int __stdcall GetClassNameA(uintptr_t hWnd, _Out_ uint8_t *name, int most)');
  const show = desk.func('int __stdcall ShowWindow(uintptr_t hWnd, int how)');
  const covering = () => {
    for (const point of [{ x: 450, y: 100 }, { x: 850, y: 400 }, { x: 150, y: 300 }]) {
      const top = Number(root(at(point), 2));
      if (top && top !== own) return top;
    }
    return 0;
  };
  for (let i = 0; process.env.CI && i < 8 && covering(); i++) {
    const other = covering(), name = Buffer.alloc(128);
    console.log(`# over our window: a window of class ${name.toString('latin1', 0, className(other, name, name.length))}`);
    show(other, 0);
    await new Promise((r) => setTimeout(r, 500));
  }
  let picture = screen.grab(own);
  for (let i = 0; i < 40 && shown(picture) < 0.99; i++) {
    await new Promise((r) => setTimeout(r, 250));
    win.moveTop();
    picture = screen.grab(own);
  }
  // a machine that never shows our window cannot check what is read off it: said plainly, not counted as passed.
  // The reading of the same drawn pictures is tested everywhere (test/location/hud.test.ts).
  const visible = shown(picture) >= 0.99;
  if (!visible) console.log(`# NOT CHECKED here: this machine's screen does not show our window (${Math.round(shown(picture) * 100)}% as drawn, ${covering() ? 'another window over it' : 'no other window over it'})`);
  if (!picture || typeof picture !== 'object') check(false, 'the screen is copied', String(picture));
  else {
    check(picture.width === Math.min(CORNER.width, 900) && picture.height === Math.min(CORNER.height, 600), 'the size of the corner', `${picture.width}x${picture.height}`);
    if (visible) {
      const hud = readHud(picture);
      check(!!hud.root && !!hud.camDir, 'the drawn position is read off the screen', `${hud.lines.length} rows`);
    }
  }
  check(screen.grab(own + 1) === 'away', 'a window that is not there is not copied');

  // the window behind another: read while nothing lies over its corner, never through what does
  let ahead = own + 1;
  const behind = loadGrab(koffi, () => ahead);
  const over = new BrowserWindow({ x: 0, y: CORNER.height + 20, width: 300, height: 200, frame: false, show: false });
  over.setAlwaysOnTop(true, 'screen-saver');
  over.showInactive();
  over.moveTop();
  await new Promise((r) => setTimeout(r, 500));
  // the build machine's own windows above ours, also those nothing is seen of: put away, only there
  const next = desk.func('uintptr_t __stdcall GetWindow(uintptr_t hWnd, uint32_t which)');
  const overAt = Number(over.getNativeWindowHandle().readBigUInt64LE());
  for (let w = Number(next(own, 3)), i = 0; process.env.CI && w && i < 1000; i++) {
    const up = Number(next(w, 3));
    if (w !== overAt) show(w, 0);
    w = up;
  }
  await new Promise((r) => setTimeout(r, 500));
  if (visible) {
    const free = behind.grab(own);
    check(typeof free === 'object' && !!free, 'not in front, another window clear of the corner: copied', typeof free === 'object' ? '' : `${free}, the other at ${JSON.stringify(over.getBounds())}`);
    check(behind.whole(own) === 'away', 'not in front: the whole window is never copied');
    over.setBounds({ x: 700, y: 0, width: 200, height: 100 });
    over.moveTop();
    await new Promise((r) => setTimeout(r, 500));
    check(behind.grab(own) === 'covered', 'another window over the corner: nothing is copied');
    over.hide();
    win.minimize();
    await new Promise((r) => setTimeout(r, 500));
    check(behind.grab(own) === 'away', 'minimised');
    win.restore();
  }
  ahead = own;
  over.destroy();

  // a thousand copies: every handle is given back
  const user32 = koffi.load('user32.dll'), kernel32 = koffi.load('kernel32.dll');
  const me = kernel32.func('void * __stdcall GetCurrentProcess()')();
  const gui = user32.func('uint32_t __stdcall GetGuiResources(void *h, uint32_t flags)');
  const handles = kernel32.func('int __stdcall GetProcessHandleCount(void *h, _Out_ uint32_t *count)');
  const held = () => {
    const n = [0];
    handles(me, n);
    return { gdi: gui(me, 0) as number, user: gui(me, 1) as number, all: n[0] };
  };
  for (let i = 0; i < 20; i++) screen.grab(own);
  const before = held(), started = performance.now();
  for (let i = 0; i < 1000; i++) screen.grab(own);
  const each = (performance.now() - started) / 1000, after = held();
  check(after.gdi - before.gdi < 10 && after.user - before.user < 10 && after.all - before.all < 50, '1,000 copies: the handle counts stay level', `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
  console.log(`# one copy of the corner and its grey picture: ${each.toFixed(1)} ms (build runner, not a player's PC)`);

  const whole = performance.now();
  for (let i = 0; i < 20; i++) screen.whole(own);
  console.log(`# one copy of the whole 900x600 window: ${((performance.now() - whole) / 20).toFixed(1)} ms`);

  // the reading thread as built: it loads, and a window that is not in front is not looked at
  const worker = new Worker(path.join(import.meta.dirname, 'hud-worker.mjs'));
  const answer = await new Promise<{ result?: unknown; error?: string }>((resolve) => {
    worker.once('message', resolve);
    worker.once('error', (e: Error) => resolve({ error: e.message }));
    worker.postMessage({ id: 1, known: null, hwnd: own + 1, cam: null });
  });
  check(answer.result === 'away', 'the reading thread answers: not in front', JSON.stringify(answer));
  await worker.terminate();

  win.destroy();
  app.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  app.exit(1);
});
