/**
 * The order in which 3D is built on this PC: what the player needs soonest first. One list for gear and places.
 * Pure: it is told what is known, and answers with a rank; the lower, the sooner.
 */

export const RANK = {
  own: 1,
  screen: 2,
  here: 3,
  jumping: 3.5,
  partyGear: 4,
  partyPlaces: 4.5,
  othersGear: 5,
  othersPlaces: 5.5,
  mySystem: 6,
  shapes: 7,
  colours: 7.5,
  otherSystems: 8,
} as const;

/** What somebody else wears and where they are or go: piece keys (`cls.body`) and place ids, never who. */
export type Seen = { gear: ReadonlySet<string>; places: ReadonlySet<string> };

export type Situation = {
  /** Classes the player wears or carries. */
  own: ReadonlySet<string>;
  /** The place the player is at and the one jumped to, each with what it lies in (`placeIds`). */
  here: ReadonlySet<string>;
  to: ReadonlySet<string>;
  party: Seen;
  others: Seen;
  /** The star system the player is in, the last known one, else Stanton. */
  system: string;
};

export const nothingKnown = (): Situation => ({
  own: new Set(),
  here: new Set(),
  to: new Set(),
  party: { gear: new Set(), places: new Set() },
  others: { gear: new Set(), places: new Set() },
  system: 'stanton',
});

/**
 * Armour comes in colours of one shape, told apart by the last part of the class name (`…_01_01_12`). Until shapes
 * are known from the game files, this is what stands for "one shape".
 */
export const shapeFamily = (cls: string): string => /^(.*_\d{2}_\d{2})_[a-z0-9]+$/.exec(cls)?.[1] ?? cls;

/** The classes that are the first of their family: every shape once. */
export function firstColours(classes: readonly string[]): Set<string> {
  const first = new Map<string, string>();
  for (const cls of [...classes].sort()) if (!first.has(shapeFamily(cls))) first.set(shapeFamily(cls), cls);
  return new Set(first.values());
}

export type GearPiece = { cls: string; key: string; /** Not the player's own body (never for what is carried). */ otherBody: boolean; firstColour: boolean };

export function gearRank(p: GearPiece, s: Situation): number {
  if (!p.otherBody && s.own.has(p.cls)) return RANK.own;
  if (s.party.gear.has(p.key)) return RANK.partyGear;
  if (s.others.gear.has(p.key)) return RANK.othersGear;
  // the other body only as far as somebody around wears it: all of it would nearly double time and disk
  if (p.otherBody) return Infinity;
  return p.firstColour ? RANK.shapes : RANK.colours;
}

/** `system`: the place's, from our places data; undefined when it is not in there. */
export function placeRank(id: string, system: string | undefined, s: Situation): number {
  if (s.here.has(id)) return RANK.here;
  if (s.to.has(id)) return RANK.jumping;
  if (s.party.places.has(id)) return RANK.partyPlaces;
  if (s.others.places.has(id)) return RANK.othersPlaces;
  return system === s.system ? RANK.mySystem : RANK.otherSystems;
}

/** A settlement of a planet: its number, our name of the place, and the way to it from the planet's middle. */
export type Settlement = { id: number | string; place?: string; at?: number[] };

/**
 * In which order a planet's settlements are painted, by number: those the player is at, jumps to or has somebody at,
 * then the rest from the nearest of the first of them outwards. None of them known: empty, and the painter's own order.
 */
export function settlementOrder(settlements: readonly Settlement[], s: Situation): string[] {
  const rank = (x: Settlement) => placeRank(x.place ?? '', undefined, s);
  const named = settlements.filter((x) => rank(x) <= RANK.othersPlaces).sort((a, b) => rank(a) - rank(b));
  if (!named.length) return [];
  const from = named[0]!.at;
  const near = (x: Settlement) => (x.at && from ? x.at.reduce((sum, v, i) => sum + v * from[i]!, 0) : -2);
  const rest = settlements.filter((x) => !named.includes(x)).sort((a, b) => near(b) - near(a));
  return [...named, ...rest].map((x) => String(x.id));
}

/**
 * A planet's pieces (`nyx-i-far`, `nyx-i-tiles`) go by the planet: at it, jumping there, or a party member there.
 * Otherwise they wait like a place of another system.
 */
export const planetRank = (id: string, s: Situation): number => placeRank(id.replace(/-(far|tiles)$/, ''), undefined, s);
