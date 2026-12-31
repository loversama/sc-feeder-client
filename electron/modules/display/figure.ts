/**
 * The player's own figure for the displays: what they wear and which limbs are hurt, and the models it is drawn from.
 *
 * The models are built on this PC from the player's own game files (local3d.ts). They leave the app only here, to a paired
 * display on the same PC, one file at a time, and only files of the figure that was answered last. With 3D off there are none.
 *
 * No Electron import: tested in test/display.
 */
import { randomBytes } from 'node:crypto';
import { cleanKit, type CleanFigure } from '../../../shared/display/clean';
import type { GearBody, GearFile, GearSet } from '../../../shared/telemetry/gear-set';
import type { KitView } from '../../../shared/telemetry/kit';
import type { Injuries } from '../../../shared/telemetry/injuries';

export type FigureDeps = {
  kit: () => KitView & { injuries?: Injuries };
  body: () => GearBody | null;
  /** The armour's own colours instead of the theme's. */
  real: () => boolean;
  on: () => boolean;
  models: () => { set(worn: readonly unknown[], body?: unknown, mine?: boolean): Promise<GearSet>; file(name: unknown): Promise<Uint8Array | null> };
  /** `class.body` of what is still to be built. */
  pending: () => readonly string[];
};

/** A piece is about 100 KB. */
export const GEAR_FILE_MAX = 4 * 1024 * 1024;

export class DisplayFigure {
  #d: FigureDeps;
  /** Other numbers after each start: a display never takes an old figure for the new one. */
  #run = randomBytes(4).toString('hex');
  #n = 0;
  #files = new Set<string>();

  constructor(d: FigureDeps) {
    this.#d = d;
  }

  /** Another value = ask again. */
  get rev(): string {
    return `${this.#run}.${this.#n}`;
  }
  changed(): void {
    this.#n++;
  }

  async state(): Promise<CleanFigure> {
    const rev = this.rev;
    const kit = cleanKit(this.#d.kit());
    const body: GearBody = this.#d.body() === 'f' ? 'f' : 'm';
    const on = this.#d.on();
    const none: GearSet = { items: {}, bodies: {} };
    const classes = Object.values(kit.slots).flatMap((item) => (item?.cls ? [item.cls] : []));
    const set = on ? only(await this.#d.models().set(classes, body, true), body) : none;
    // switched off while it was looked up
    const drawn = on && this.#d.on() ? set : none;
    this.#files = new Set([...Object.values(drawn.items).flatMap((i) => Object.values(i.files)), ...Object.values(drawn.bodies), ...Object.values(drawn.heads ?? {})].map((f) => f.file));
    const mine = new Set([...classes.map((c) => c.toLowerCase()), 'cds_undersuit_01_02_02']);
    return { rev, on, body, real: this.#d.real(), kit, set: drawn, waits: on ? this.#d.pending().filter((k) => mine.has(k.slice(0, k.lastIndexOf('.')))) : [] };
  }

  async file(name: string): Promise<Uint8Array | null> {
    if (!this.#d.on() || !this.#files.has(name)) return null;
    const data = await this.#d.models().file(name);
    return data && data.length <= GEAR_FILE_MAX ? data : null;
  }
}

/** This body's files and the ones for both, by name alone. */
function only(set: GearSet, body: GearBody): GearSet {
  const name = (f: GearFile): GearFile => ({ file: f.file });
  const of = (files: Partial<Record<GearBody, GearFile>> | undefined) => (files?.[body] ? { [body]: name(files[body]!) } : {});
  return {
    items: Object.fromEntries(Object.entries(set.items).map(([cls, i]) => [cls, { slot: i.slot, paint: i.paint, files: { ...of(i.files), ...(i.files.s ? { s: name(i.files.s) } : {}) } }])),
    bodies: of(set.bodies),
    ...(set.heads?.[body] ? { heads: of(set.heads) } : {}),
  };
}
