/**
 * Side pictures of carried weapons and tools for the gear list. One renderer for all of them, drawn once per item
 * and kept; the graphics context is given back shortly after the last one, so no row holds a live 3D view.
 */
import type { GearSet } from '../../../shared/telemetry/gear-set';
import type { Figure } from './figure.js';

/** The most a picture may measure (twice the size it is shown at). */
const SHOT = { width: 340, height: 130 };

/** Where the models come from (the app's loader, by way of useTelemetry). */
export type GearSource = { set: (classes: string[]) => Promise<GearSet>; file: (name: string, again?: boolean) => Promise<Uint8Array | null> };

const kept = new Map<string, Promise<HTMLCanvasElement | null>>();
let drawer: Figure | null = null;
let idle = 0;
let queue: Promise<unknown> = Promise.resolve();

async function draw(cls: string, from: GearSource): Promise<HTMLCanvasElement | null> {
  const set = await from.set([cls]);
  const item = set.items[cls];
  const file = item?.files.s ?? item?.files.m ?? item?.files.f;
  if (!file) return null;
  const { Figure } = await import('./figure.js');
  clearTimeout(idle);
  drawer ??= new Figure(document.createElement('canvas'), set, { read: from.file, ratio: 1, live: false });
  try {
    return await drawer.side(file, item.paint, SHOT.width, SHOT.height);
  } finally {
    idle = window.setTimeout(() => {
      drawer?.dispose();
      drawer = null;
    }, 5000);
  }
}

/** null: there is no model of it (asked again the next time). */
export function weaponShot(cls: string, from: GearSource): Promise<HTMLCanvasElement | null> {
  const key = cls.toLowerCase();
  let shot = kept.get(key);
  if (!shot) {
    // one after the other: they share the renderer
    shot = queue.then(() => draw(key, from)).catch((err) => (console.warn('[figure] no weapon picture', err), null));
    queue = shot;
    kept.set(key, shot);
    void shot.then((s) => s || kept.delete(key));
  }
  return shot;
}
