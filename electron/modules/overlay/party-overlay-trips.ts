/**
 * Jumps of the other people on the party / org overlay: from the map's list (GET /starmap/people), which only has
 * those who share their place with this player. Read-only; asked only while somebody else shown is aboard a ship.
 * One jump per ship, keyed `<scope>:<id>:<ship key>`. Electron-free (get and push injected), tested in test/overlay.
 */
import type { OverlaySectionState } from '../../../shared/overlay/overlay-sections';
import { JUMP_FRESH_MS, named, personWhere, type JumpSample, type MapPersonShared } from '../../../shared/telemetry/person-trip';
import type { Trip } from '../../../shared/telemetry/trip';

export const TRIPS_POLL_MS = 5000;
const BACKOFF_MS = 60_000;
/**
 * The server limits requests (per user and route: 30 in 10 s, 100 a minute): at most this many orgs are asked, the
 * first ones shown (the main org first), and the party on top of them. Four rooms are 48 a minute.
 */
const MAX_ROOMS = 3;
/** A line-up that was not reported again for this long says nothing about now. */
const ALIGN_FRESH_MS = 30_000;

export type TripsDeps = {
  /** GET an API path as the signed-in user. `null` = no answer. */
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  push: (trips: Record<string, Trip>) => void;
  now?: () => number;
};

type Room = { key: string; path: string; ships: Array<{ key: string; names: string[] }> };

/** Rooms with somebody else aboard a ship; the pilot's word first. */
function roomsOf(sections: OverlaySectionState[]): Room[] {
  const rooms = sections.flatMap((s): Room[] => {
    const ships = new Map<string, string[]>();
    for (const m of s.roster?.members ?? []) {
      if (!m.shipKey || m.status === 'offline' || m.userId === s.selfId) continue;
      const names = ships.get(m.shipKey) ?? [];
      if (m.crewRole === 'PILOT') names.unshift(m.name);
      else names.push(m.name);
      ships.set(m.shipKey, names);
    }
    if (!ships.size) return [];
    const query = s.source.scope === 'party' ? 'scope=party' : `scope=org&tag=${encodeURIComponent(s.source.id)}`;
    return [{ key: `${s.source.scope}:${s.source.id}`, path: `/starmap/people?${query}`, ships: [...ships].map(([key, names]) => ({ key, names })) }];
  });
  const party = rooms.filter((r) => r.path.endsWith('scope=party'));
  return [...party, ...rooms.filter((r) => !party.includes(r)).slice(0, MAX_ROOMS)];
}

const RANK: Partial<Record<Trip['stage'], number>> = { travelling: 0, arrived: 1, interrupted: 1, aligning: 2 };

/** The jump one person's entry tells, also the two ends the Telemetry page leaves out: lining up, and cut short. */
function tripFor(people: MapPersonShared[], name: string, now: number, before: Trip | undefined, sample: JumpSample | null): { trip: Trip | null; sample: JumpSample | null } {
  const found = personWhere(people, name, now, sample);
  if (found.where.trip) return { trip: found.where.trip, sample: found.sample };
  const hits = people.filter((p) => p.name?.toLowerCase() === name.toLowerCase());
  const t = hits.length === 1 && !hits[0].you ? hits[0].position?.trip : undefined;
  if (!t || now - Date.parse(t.updatedAt) > ALIGN_FRESH_MS) return { trip: null, sample: null };
  const stage = t.phase === 'planned' ? 'aligning' : t.phase === 'cancelled' && (before?.stage === 'travelling' || before?.stage === 'interrupted') ? 'interrupted' : null;
  if (!stage) return { trip: null, sample: null };
  return {
    trip: { stage, origin: null, target: named(t.to) ?? before?.target ?? null, charge: 1, progress: stage === 'interrupted' ? (before?.progress ?? null) : 0, eta: null, distance: stage === 'interrupted' ? (t.remainingM ?? null) : null, speed: null, joined: !!t.joined, since: Date.parse(t.updatedAt) },
    sample: null,
  };
}

export class OverlayTrips {
  #d: TripsDeps;
  #now: () => number;
  #rooms: Room[] = [];
  #timer: ReturnType<typeof setTimeout> | null = null;
  #asking = false;
  #trips = new Map<string, { trip: Trip; at: number }>();
  #samples = new Map<string, JumpSample | null>();
  #sent = '{}';
  /** Goes up when what was asked for no longer counts. */
  #run = 0;

  constructor(d: TripsDeps) {
    this.#d = d;
    this.#now = d.now ?? Date.now;
  }

  get trips(): Record<string, Trip> {
    return Object.fromEntries([...this.#trips].map(([k, v]) => [k, v.trip]));
  }

  /** What is on screen now; null or nobody to ask about = stop and forget. */
  watch(sections: OverlaySectionState[] | null): void {
    this.#rooms = sections ? roomsOf(sections) : [];
    const shown = new Set(this.#rooms.flatMap((r) => r.ships.map((s) => `${r.key}:${s.key}`)));
    // Somebody gone from the roster takes their jump with them at once.
    for (const key of [...this.#trips.keys()]) if (!shown.has(key)) this.#trips.delete(key);
    this.#publish();
    if (!this.#rooms.length) {
      this.#run++;
      if (this.#timer) clearTimeout(this.#timer);
      this.#timer = null;
      this.#samples.clear();
    } else if (!this.#timer && !this.#asking) void this.poll();
  }

  async poll(): Promise<void> {
    const run = this.#run;
    this.#asking = true;
    let wait = TRIPS_POLL_MS;
    for (const room of this.#rooms) {
      const r = await this.#d.get(room.path);
      if (run !== this.#run) break;
      const body = r?.body;
      const now = Date.parse(body?.generatedAt);
      if (r?.status === 200 && Array.isArray(body?.people) && Number.isFinite(now)) {
        for (const ship of room.ships) this.#take(`${room.key}:${ship.key}`, ship.names, body.people, now);
      } else if (r?.status === 401 || r?.status === 403) {
        for (const key of [...this.#trips.keys()]) if (key.startsWith(`${room.key}:`)) this.#trips.delete(key);
      } else {
        if (r?.status === 429) wait = BACKOFF_MS;
        for (const [key, v] of this.#trips) if (key.startsWith(`${room.key}:`) && this.#now() - v.at > JUMP_FRESH_MS) this.#trips.delete(key);
      }
    }
    this.#asking = false;
    if (run !== this.#run) {
      if (this.#rooms.length && !this.#timer) void this.poll();
      return;
    }
    this.#publish();
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.poll();
    }, wait);
    (this.#timer as { unref?: () => void }).unref?.();
  }

  #take(key: string, names: string[], people: MapPersonShared[], now: number): void {
    const before = this.#trips.get(key)?.trip;
    let best: Trip | null = null;
    for (const name of names) {
      const id = `${key}:${name}`;
      const { trip, sample } = tripFor(people, name, now, before, this.#samples.get(id) ?? null);
      this.#samples.set(id, sample);
      if (trip && (!best || (RANK[trip.stage] ?? 9) < (RANK[best.stage] ?? 9))) best = trip;
    }
    if (best) this.#trips.set(key, { trip: best, at: this.#now() });
    else this.#trips.delete(key);
  }

  #publish(): void {
    const trips = this.trips;
    const json = JSON.stringify(trips);
    if (json === this.#sent) return;
    this.#sent = json;
    this.#d.push(trips);
  }
}
