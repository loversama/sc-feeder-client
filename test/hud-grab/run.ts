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
  win.show();
  win.focus();
  win.moveTop();
  await new Promise((r) => setTimeout(r, 1500));

  const koffi = createRequire(import.meta.url)('koffi');
  const own = Number(win.getNativeWindowHandle().readBigUInt64LE());
  const grab = loadGrab(koffi, (w) => w.title === TITLE, () => own);
  const started = performance.now();
  const picture = grab();
  const ms = performance.now() - started;
  if (picture === 'away' || !picture) check(false, 'our window is copied', String(picture));
  else {
    check(picture.width === Math.min(CORNER.width, 900) && picture.height === Math.min(CORNER.height, 600), 'the size of the corner', `${picture.width}x${picture.height}, ${ms.toFixed(1)} ms`);
    const hud = readHud(picture);
    check(!!hud.root && Math.abs(hud.root.x - 22487898623.6) < 1, 'the drawn position is read off the screen', hud.lines.join(' | '));
  }

  // the reading thread as built: it loads, and another program in front is not looked at
  const worker = new Worker(path.join(import.meta.dirname, 'hud-worker.mjs'));
  const answer = await new Promise<{ result?: unknown; error?: string }>((resolve) => {
    worker.once('message', resolve);
    worker.once('error', (e: Error) => resolve({ error: e.message }));
    worker.postMessage({ id: 1, known: null });
  });
  check(answer.result === 'away', 'the reading thread answers: not the game', JSON.stringify(answer));
  await worker.terminate();

  win.destroy();
  app.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  app.exit(1);
});
