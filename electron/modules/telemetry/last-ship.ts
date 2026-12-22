/**
 * Remembers the ship the player got out of: the last state the telemetry showed aboard.
 *
 * It is gone when another ship is boarded (that one takes its place), when the game is started again or the server
 * changes, and five minutes after the game reported it destroyed. It survives a restart of the app while the same
 * game session goes on: Game.log, read again, tells whether it still is.
 *
 * Electron-free: telemetry frames and log chunks are fed in.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DESTROYED_SHOWN_MS, type LastShip } from '../../../shared/telemetry/last-ship';

type Obj = Record<string, any>;
type Kept = { game: string; shard: string; vehicle: Obj; place: string; entity: string; seenAt: number; leftAt: number | null; destroyedAt: number | null };

/** Out this long before it counts as left: one frame without the ship is not getting out. */
const LEAVE_MS = 3_000;
/** While aboard the file is renewed this often. */
const SAVE_MS = 30_000;

const GAME = /^(?:<[^>]+> )?Log started on (.+?)\s*$/;
const SHARD = /<Join PU>.*?\bshard\[([^\]]+)\]/;
const ME = /<AccountLoginCharacterStatus_Character>.*?\bgeid (\d+)/;
const DESTROYED = /<Vehicle Destroyed> Vehicle '([^']+)' \[(\d+)\] class '([^']+)' \(owner player \[(\d+)\], driver \[(\d+)\]\) destroyed:.*?-> \[([2-9])\]/;

export class LastShipStore {
  #kept: Kept | null = null;
  #game = '';
  #shard = '';
  #me = '';
  #goneSince = 0;
  /** The telemetry has the player in a ship (or has only just stopped). */
  #aboard = false;
  #savedAt = 0;
  #rest = '';

  constructor(private readonly file: string | null) {
    try {
      const read = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
      // closed while aboard: it was left at some time after it was last seen
      if (read?.vehicle) this.#kept = read as Kept;
    } catch {
      // nothing kept
    }
  }

  /** New Game.log text of the current channel, from the start of the log after a restart. */
  noteLog(chunk: string): void {
    const lines = (this.#rest + chunk).split('\n');
    this.#rest = lines.pop() ?? '';
    for (const line of lines) {
      let m: RegExpExecArray | null;
      if (line.includes('Log started on') && (m = GAME.exec(line))) {
        this.#game = m[1];
        this.#shard = '';
      } else if (line.includes('<Join PU>') && (m = SHARD.exec(line))) this.#shard = m[1];
      else if (line.includes('<AccountLoginCharacterStatus_Character>') && (m = ME.exec(line))) this.#me = m[1];
      else if (line.includes('<Vehicle Destroyed>') && (m = DESTROYED.exec(line))) this.#destroyed(m, Date.parse(line.slice(1, line.indexOf('>'))));
    }
  }

  /**
   * One telemetry frame. `vehicle` = its vehicle section when the player sits in a ship, else undefined.
   * `entity` = the Game.log id of that ship when proven (own-vehicle.ts).
   */
  observe(now: number, vehicle: Obj | undefined, place: string, entity: string | null): void {
    const k = this.#kept;
    if (vehicle) {
      const boarded = !k || k.leftAt !== null || classOf(k.vehicle) !== classOf(vehicle);
      this.#goneSince = 0;
      this.#aboard = true;
      this.#kept = {
        game: this.#game, shard: this.#shard, vehicle, seenAt: now, leftAt: null, destroyedAt: null,
        place: place || (boarded ? '' : k.place),
        entity: entity ?? (boarded ? '' : k.entity),
      };
      if (boarded || now - this.#savedAt >= SAVE_MS) this.#save(now);
    } else if (k && k.leftAt === null) {
      this.#goneSince ||= now;
      if (now - this.#goneSince < LEAVE_MS) return;
      k.leftAt = this.#goneSince;
      this.#goneSince = 0;
      this.#aboard = false;
      if (place) k.place = place;
      this.#save(now);
    }
  }

  /** What to show on the page: nothing while aboard. */
  view(now: number): LastShip | null {
    const k = this.#kept;
    if (!k || this.#aboard) return null;
    if (k.game !== this.#game || k.shard !== this.#shard) return null;
    if (k.destroyedAt !== null && now - k.destroyedAt >= DESTROYED_SHOWN_MS) return null;
    return { vehicle: k.vehicle, place: k.place, leftAt: k.leftAt ?? k.seenAt, destroyedAt: k.destroyedAt };
  }

  #destroyed([, , id, cls, owner, driver]: RegExpExecArray, at: number): void {
    const k = this.#kept;
    if (!k || k.destroyedAt !== null || !Number.isFinite(at) || at < k.seenAt - 60_000) return;
    // the same ship: by its id, or (without one) a ship of that class that is the player's own or was flown by them
    const same = k.entity ? id === k.entity : classOf(k.vehicle) === cls.toLowerCase() && !!this.#me && (owner === this.#me || driver === this.#me);
    if (!same) return;
    k.destroyedAt = at;
    this.#save(at);
  }

  #save(now: number): void {
    this.#savedAt = now;
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.#kept));
    } catch {
      // not kept over a restart; the page still has it
    }
  }
}

/** The class without the entity id the game may append. */
function classOf(vehicle: Obj): string {
  return String(vehicle.class_name || vehicle.name || '').replace(/_\d{6,}$/, '').toLowerCase();
}
