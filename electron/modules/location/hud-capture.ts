/**
 * The top right corner of the game's window, at the window's own size (the text is small), from a kept stream of the
 * verified game window in a hidden sandboxed window of its own. Windows only. The pixels stay in memory.
 */
import { app, BrowserWindow, session } from 'electron';
import path from 'node:path';
import { HeldCapture } from '../held-capture';
import { findGameWindow } from '../bodycam-manager';
import type { Picture } from '../../../shared/location/hud-read';
import * as logger from '../logger';

/** Enough for the game's block at the usual sizes of its text. */
const CORNER = { width: 820, height: 520 };
const TIMEOUT_MS = 10_000;
/** The window is looked for again this often; in between the stream is used as it is. */
const FIND_EVERY_MS = 30_000;
let win: BrowserWindow | null = null;
let foundAt = 0;

function close(): void {
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
}

const startScript = (sourceId: string) => `(async () => {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: ${JSON.stringify(sourceId)}, maxFrameRate: 1, maxWidth: 7680, maxHeight: 4320 } } });
  const track = stream.getVideoTracks()[0];
  const c = document.createElement('canvas'); c.width = ${CORNER.width}; c.height = ${CORNER.height};
  const h = (window.__hud = { c, ctx: c.getContext('2d', { willReadFrequently: true }), frame: null, at: 0, ended: false });
  track.addEventListener('ended', () => { h.ended = true; });
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  (async () => { for (;;) { const r = await reader.read().catch(() => null); if (!r || r.done) break; h.frame?.close(); h.frame = r.value; h.at = performance.now(); } })();
})()`;

/** The corner as one byte a pixel (the smallest of the three colours), base64. */
const grabScript = `(() => { const h = window.__hud; if (!h || h.ended) return 'ended';
  if (!h.frame || performance.now() - h.at > 3000) return null;
  const w = Math.min(${CORNER.width}, h.frame.displayWidth), t = Math.min(${CORNER.height}, h.frame.displayHeight);
  h.ctx.drawImage(h.frame, h.frame.displayWidth - w, 0, w, t, 0, 0, w, t);
  const rgba = h.ctx.getImageData(0, 0, w, t).data, out = new Uint8Array(w * t);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = Math.min(rgba[j], rgba[j + 1], rgba[j + 2]);
  let s = ''; for (let i = 0; i < out.length; i += 32768) s += String.fromCharCode.apply(null, out.subarray(i, i + 32768));
  return { width: w, height: t, data: btoa(s) }; })()`;

function bounded<T>(p: Promise<T>): Promise<T> {
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<never>((_, rej) => (t = setTimeout(() => rej(new Error('capture timed out')), TIMEOUT_MS)))]).finally(() => clearTimeout(t));
}

async function open(sourceId: string): Promise<void> {
  close();
  try {
    const ses = session.fromPartition('hud-read');
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, session: ses } });
    // the body cam's empty capture page
    await win.loadFile(path.join(app.getAppPath(), 'dist', 'bodycam-live.html'));
    await bounded(win.webContents.executeJavaScript(startScript(sourceId)));
  } catch (err) {
    close();
    throw err;
  }
}

const kept = new HeldCapture({ open, close, opening: (n) => logger.info('ShowLocation', `opening the display capture (number ${n} since the app started)`) });

export async function grabCorner(): Promise<Picture | null> {
  if (!kept.sourceId || Date.now() - foundAt > FIND_EVERY_MS) {
    // only ever the verified game window (title, one match, owned by the game)
    const found = await findGameWindow();
    if (!found) {
      kept.release();
      return null;
    }
    await kept.ensure(found.sourceId);
    foundAt = Date.now();
  }
  if (!win || win.isDestroyed()) {
    kept.drop();
    return null;
  }
  const got: { width: number; height: number; data: string } | 'ended' | null = await bounded(win.webContents.executeJavaScript(grabScript));
  if (got === 'ended') {
    kept.drop();
    return null;
  }
  if (!got) return null;
  kept.worked();
  return { width: got.width, height: got.height, data: Buffer.from(got.data, 'base64') };
}

export const releaseCorner = () => kept.release();
