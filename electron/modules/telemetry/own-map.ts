/**
 * Hands the player's own position and jump to the website's Map page in the main window. This is the only
 * way these fields leave the main process for a web page, so every single send is checked:
 *  - only to the one website view, top frame, showing exactly <our site>/map (the committed address, not the one
 *    being loaded);
 *  - only while the Map section is on screen.
 * Nothing is sent when nobody listens. Never in an address, never logged, never stored.
 */
import { ipcMain } from 'electron';
import { getTelemetryService } from './telemetry-manager';
import { mapOnScreen, siteFrame } from '../main-view';
import { isMapPage } from '../site-guard';
import { MapFrames } from '../../../shared/telemetry/map-frames';

const frames = new MapFrames();
/** The page that asked; a reload or another page has to ask again. */
let asked: string | null = null;

/** The view's frame, if it may have the data at this moment. */
function reader(): Electron.WebFrameMain | null {
  const f = siteFrame();
  return f && mapOnScreen() && isMapPage(f.url) ? f : null;
}
const idOf = (f: Electron.WebFrameMain) => `${f.processId}:${f.routingId}`;

function onLocal(now: number): void {
  if (!asked) return;
  const f = reader();
  if (!f || idOf(f) !== asked) return frames.reset();
  const frame = getTelemetryService()?.local.mapFrame(now);
  if (frame) for (const x of frames.push(frame)) f.send('voidlog-map:frame', x);
}

export function registerOwnMap(): void {
  // Asking is only asking: the address may be noted a moment after the page starts listening, so it is checked
  // on every send and not here.
  ipcMain.on('voidlog-map:listen', (e, on: unknown) => {
    const f = e.senderFrame;
    const view = siteFrame();
    if (!f || !view || f.parent !== null || idOf(f) !== idOf(view)) return;
    asked = on === true ? idOf(f) : null;
    frames.reset();
    const service = getTelemetryService();
    if (service) service.onLocal = asked ? onLocal : null;
  });
}
