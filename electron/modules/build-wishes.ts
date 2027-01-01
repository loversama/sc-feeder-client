/**
 * What the build order goes by, gathered from what the app has anyway: the player's own kit, where they are and jump
 * to, and what answers to the app's own requests say about party and others. Nothing is asked for this, nothing of it
 * is sent anywhere. Building waits while the game runs, so party and others are remembered for a day, as piece and
 * place names only.
 */
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getPlace, placePath, resolvePlace } from '../../shared/places';
import { nothingKnown, type Situation } from '../../shared/local3d-order';
import { pieceOf } from './gear-build';
import { isAdminList } from './telemetry/page-api';

/** Forgotten after this long. */
export const KEPT_MS = 24 * 3_600_000;
/** The file is written for a new piece or place at most this often, and for nothing but newer times far less. */
export const WRITE_MS = 60_000;
export const REFRESH_MS = 30 * 60_000;
/** A change is passed on at most this often; a change of the player's own gear at once. */
export const SETTLE_MS = 3000;
const MAX_KEPT = 400;

type Times = Record<string, number>;
type Group = { gear: Times; places: Times };
type Kept = { party: Group; others: Group; here: string[]; to: string[]; system: string };

/** A place with everything it lies in: a spot inside a station counts for the station. */
export function placeIds(raw: unknown): string[] {
  const ref = raw && typeof raw === 'object' ? (raw as { id?: unknown; name?: unknown }) : { id: raw };
  const place = (resolvePlace(ref.id) ?? resolvePlace(ref.name))?.place;
  return place ? placePath(place).map((p) => p.id) : [];
}

const CLASS = /^[a-z0-9]+(_[a-z0-9]+)+$/;

/** The piece keys of another person's `gear`, on their body; what is carried is one mesh for both. */
export function gearKeys(gear: unknown): string[] {
  if (!gear || typeof gear !== 'object') return [];
  const body = (gear as { body?: unknown }).body === 'f' ? 'f' : 'm';
  const found = new Set<string>();
  const take = (v: unknown, depth: number): void => {
    if (typeof v === 'string') {
      const cls = v.toLowerCase();
      if (cls.length <= 100 && CLASS.test(cls)) found.add(`${cls}.${pieceOf(cls, body).body}`);
    } else if (v && typeof v === 'object' && depth < 4) for (const inner of Object.values(v)) take(inner, depth + 1);
  };
  take(gear, 0);
  return [...found];
}

export function buildWishes(d: {
  file: string;
  own: () => string[];
  /** Where the player is and what they jump to, as far as this PC knows. */
  where: () => { here: unknown; to: unknown };
  now?: () => number;
  /** The order may have changed. */
  changed?: () => void;
}) {
  const now = d.now ?? Date.now;
  const empty = (): Kept => ({ party: { gear: {}, places: {} }, others: { gear: {}, places: {} }, here: [], to: [], system: 'stanton' });
  let kept = empty();
  try {
    kept = { ...kept, ...(JSON.parse(readFileSync(d.file, 'utf8')) as Kept) };
  } catch {
    // none yet
  }
  let made: { at: number; own: string; situation: Situation } | null = null;
  let version = 0;
  let writing: Promise<void> = Promise.resolve();
  // what the file holds, leaving out the times
  const names = () => JSON.stringify([kept.system, kept.here, ...[kept.party, kept.others].flatMap((g) => [Object.keys(g.gear).sort(), Object.keys(g.places).sort()])]);
  let written = names();
  let writtenAt = -Infinity;
  let later: ReturnType<typeof setTimeout> | undefined;
  function write(): void {
    clearTimeout(later);
    later = undefined;
    written = names();
    writtenAt = now();
    // where a jump was going says nothing after a restart
    const text = JSON.stringify({ ...kept, to: [] });
    writing = writing.then(async () => {
      await fs.mkdir(path.dirname(d.file), { recursive: true });
      await fs.writeFile(`${d.file}.tmp`, text);
      await fs.rename(`${d.file}.tmp`, d.file);
    }).catch(() => undefined);
  }
  function save(): void {
    const differs = names() !== written;
    const wait = writtenAt + (differs ? WRITE_MS : REFRESH_MS) - now();
    if (wait <= 0) return write();
    if (differs && !later) {
      later = setTimeout(write, wait);
      later.unref?.();
    }
  }

  const fresh = (times: Times): Times =>
    Object.fromEntries(Object.entries(times).filter(([, at]) => now() - at < KEPT_MS).sort((a, b) => b[1] - a[1]).slice(0, MAX_KEPT));
  const note = (times: Times, names: string[]) => names.forEach((n) => (times[n] = now()));

  function look(): void {
    const { here, to } = d.where();
    const at = placeIds(here);
    const jump = placeIds(to);
    let differs = false;
    if (at.length && at.join() !== kept.here.join()) {
      kept.here = at;
      kept.system = getPlace(at[at.length - 1])?.system ?? kept.system;
      differs = true;
    }
    // a jump that ended is no longer a wish: where it went is then "here"
    if (jump.join() !== kept.to.join()) {
      kept.to = jump;
      differs = true;
    }
    if (differs) void save();
  }

  return {
    /** An answer to one of the app's own requests. */
    answer(route: string, data: unknown): void {
      // everybody's places are not this player's to remember (page-api.ts does not pass them on either)
      if (isAdminList(route)) return;
      const url = new URL(route, 'http://app');
      const body = data as { players?: unknown; people?: unknown };
      const party = url.pathname === '/telemetry/board/party' || url.searchParams.get('scope') === 'party';
      const group = party ? kept.party : kept.others;
      if (url.pathname.startsWith('/telemetry/board/') && Array.isArray(body?.players)) {
        note(group.gear, body.players.flatMap((p: { gear?: unknown }) => gearKeys(p?.gear)));
      } else if (url.pathname === '/starmap/people' && Array.isArray(body?.people)) {
        for (const p of body.people as Array<{ you?: boolean; position?: { place?: unknown; trip?: { to?: unknown } } }>) {
          if (!p?.you) note(group.places, [...placeIds(p?.position?.place), ...placeIds(p?.position?.trip?.to)]);
        }
      } else return;
      group.gear = fresh(group.gear);
      group.places = fresh(group.places);
      void save();
    },
    /** What is known now. Looked at again after `SETTLE_MS`, or at once when the player's own gear changed. */
    situation(): Situation {
      const own = d.own().map((c) => c.toLowerCase());
      const signature = [...own].sort().join();
      if (made && made.own === signature && now() - made.at < SETTLE_MS) return made.situation;
      look();
      const seen = (g: Group) => ({ gear: new Set(Object.keys(fresh(g.gear))), places: new Set(Object.keys(fresh(g.places))) });
      const next: Situation = { ...nothingKnown(), own: new Set(own), here: new Set(kept.here), to: new Set(kept.to), party: seen(kept.party), others: seen(kept.others), system: kept.system };
      const same = made && JSON.stringify(made.situation, asList) === JSON.stringify(next, asList);
      made = { at: now(), own: signature, situation: same ? made!.situation : next };
      if (!same) {
        version++;
        d.changed?.();
      }
      return made.situation;
    },
    /** Put up by one whenever the situation differs. */
    version(): number {
      this.situation();
      return version;
    },
    /** Writes what waits (the app is quitting). */
    flush(): Promise<void> {
      if (later || names() !== written) write();
      return writing;
    },
  };
}

const asList = (_key: string, value: unknown) => (value instanceof Set ? [...value].sort() : value);

export type BuildWishes = ReturnType<typeof buildWishes>;
