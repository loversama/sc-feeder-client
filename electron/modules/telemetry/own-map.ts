/**
 * Hands the player's own position and jump to the website's Map page in the main window, and to the Map
 * pop-out window. This is the only way these fields leave the main process for a web page, so every single
 * send is checked:
 *  - only to those two website views, top frame, showing exactly <our site>/map (the committed address, not the
 *    one being loaded);
 *  - only while that map is on screen (the Map section of the main window, or the pop-out not minimised).
 * Nothing is sent when nobody listens. Never in an address, never logged, never stored.
 */
import { ipcMain } from 'electron';
import { getTelemetryService } from './telemetry-manager';
import { mapOnScreen, siteFrame } from '../main-view';
import { mapWindowContents, mapWindowFrame } from '../map-window';
import { isMapPage } from '../site-guard';
import { jumpLine } from '../location/jump-estimate';
import { MapFrames, type MapOwnExact } from '../../../shared/telemetry/map-frames';

/** One stream per page that asked (the main window's map, the pop-out's); a reload or another page asks again. */
const asked = new Map<string, MapFrames>();

let ownExact: (now: number) => MapOwnExact | null = () => null;
/** Where the exact position comes from (the location module). It goes out under the same checks as the rest, never to the server from here, never to the log. */
export const ownExactFrom = (from: (now: number) => MapOwnExact | null): void => void (ownExact = from);

/** Where he is and his jump, plus his own ship or vitals (only here: the star map upload never gets these). */
const mapFrameOf = (now: number) => {
  const s = getTelemetryService();
  const f = s?.local.mapFrame(now) ?? null;
  return f && s ? { ...f, ...s.state.self(now), jump: jumpLine(now), exact: ownExact(now) } : f;
};
const idOf = (f: Electron.WebFrameMain) => `${f.processId}:${f.routingId}`;
/** The frames that may have the data at this moment. */
function readers(): Electron.WebFrameMain[] {
  const out: Electron.WebFrameMain[] = [];
  const f = siteFrame();
  if (f && mapOnScreen() && isMapPage(f.url)) out.push(f);
  const p = mapWindowFrame();
  if (p) out.push(p);
  return out;
}

function onLocal(now: number): void {
  if (!asked.size) return;
  const ok = new Map(readers().map((f) => [idOf(f), f]));
  let frame: ReturnType<typeof mapFrameOf> | undefined;
  for (const [id, stream] of asked) {
    const f = ok.get(id);
    if (!f) {
      stream.reset();
      continue;
    }
    if (frame === undefined) frame = mapFrameOf(now);
    if (frame) for (const x of stream.push(frame)) f.send('voidlog-map:frame', x);
  }
}

export function registerOwnMap(): void {
  // Asking is only asking: the address may be noted a moment after the page starts listening, so it is checked
  // on every send and not here.
  ipcMain.on('voidlog-map:listen', (e, on: unknown) => {
    const f = e.senderFrame;
    if (!f || f.parent !== null) return;
    const views = [siteFrame(), mapWindowContents()?.mainFrame ?? null].filter((x): x is Electron.WebFrameMain => !!x);
    if (!views.some((v) => idOf(v) === idOf(f))) return;
    if (on === true) asked.set(idOf(f), new MapFrames());
    else asked.delete(idOf(f));
    const service = getTelemetryService();
    if (service) service.onLocal = asked.size ? onLocal : null;
  });
}
