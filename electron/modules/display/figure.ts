/**
 * The figures for the displays: the player's own, and those of party and org mates who share their gear. What they wear,
 * which limbs are hurt, and the models they are drawn from.
 *
 * The models are built on this PC from the player's own game files (local3d.ts). They leave the app only here, to a paired
 * display on the same PC, one file at a time, and only files of figures that were answered. With 3D off there are none.
 *
 * No Electron import: tested in test/display.
 */
import { randomBytes } from 'node:crypto';
import { cleanKit, type CleanFigure } from '../../../shared/display/clean';
import type { GearBody, GearFile, GearSet } from '../../../shared/telemetry/gear-set';
import { bodyOf, kitFromGear } from '../../../shared/telemetry/live-gear';
import type { KitView } from '../../../shared/telemetry/kit';
import type { Injuries } from '../../../shared/telemetry/injuries';

export type FigureDeps = {
  kit: () => KitView & { injuries?: Injuries };
  body: () => GearBody | null;
  /** A class in the game's words. */
  name: (cls: string) => string;
  /** The armour's own colours instead of the theme's. */
  real: () => boolean;
  on: () => boolean;
  models: () => { set(worn: readonly unknown[], body?: unknown, mine?: boolean): Promise<GearSet>; file(name: unknown): Promise<Uint8Array | null> };
  /** `class.body` of what is still to be built. */
  pending: () => readonly string[];
};

/** A piece is about 100 KB. */
const KEPT = 40;
const NO_KIT: KitView = { slots: {}, helmetAt: 'head', handFrom: null, lost: false, fullAt: null };
export const GEAR_FILE_MAX = 4 * 1024 * 1024;

export class DisplayFigure {
  #d: FigureDeps;
  /** Other numbers after each start: a display never takes an old figure for the new one. */
  #run = randomBytes(4).toString('hex');
  #n = 0;
  /** What each figure answered last is drawn from; '' = the player's own. */
  #files = new Map<string, Set<string>>();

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

  /** Another account: only the player's own stays. */
  forget(): void {
    for (const who of this.#files.keys()) if (who) this.#files.delete(who);
  }

  state(): Promise<CleanFigure> {
    return this.#of('', this.#d.kit(), this.#d.body() === 'f' ? 'f' : 'm');
  }
  /** Somebody else, in the gear their board sent. */
  mate(who: string, gear: unknown): Promise<CleanFigure> {
    return this.#of(who, kitFromGear(gear, this.#d.name) ?? NO_KIT, bodyOf(gear));
  }

  async #of(who: string, raw: ReturnType<FigureDeps['kit']>, body: GearBody): Promise<CleanFigure> {
    const rev = this.rev;
    const kit = cleanKit(raw);
    const on = this.#d.on();
    const none: GearSet = { items: {}, bodies: {} };
    const classes = Object.values(kit.slots).flatMap((item) => (item?.cls ? [item.cls] : []));
    const set = on ? only(await this.#d.models().set(classes, body, !who), body) : none;
    // switched off while it was looked up
    const drawn = on && this.#d.on() ? set : none;
    this.#files.delete(who);
    this.#files.set(who, new Set([...Object.values(drawn.items).flatMap((i) => Object.values(i.files)), ...Object.values(drawn.bodies), ...Object.values(drawn.heads ?? {})].map((f) => f.file)));
    for (const old of this.#files.keys()) if (old && this.#files.size > KEPT) this.#files.delete(old);
    const mine = new Set([...classes.map((c) => c.toLowerCase()), 'cds_undersuit_01_02_02']);
    return { rev, on, body, real: this.#d.real(), kit, set: drawn, waits: on ? this.#d.pending().filter((k) => mine.has(k.slice(0, k.lastIndexOf('.')))) : [] };
  }

  async file(name: string): Promise<Uint8Array | null> {
    if (!this.#d.on() || ![...this.#files.values()].some((f) => f.has(name))) return null;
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
