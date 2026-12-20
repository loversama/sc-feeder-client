/**
 * Which ship the player sat in at a given moment, from telemetry's vehicle_entered / vehicle_exited.
 * Game.log rows say "Unknown" for the ship in 5.0; the parser reads the log a little behind real time and
 * re-reads it on start-up, so the ship is looked up by the row's own time, never taken as "the current one".
 *
 * STAYS ON THIS PC: it only fills the playerShip of the player's own local feed rows, which are never
 * uploaded. Pure (no Electron), tested with plain Node.
 */
export type ShipSpan = { className: string; from: number; to: number | null };

/** Spans kept (a long evening boards a few dozen ships). */
const MAX_SPANS = 50;
/** The log line can be dated a moment before telemetry noticed the boarding. */
const EARLY_MS = 5_000;

export class ShipHistory {
  #spans: ShipSpan[] = [];

  /** Telemetry says the player boarded `className` (switching ships closes the previous span). */
  entered(className: string, at: number): void {
    if (!className) return;
    this.exited(at);
    this.#spans.push({ className, from: at, to: null });
    if (this.#spans.length > MAX_SPANS) this.#spans.splice(0, this.#spans.length - MAX_SPANS);
  }

  exited(at: number): void {
    const open = this.#spans[this.#spans.length - 1];
    if (open && open.to === null) open.to = at;
  }

  /** The ship at `at` (ms), or undefined: on foot, before the history, or nothing known. */
  at(at: number): string | undefined {
    if (!Number.isFinite(at)) return undefined;
    const inside = (s: ShipSpan, early: number) => at >= s.from - early && (s.to === null || at <= s.to);
    // A span that holds the moment wins; only then may a log line dated just before a boarding count for it.
    for (let i = this.#spans.length - 1; i >= 0; i--) if (inside(this.#spans[i], 0)) return this.#spans[i].className;
    for (let i = this.#spans.length - 1; i >= 0; i--) if (inside(this.#spans[i], EARLY_MS)) return this.#spans[i].className;
    return undefined;
  }

  clear(): void {
    this.#spans = [];
  }
}
