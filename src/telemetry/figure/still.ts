/**
 * Still pictures of other players in their gear, for cards. One renderer for all of them, one picture per set of
 * gear, injuries, body and colours, drawn one after the other; the graphics context is given back shortly after
 * the last one, so a page full of people holds no 3D view at all.
 */
import { ref, watch, type Ref } from 'vue';
import { kitFromGear } from '../../../shared/telemetry/live-gear';
import type { GearBody, GearSet } from '../../../shared/telemetry/gear-set';
import type { Figure } from './figure.js';
import type { GearSource } from './weapon-shot';
import { gearBuilt, holdsBack, onForget, waits } from './built';
import { themeId } from '../parts/theme-id';

/** Twice the size a card shows. */
const SIZE = { width: 240, height: 400 };
const ARMOUR = ['helmet', 'core', 'arms', 'legs', 'undersuit'] as const;
const KEPT = 120;

const kept = new Map<string, Promise<string | null>>();
let drawer: Figure | null = null;
let failed = false;
let idle = 0;
let queue: Promise<unknown> = Promise.resolve();
onForget(() => kept.clear());

async function draw(gear: unknown, from: GearSource, body: GearBody, real: boolean, theme: string): Promise<string | null> {
  const kit = kitFromGear(gear, () => '');
  if (!kit) return null;
  const classes = Object.values(kit.slots).flatMap((item) => (item?.cls ? [item.cls] : []));
  let set = await from.set(classes, body);
  // asked for, and something worn still being built: the drawn person stands there meanwhile
  if (holdsBack(kit, body)) return null;
  // worn but not built yet: the plain head instead of the face, as on the figure that turns
  if (waits(kit.slots.helmet?.cls, body) && !['hand', 'belt'].includes(kit.helmetAt ?? '')) set = withoutHeads(set);
  // never a stand-in suit for somebody: without a model of anything they wear there is no picture
  const worn = ARMOUR.some((slot) => !!set.items[kit.slots[slot]?.cls?.toLowerCase() ?? '']);
  if (!worn || !set.bodies[body]) return null;
  const code = await import('./figure.js');
  clearTimeout(idle);
  drawer ??= new code.Figure(document.createElement('canvas'), set, {
    read: async (name, again) => {
      const data = await from.file(name, again);
      if (!data) failed = true;
      return data;
    },
    ratio: 1,
    live: false,
  });
  try {
    failed = false;
    drawer.man = set;
    drawer.recolour(theme);
    drawer.look(real);
    drawer.injuries(code.fromInjuries(kit.injuries));
    const { list, pose } = code.outfit(code.fromKit(kit), set, (cls) => !!set.items[cls.toLowerCase()] && cls.toLowerCase());
    await drawer.show(list, body, pose);
    const shot = await drawer.picture(SIZE.width, SIZE.height, 1.05, 'image/webp', 0.9);
    drawer.trim(60);
    // a file that could not be had leaves a hole in them: not shown, and asked again the next time
    if (failed || !shot) return null;
    return trimmed(await createImageBitmap(shot), 'image/webp', 0.9);
  } finally {
    idle = window.setTimeout(() => {
      drawer?.dispose();
      drawer = null;
    }, 5000);
  }
}

/** The box round everything that is drawn; null when nothing is. */
export function bounds(rgba: ArrayLike<number>, width: number, height: number): [x: number, y: number, w: number, h: number] | null {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] <= 8) continue;
      [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    }
  return right < 0 ? null : [left, top, right - left + 1, bottom - top + 1];
}

/** Without the empty edge round the figure, so that its place in a panel is the helmet's place. */
function trimmed(from: HTMLCanvasElement | ImageBitmap, type: string, quality?: number): string | null {
  const all = document.createElement('canvas');
  [all.width, all.height] = [from.width, from.height];
  const g = all.getContext('2d')!;
  g.drawImage(from, 0, 0);
  const box = bounds(g.getImageData(0, 0, all.width, all.height).data, all.width, all.height);
  if (!box) return null;
  const out = document.createElement('canvas');
  [out.width, out.height] = [box[2], box[3]];
  out.getContext('2d')!.drawImage(all, ...box, 0, 0, box[2], box[3]);
  return out.toDataURL(type, quality);
}

/** Nobody's gear is known here, so nobody's face either: the body keeps its own plain head, never a real one. */
export const withoutHeads = ({ items, bodies }: GearSet): GearSet => ({ items, bodies });

/** A picture as a data address, or null when there is nothing true to show. */
export function stillOf(gear: unknown, from: GearSource, body: GearBody, real: boolean): Promise<string | null> {
  // one picture for each theme too; the oldest go, whatever theme they are of
  const theme = themeId.value;
  const key = JSON.stringify([gear, body, real, theme]);
  let still = kept.get(key);
  if (!still) {
    still = queue.then(() => draw(gear, from, body, real, theme)).catch((err) => (console.warn('[figure] no still picture', err), null));
    queue = still;
    kept.set(key, still);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
    void still.then((s) => s || kept.delete(key));
  }
  return still;
}

/**
 * The picture for what `wanted` says now: the gear as sent, the body and the colours. Drawn again only when one of
 * them differs; `drawn` is told whether there is a picture. An answer overtaken by a newer one is dropped.
 */
export function useStill(wanted: () => [gear: unknown, body: GearBody, real: boolean], from: GearSource, drawn: (yes: boolean) => void, draw = stillOf): Ref<string | null> {
  const src = ref<string | null>(null);
  let latest = 0;
  let shown = '';
  // the board is read again and again: the same content asks nothing
  watch(
    () => JSON.stringify([wanted(), gearBuilt.value.n, themeId.value]),
    async () => {
      const run = ++latest;
      const [gear, body, real] = wanted();
      // gone gear takes its picture away at once
      const still = gear ? await draw(gear, from, body, real) : null;
      if (run !== latest) return;
      const of = JSON.stringify([gear, body, real]);
      // drawn again for a new model and it did not work: the picture there is still true
      if (!still && src.value && of === shown) return;
      shown = of;
      src.value = still;
      drawn(!!still);
    },
    { immediate: true },
  );
  return src;
}
