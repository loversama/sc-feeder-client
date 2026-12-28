// Copy of the website's utils/places/geo.ts (a7870e42), the one list behind /map. Change it there, then copy it here.
/**
 * Where a place really is, in the game. Written by scripts/map-data/starmap-import.ts into generated.ts; never by hand.
 * All bearings are in one frame per system (the game files' frame), counter-clockwise from +x seen from above.
 * Rounded on purpose: this is enough to draw an honest diagram, and it is our own derived summary, not a copy.
 */
export type Geo = {
  /** Gm from the system's centre, in the plane of the planets. */
  r?: number;
  /** Bearing round the system's centre, degrees. */
  a?: number;
  /** Gm above (+) or below (-) the plane; only when it is large enough to matter (gateways). */
  z?: number;
  /** km from the centre of the place's parent body (moons, orbital stations, bases near a planet). */
  d?: number;
  /** Bearing of that offset round the parent, degrees, same frame as `a`. */
  pa?: number;
  /** On the surface: latitude and longitude in degrees. */
  lat?: number;
  lon?: number;
  /** Radius of the body, km. */
  R?: number;
  /** Asteroid belts: inner and outer edge, Gm. */
  rIn?: number;
  rOut?: number;
  /** How the body turns (planets and moons that turn). See utils/places/time.ts. */
  turn?: Turn;
  /** Set when the numbers came from the game files because StarMap does not have the place. */
  src?: 'game';
};

/**
 * A body's day. Nothing in the game orbits; planets and moons turn on an axis square to the plane, at a fixed rate,
 * from a reference time (2020-01-01 00:00 UTC). The community measured the period and the offset (Project Jericho,
 * StarMap); they drift slowly and are re-measured after patches, so treat the result as close, not exact.
 */
export type Turn = {
  /** Hours for one turn (one day). */
  h: number;
  /** Turn offset, degrees (the Project Jericho / VerseTime convention). */
  c: number;
  /** Longitude of the star as seen from the body if it did not turn, degrees. */
  sun: number;
  /** Height of the star above the body's equator, degrees. */
  dec: number;
  /** When StarMap last measured it. */
  cal: string;
};

export type MapDataSource = {
  /** Credit line, shown on the map. */
  credit: string;
  url: string;
  /** When StarMap was read, and which game build the cross-check used. */
  fetched: string;
  checkedAgainst: string;
  notes: string[];
};
