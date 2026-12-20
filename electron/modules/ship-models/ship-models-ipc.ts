/**
 * Ship 3D models for the app's pages: the website's Map (in the main view) and the Telemetry page ask
 * `ship-models:get` with a game class and a LOD and get the checked bytes from the cache on this PC
 * (ship-model-cache.ts). Your own ship's models are fetched as soon as telemetry says which ship you are in.
 */
import { app, ipcMain } from 'electron';
import path from 'node:path';
import * as logger from '../logger';
import { SERVER_API_URL } from '../server-config';
import { senderIsOursOrSite } from '../site-guard';
import { getTelemetryService } from '../telemetry/telemetry-manager';
import { ShipModelCache, type Lod } from './ship-model-cache';

const MODULE_NAME = 'ShipModels';
let cache: ShipModelCache | null = null;
export const getShipModelCache = (): ShipModelCache =>
  (cache ??= new ShipModelCache({ dir: path.join(app.getPath('userData'), 'ship-models'), api: SERVER_API_URL }));

export function registerShipModels(): void {
  ipcMain.handle('ship-models:get', async (e, cls: unknown, lod: unknown) => {
    if (!senderIsOursOrSite(e)) return null;
    const m = await getShipModelCache().get(cls, lod === 'map' ? 'map' : 'view').catch((err) => {
      logger.warn(MODULE_NAME, `Model for ${String(cls).slice(0, 80)} failed: ${err}`);
      return null;
    });
    return m; // Uint8Array crosses IPC as a copy
  });

  // Your own ship: fetch its models once you board it, so the map and the Telemetry page have them at once.
  let last: string | null = null;
  const timer = setInterval(() => {
    const cls = getTelemetryService()?.state.currentVehicleClass ?? null;
    if (!cls || cls === last) return;
    last = cls;
    const c = getShipModelCache();
    void c.get(cls, 'map').then(() => c.get(cls, 'view')).catch(() => undefined);
  }, 15_000);
  timer.unref?.();
}
