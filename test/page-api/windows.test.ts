/**
 * The separate Telemetry windows: how many, where, what each remembers, closing and coming back after a restart.
 * page-ipc.ts, window-places.ts and window-reopen.ts are the real ones (run.mjs). Made-up players only.
 */
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { files, handlers, main, world } from './windows-stubs.cjs';
import { getTelemetryPopouts, openTelemetryPopout, registerTelemetryPageIpc } from '../../electron/modules/telemetry/page-ipc';
import { reopenWindows } from '../../electron/modules/window-reopen';
import { noteEnding, noteStaying, shownIn, wasOpen } from '../../electron/modules/window-places';

registerTelemetryPageIpc();

const from = (win: any) => ({ sender: win.webContents, senderFrame: { url: win === main ? 'file:///app/dist/web-content.html' : 'file:///app/dist/telemetry.html?w=2', parent: null } });
const call = (win: any, channel: string, ...a: unknown[]) => handlers.get(`telemetry-page:${channel}`)!(from(win), ...a);
const open = () => getTelemetryPopouts().map((p) => p.slot);
const win = (slot: number): any => getTelemetryPopouts().find((p) => p.slot === slot)!.win;
/** As the real window does once it has drawn. */
const ready = () => world.windows.forEach((w: any) => !w.gone && !w.visible && w.emit('ready-to-show'));
const button = (tab?: string, person: unknown = null) => (call(main, 'popout', tab, person), ready());
const saved = () => files.get('window-places').windows;
const person = { userId: 'u-ava', org: 'TEST', username: 'Test_Ava', ship: '', receivedAt: '' };
/** Moves are saved after a moment. */
const moved = () => new Promise((r) => setTimeout(r, 450));
/** The app ends and starts again: its windows go, what was saved stays. */
function restart() {
  noteEnding();
  for (const { win } of getTelemetryPopouts()) (win as any).close();
  noteStaying();
  reopenWindows();
  ready();
}

// a closed window asks for nothing more: without this the polling would keep the run alive
after(() => getTelemetryPopouts().forEach(({ win }) => (win as any).close()));
beforeEach(() => {
  for (const { win } of getTelemetryPopouts()) (win as any).close();
  files.get('window-places').windows = {};
  main.box = null;
  main.webContents.sent.length = 0;
});

test('every click opens another window, up to four; then the newest comes to the front', () => {
  for (let i = 0; i < 4; i++) button('pilot');
  assert.deepEqual(open(), [1, 2, 3, 4]);
  const front = win(4).front;
  button('org');
  assert.deepEqual(open(), [1, 2, 3, 4]);
  assert.equal(win(4).front, front + 1);
});

test('a new window opens on the tab shown where the button was clicked, beside the last one', () => {
  button('pilot');
  button('org', person);
  assert.deepEqual(win(1).loaded.query, { tab: 'pilot' });
  assert.deepEqual(win(2).loaded.query, { w: '2', tab: 'org' });
  assert.deepEqual([win(2).box.x - win(1).box.x, win(2).box.y - win(1).box.y], [32, 32]);
  button('crew');
  assert.deepEqual([win(3).box.x - win(2).box.x, win(3).box.y - win(2).box.y], [32, 32]);
  assert.equal(call(win(1), 'take-pending'), null);
  assert.deepEqual(call(win(2), 'take-pending'), { ...person });
});

const over = (a: any, b: any) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

test('new windows leave the main window in sight where the screen has room, and stay there after a restart', () => {
  // screen 2560 wide
  main.box = { x: 0, y: 40, width: 1200, height: 900 };
  button('pilot');
  button('crew');
  const boxes = [1, 2].map((n) => win(n).getBounds());
  assert.deepEqual(boxes[0], { x: 1200, y: 40, width: 1280, height: 800 });
  assert.ok(!over(boxes[0], main.box) && boxes.every((b) => !over(b, main.box)));
  // no room left for a third: a little off the newest one
  button('log');
  assert.deepEqual([win(3).box.x - boxes[1].x, win(3).box.y - boxes[1].y], [32, 32]);
  restart();
  assert.deepEqual([1, 2].map((n) => win(n).getBounds()), boxes);
});

