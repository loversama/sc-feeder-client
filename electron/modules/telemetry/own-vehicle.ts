/**
 * The game entity id of the vehicle the player is IN, from Game.log, for exact crew grouping on the server
 * (`vehicleEntityId` on submit_telemetry snapshots; the server hashes it and never passes it on).
 *
 * The game's telemetry no longer names the vehicle's entity (vehicle.state.name is "Origin 600i"). Game.log does, but
 * only some lines prove the player is in it. Checked on 8 real logs (19-20 Dec 2026): these named only vehicles whose
 * voice channel the player had joined at that moment, also as crew:
 *   [ItemNavigation][CL] ... | NOT AUTH | <CLASS>_<id>[<id>]| with <Failed to get starmap route data!>,
 *   <Player Requested Fuel to Quantum Target ...>, <Player Selected Quantum Target ...>, <Calculate Route>,
 *   <Local Route Guard - Server Reset Blocked>, <Quantum Drive Arrived ...>;
 *   <Vehicle Control Flow> ... ClearDriver: Local client node [..] releasing control token for '<CLASS>_<id>' [<id>].
 * Never <Local Route Guard - Server Rerouted>: it names vehicles nearby.
 *
 * The id is sent only while all of these hold, else nothing (a missing id is the worst case, never a wrong one):
 *  - the telemetry is in a vehicle of the same class as the line;
 *  - the line was written after the player boarded that vehicle (seen in the telemetry);
 *  - the seat the telemetry names has an id above the vehicle's and not further than SEAT_GAP_MAX (a sanity check:
 *    a vehicle's parts get ids just after its own).
 * Pure: lines and frames are fed in.
 */

/** Largest seat id minus vehicle id accepted. */
export const SEAT_GAP_MAX = 100_000;
/** Game.log time against the app's clock. */
const CLOCK_SLACK_MS = 5_000;

const NAV = /^<(\d{4}-\d{2}-\d{2}T[\d:.]+Z)> \[Notice\] <(?:Failed to get starmap route data!|Player Requested Fuel to Quantum Target[^>]*|Player Selected Quantum Target[^>]*|Calculate Route|Local Route Guard - Server Reset Blocked|Quantum Drive Arrived[^>]*)> \[ItemNavigation\]\[CL\]\[\d+\] \| NOT AUTH \| (?<cls>[A-Za-z0-9_]+?)_(?<id>\d{9,})\[\k<id>\]\|/;
const DRIVER = /^<(\d{4}-\d{2}-\d{2}T[\d:.]+Z)> \[Notice\] <Vehicle Control Flow> CVehicleMovementBase::ClearDriver: Local client node \[\d+\] releasing control token for '(?<cls>[A-Za-z0-9_]+?)_(?<id>\d{9,})' \[\k<id>\]/;

export type ProvenVehicle = { id: string; cls: string; at: number };

/** A line that proves the player is (or just was, as pilot) in this vehicle, or null. */
export function vehicleFromLogLine(line: string): ProvenVehicle | null {
  const m = NAV.exec(line) ?? DRIVER.exec(line);
  if (!m?.groups) return null;
  const at = Date.parse(m[1]);
  return Number.isFinite(at) ? { id: m.groups.id, cls: m.groups.cls, at } : null;
}

/** The seat's entity id from the telemetry's seat name (`ORIG_600i_SCItem_Seat_Pilot_<id>`). */
export const seatIdOf = (seatName: unknown): bigint | null => {
  const m = typeof seatName === 'string' ? /_(\d{9,})$/.exec(seatName.trim()) : null;
  return m ? BigInt(m[1]) : null;
};

export class OwnVehicle {
  #proven: ProvenVehicle | null = null;
  #cls = '';
  #boardedAt = 0;

  /** Every Game.log line (cheap: two anchored regexes). */
  noteLine(line: string): void {
    if (!line.includes('[ItemNavigation][CL]') && !line.includes('ClearDriver')) return;
    const v = vehicleFromLogLine(line);
    if (v) this.#proven = v;
  }

  /** Every telemetry frame: the vehicle class the player sits in ('' = none). */
  observe(now: number, vehicleClass: string): void {
    const cls = vehicleClass.trim().toLowerCase();
    if (cls !== this.#cls) {
      this.#cls = cls;
      this.#boardedAt = cls ? now : 0;
      this.#proven = null; // a new vehicle (or none): only lines from now on count
    }
  }

  /** The id to send now, or null. */
  id(vehicleClass: string, seatName: unknown): string | null {
    const p = this.#proven;
    const cls = vehicleClass.trim().toLowerCase();
    if (!p || !cls || cls !== this.#cls || p.cls.toLowerCase() !== cls) return null;
    if (p.at < this.#boardedAt - CLOCK_SLACK_MS) return null;
    const seat = seatIdOf(seatName);
    if (seat === null) return null;
    const gap = seat - BigInt(p.id);
    return gap > 0n && gap <= BigInt(SEAT_GAP_MAX) ? p.id : null;
  }

  reset(): void {
    this.#proven = null;
    this.#cls = '';
    this.#boardedAt = 0;
  }
}

export const ownVehicle = new OwnVehicle();
