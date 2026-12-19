/**
 * Does an in-game overlay really show something? Asked a moment after it opens and by the test button, and the
 * answer goes to the log. These windows have no frame and take no clicks, so an empty one looks exactly like
 * none at all: they stayed empty for weeks because their preload did not load and nothing said so.
 */
import { screen, type BrowserWindow } from 'electron';
import * as logger from '../logger';

const MODULE_NAME = 'OverlayCheck';
export type OverlayCheck = { ok: boolean; text: string };

export async function checkOverlay(win: BrowserWindow | null, name: string): Promise<OverlayCheck> {
  const r = await look(win).catch((err): OverlayCheck => ({ ok: false, text: `The overlay did not answer (${err instanceof Error ? err.message : err}).` }));
  logger[r.ok ? 'info' : 'warn'](MODULE_NAME, `${name}: ${r.text}`);
  return r;
}

async function look(win: BrowserWindow | null): Promise<OverlayCheck> {
  if (!win || win.isDestroyed() || !win.isVisible()) return { ok: false, text: 'The overlay window is not open.' };
  const chars = await win.webContents.executeJavaScript('document.body.innerText.trim().length');
  if (!chars) return { ok: false, text: 'The overlay window is open but has nothing to show.' };
  const px = (await win.webContents.capturePage()).toBitmap();
  let drawn = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] > 20) drawn++;
  if (!drawn) return { ok: false, text: 'The overlay has content but is not being drawn.' };
  const b = win.getBounds();
  const d = screen.getDisplayMatching(b);
  return { ok: true, text: `The overlay is showing on ${d.label || 'the main monitor'} (${b.width}x${b.height} at ${b.x},${b.y}).` };
}

/** Check once, when the window has had time to load and get its first data. */
export function checkSoon(get: () => BrowserWindow | null, name: string): void {
  setTimeout(() => {
    const w = get();
    if (w && !w.isDestroyed() && w.isVisible()) void checkOverlay(w, name);
  }, 8000).unref?.();
}