test('each window keeps its own person, place and "on top"', async () => {
  button('pilot');
  button('crew');
  call(win(2), 'watch', person);
  win(2).setBounds({ x: 1400, y: 60, width: 500, height: 900 });
  assert.equal(call(win(2), 'on-top', true), true);
  await moved();
  assert.deepEqual([call(win(1), 'popout-state'), call(win(2), 'popout-state'), call(main, 'popout-state')], [
    { open: true, onTop: false }, { open: true, onTop: true }, { open: true, onTop: false },
  ]);
  assert.deepEqual([shownIn('telemetry'), shownIn('telemetry2').userId], [{}, 'u-ava']);
  assert.equal(saved().telemetry2.place.x, 1400);
  assert.equal(saved().telemetry2.place.onTop, true);
  assert.notEqual(saved().telemetry.place?.x, 1400);
});

test('a hidden window stops asking about its person and still remembers them', () => {
  button('pilot');
  call(win(1), 'watch', person);
  call(win(1), 'watch', null, true);
  assert.equal(shownIn('telemetry').userId, 'u-ava');
  call(win(1), 'watch', null);
  assert.equal(shownIn('telemetry').userId, undefined);
});

test('closing one leaves the others, and its number and place are used again', async () => {
  for (let i = 0; i < 3; i++) button('pilot');
  win(2).setBounds({ x: 40, y: 50, width: 700, height: 900 });
  await moved();
  win(2).close();
  assert.deepEqual(open(), [1, 3]);
  assert.deepEqual([wasOpen('telemetry'), wasOpen('telemetry2'), wasOpen('telemetry3')], [true, false, true]);
  assert.deepEqual(main.webContents.sent.at(-1), ['telemetry-page:popout-changed', true]);
  button('org');
  assert.deepEqual(open().sort(), [1, 2, 3]);
  assert.deepEqual([win(2).box.x, win(2).box.y, win(2).box.width], [40, 50, 700]);
  for (const n of [1, 2, 3]) win(n).close();
  assert.deepEqual(main.webContents.sent.at(-1), ['telemetry-page:popout-changed', false]);
});

test('after a restart the windows that were open come back, each where it was, on its own person', async () => {
  for (let i = 0; i < 3; i++) button('pilot');
  call(win(3), 'watch', person);
  win(3).setBounds({ x: 1800, y: 20, width: 600, height: 1000 });
  win(3).setAlwaysOnTop(true);
  await moved();
  win(2).close();
  const before = [1, 3].map((n) => win(n).getBounds());
  restart();
  assert.deepEqual(open(), [1, 3]);
  assert.deepEqual([1, 3].map((n) => win(n).getBounds()), before);
  assert.equal(win(3).isAlwaysOnTop(), true);
  assert.deepEqual(win(3).loaded.query, { w: '3' }, 'no tab: each window has its own kept one');
  assert.equal((call(win(3), 'take-pending') as any).username, 'Test_Ava');
});

test('a window that was never moved comes back where it was put', () => {
  button('pilot');
  button('pilot');
  const before = [1, 2].map((n) => win(n).getBounds());
  restart();
  assert.deepEqual([1, 2].map((n) => win(n).getBounds()), before);
});

test('the one separate window of earlier versions carries over as window 1: place, "on top" and person', () => {
  files.get('window-places').windows = {
    telemetry: {
      open: true,
      place: { monitor: { id: 1, label: 'Test', width: 2560, height: 1400, scale: 1, x: 0, y: 0 }, x: 1900, y: 100, width: 600, height: 1100, maximized: false, fullScreen: false, onTop: true },
      showing: { userId: 'u-ava', org: 'TEST', username: 'Test_Ava' },
    },
  };
  reopenWindows();
  ready();
  assert.deepEqual(open(), [1]);
  assert.deepEqual(win(1).getBounds(), { x: 1900, y: 100, width: 600, height: 1100 });
  assert.equal(win(1).isAlwaysOnTop(), true);
  assert.deepEqual(win(1).loaded.query, {});
  assert.equal((call(win(1), 'take-pending') as any).username, 'Test_Ava');
});

test('asked without a tab (the memory guard opens one again): that number, its own choices kept', () => {
  button('pilot');
  button('org', person);
  win(2).close();
  openTelemetryPopout({ slot: 2 });
  ready();
  assert.deepEqual(win(2).loaded.query, { w: '2' });
  assert.equal(shownIn('telemetry2').userId, 'u-ava');
});

test('only the windows that are open are answered', () => {
  button('pilot');
  const gone = win(1);
  gone.close();
  assert.throws(() => call(gone, 'popout'), /Not available/);
});
