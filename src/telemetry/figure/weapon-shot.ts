/**
 * Side pictures of carried weapons and tools for the gear list, and the one that turns while it is pointed at. One
 * renderer for all of them: each picture is drawn once and kept, only one turns at a time, and the graphics context
 * is given back shortly after the last drawing, so no row holds a live 3D view.
 */
import type { GearSet, GearBody } from '../../../shared/telemetry/gear-set';
import { onForget } from './built';
import type { Figure, Turntable } from './figure.js';

/** The most a picture may measure: a list row's, the large form's, and an armour piece's. */
const SIZES = { row: { width: 300, height: 120 }, large: { width: 760, height: 220 }, worn: { width: 160, height: 160 } };
export type ShotSize = keyof typeof SIZES;
/** A worn piece is seen from the front, a little from its right: radians about the upright. */
const FRONT = -Math.PI / 2 + 0.55;
/** Radians a second. */
const TURN = 0.9;

/** Where the models come from (the app's loader, by way of useTelemetry). */
export type GearSource = {
  /** `of`: the body of somebody else; left out: your own. */
  set: (classes: string[], of?: GearBody) => Promise<GearSet>;
  file: (name: string, again?: boolean) => Promise<Uint8Array | null>;
  /** Your own figure's body: armour is pictured on it. */
  body?: () => GearBody;
};

const kept = new Map<string, Promise<HTMLCanvasElement | null>>();
let drawer: Figure | null = null;
let idle = 0;
let queue: Promise<unknown> = Promise.resolve();
let stopTurning: (() => void) | null = null;

// a model that arrives may replace one that was pictured: after an update a weapon skin is built again in its own colours
onForget((classes) => {
  if (!classes.length) return kept.clear();
  const built = new Set(classes.map((cls) => cls.toLowerCase()));
  for (const key of kept.keys()) if (built.has(key.slice(key.lastIndexOf(':') + 1))) kept.delete(key);
});

/** The shared renderer is let go a while after the last use. */
function rest(): void {
  clearTimeout(idle);
  idle = window.setTimeout(() => {
    if (stopTurning) return rest();
    drawer?.dispose();
    drawer = null;
  }, 5000);
}

async function table(cls: string, from: GearSource, size: ShotSize): Promise<Turntable | null> {
  const set = await from.set([cls]);
  const item = set.items[cls];
  const mine = from.body?.() ?? 'm';
  const file = item?.files.s ?? item?.files[mine] ?? item?.files.m ?? item?.files.f;
  if (!file) return null;
  // an armour piece is shaped to the body it is worn on
  const body = size === 'worn' ? set.bodies[file === item.files.f ? 'f' : 'm'] : undefined;
  if (size === 'worn' && !body) return null;
  const { Figure } = await import('./figure.js');
  clearTimeout(idle);
  drawer ??= new Figure(document.createElement('canvas'), set, { read: from.file, ratio: 1, live: false });
  try {
    return await drawer.turntable(file, item.paint, SIZES[size].width, SIZES[size].height, body && { body, yaw: FRONT });
  } finally {
    rest();
  }
}

/** One after the other: they share the renderer. */
function inTurn<T>(job: () => Promise<T>): Promise<T | null> {
  const next = queue.then(job).catch((err) => (console.warn('[figure] no weapon picture', err), null));
  queue = next;
  return next;
}

function copy(shot: HTMLCanvasElement, to: HTMLCanvasElement): void {
  if (to.width !== shot.width || to.height !== shot.height) {
    to.width = shot.width;
    to.height = shot.height;
  }
  const ctx = to.getContext('2d')!;
  ctx.clearRect(0, 0, to.width, to.height);
  ctx.drawImage(shot, 0, 0);
}

/** null: there is no model of it (asked again the next time). */
export function weaponShot(cls: string, from: GearSource, size: ShotSize = 'row'): Promise<HTMLCanvasElement | null> {
  const name = cls.toLowerCase(), key = `${size}:${size === 'worn' ? from.body?.() ?? 'm' : ''}:${name}`;
  let shot = kept.get(key);
  if (!shot) {
    shot = inTurn(async () => {
      const t = await table(name, from, size);
      if (!t) return null;
      const out = document.createElement('canvas');
      copy(t.frame(0), out);
      t.done();
      return out;
    });
    kept.set(key, shot);
    void shot.then((s) => s || kept.delete(key));
  }
  return shot;
}

/** Turns this one in `canvas` until the returned function is called; it then shows its still picture again. */
export function turnWeapon(cls: string, from: GearSource, canvas: HTMLCanvasElement, size: ShotSize = 'row'): () => void {
  stopTurning?.();
  let over = false;
  let frame = 0;
  let turning: Turntable | null = null;
  const stop = () => {
    if (over) return;
    over = true;
    if (stopTurning === stop) stopTurning = null;
    cancelAnimationFrame(frame);
    turning?.done();
    void weaponShot(cls, from, size).then((s) => s && stopTurning === null && copy(s, canvas));
  };
  stopTurning = stop;
  void inTurn(async () => {
    const t = await table(cls.toLowerCase(), from, size);
    if (over || !t) return t?.done();
    turning = t;
    const start = performance.now();
    const step = (now: number) => {
      copy(t.frame((Math.max(0, now - start) / 1000) * TURN), canvas);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  });
  return stop;
}
