/**
 * The voice channel of the ship the player sits in, from Game.log, for crew grouping on the server (`vehicleChannel`
 * on submit_telemetry snapshots). Two players in one ship's channel, both seated in a ship of that name, are crew.
 *
 * Boarding a ship writes: Added notification "You have joined channel '<ship name> : <owner>'. The game lets a player
 * be in several channels, and walking off does not always end one, so a channel alone does not prove anybody is
 * aboard: it is sent only while the player is seated in a ship of exactly that name, and only when a single joined
 * channel fits (your own 600i and a friend's, both joined: neither is sent).
 *
 * It names another player: it goes to the server beside the snapshot, which hashes it at once. It is never logged here.
 * Fed with the Game.log being played only (log-watcher), never with the old logs the app imports.
 */
const EVENT = /^<[^>]+> \[Notice\] <SHUDEvent_OnNotification> Added notification "You have (joined|left)(?: the)? channel '(.+ : [^':]+)'/;
/** The player enters a server or goes back to the menu: the channels of before are gone. */
const NEW_SERVER = /^<[^>]+> (?:\[Notice\] <Join PU>|Requesting game mode )/;

export class ShipChannel {
  #joined = new Set<string>();
  #known = false;
  #rest = '';

  /** A Game.log is read from its start (app start, new log, rescan). */
  begin(): void {
    this.#joined.clear();
    this.#known = true;
    this.#rest = '';
  }

  /** New Game.log content, in any pieces. */
  noteChunk(chunk: string): void {
    const text = this.#rest + chunk;
    const end = text.lastIndexOf('\n') + 1;
    this.#rest = text.slice(end);
    for (const line of text.slice(0, end).split('\n')) {
      if (!line.includes("channel '") && !line.includes('Join PU') && !line.includes('Requesting game mode')) continue;
      const m = EVENT.exec(line);
      if (m) m[1] === 'joined' ? this.#joined.add(m[2]) : this.#joined.delete(m[2]);
      else if (NEW_SERVER.test(line)) this.#joined.clear();
    }
  }

  /** What to send for this ship and seat: the channel, '' = there is none that fits, undefined = nothing to say. */
  channel(shipName: unknown, seatName: unknown): string | undefined {
    if (!this.#known || typeof shipName !== 'string' || !shipName || typeof seatName !== 'string' || !seatName) return undefined;
    const fits = [...this.#joined].filter((c) => c.slice(0, c.lastIndexOf(' : ')) === shipName);
    return fits.length === 1 ? fits[0] : '';
  }

  reset(): void {
    this.begin();
    this.#known = false;
  }
}

export const shipChannel = new ShipChannel();
