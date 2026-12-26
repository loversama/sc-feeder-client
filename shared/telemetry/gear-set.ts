/**
 * The armour and weapon models the figure is drawn from: what the server answers, and the shape the figure takes.
 * Pure. The models are CIG's work, taken from the game; no model file is ever part of this repository.
 */
export type GearBody = 'm' | 'f';
export type GearFile = { file: string; bytes?: number; sha256?: string };
/** `s` = one mesh for both bodies (weapons, packs). */
export type GearItem = { slot: string; name?: string; paint: string[]; files: Partial<Record<GearBody | 's', GearFile>> };
export type GearSet = { items: Record<string, GearItem>; bodies: Partial<Record<GearBody, GearFile>>; heads?: Partial<Record<GearBody, GearFile>>; /** Asked classes that can never be built from these game files. */ none?: string[] };

/** One item of `GET /api/gear-models?classes=…`. */
export type ServerGearItem = {
  slot: string;
  name?: string;
  paint?: string[];
  files: Array<{ body: 'm' | 'f' | 'shared'; variant: string; url: string; bytes: number; sha256: string }>;
};

/** The bare bodies are in the set as an item of their own. */
export const BODY_CLASS = 'body';
/**
 * The real heads, an item of their own so that apps which do not know them keep drawing `body` as before. Drawn in
 * place of the body's own head where there is one; poses still come from `body`.
 */
export const HEAD_CLASS = 'body_head';
/** Worn under everything when the player's own undersuit has no model. */
export const STAND_IN = 'cds_undersuit_01_02_02';
/** The server answers at most this many classes per request. */
export const MAX_CLASSES = 32;
/** Names the server serves: mesh, variant, start of the checksum. */
export const GEAR_FILE_RE = /^[a-z0-9_-]{1,100}\.[a-z0-9_-]{1,32}\.[0-9a-f]{12}\.bin$/;
const CLASS_RE = /^[a-z0-9_-]{2,100}$/;

/** What to ask for, to draw these: each class once, with the bodies and the stand-in undersuit. */
export function wantedClasses(worn: readonly unknown[]): string[] {
  const names = worn.filter((c): c is string => typeof c === 'string').map((c) => c.toLowerCase());
  return [...new Set([BODY_CLASS, HEAD_CLASS, STAND_IN, ...names.filter((c) => CLASS_RE.test(c))])].slice(0, 2 * MAX_CLASSES);
}

export function gearSet(found: ReadonlyMap<string, ServerGearItem>): GearSet {
  const set: GearSet = { items: {}, bodies: {} };
  for (const [cls, item] of found) {
    const files: GearItem['files'] = {};
    // the most detailed version of each body; pre-rendered views are not meshes
    for (const f of [...item.files].sort((a, b) => a.variant.localeCompare(b.variant))) {
      const file = f.url.slice(f.url.lastIndexOf('/') + 1);
      if (GEAR_FILE_RE.test(file)) files[f.body === 'shared' ? 's' : f.body] ??= { file, bytes: f.bytes, sha256: f.sha256 };
    }
    if (cls === BODY_CLASS) Object.assign(set.bodies, files);
    else if (cls === HEAD_CLASS) set.heads = files;
    else set.items[cls] = { slot: item.slot, name: item.name, paint: item.paint ?? [], files };
  }
  return set;
}
