/**
 * "Medical Bed: The bed has restored your health and reset your BDL..." is one of the game's tutorial hints
 * (Hints_ActorStatusMedBedEnter), not a report that this player was healed. It names nobody, it also appears when
 * another player gets into a bed nearby, and it is shown a second time about 122 s later.
 *
 * Same rule as the server (log-processor/medical-bed.ts, server #137 + #138):
 *  - a line up to HINT_REPEAT_MS after the last first showing is that hint's repeat, never an event;
 *  - it is the player's own visit only when their own health (local game telemetry) is seen to go up: below full in
 *    the minute before the line, full within 20 s after it. No reading in that minute = no event.
 *
 * Pure: the samples come from telemetry-service.ts (`ownHealth`), timers are injected.
 */

/** The second showing of one hint: 117 to 125 s after the first. */
export const HINT_REPEAT_MS = 130_000;
export const HEALTH_BEFORE_MS = 60_000;
export const HEALTH_AFTER_MS = 20_000;
/** The game's log clock against the app's. */
const CLOCK_MS = 2_000;
/** Decided this long after the 20 s are up, for a late frame. */
const DECIDE_MARGIN_MS = 3_000;
const FULL = 99;

export interface HealthSample { at: number; health: number }

/** Did the player's own health go up to full around `at`? (The server's healedAt.) */
export function healedAt(samples: readonly HealthSample[], at: number): 'yes' | 'no' | 'wait' | 'unknown' {
  const before = samples.filter((s) => s.at >= at - HEALTH_BEFORE_MS && s.at <= at - CLOCK_MS).reduce<HealthSample | null>((a, b) => (a && a.at > b.at ? a : b), null);
  if (!before) return 'unknown';
  if (before.health >= FULL) return 'no';
  const after = samples.filter((s) => s.at > before.at);
  if (after.some((s) => s.at <= at + HEALTH_AFTER_MS && s.health >= FULL)) return 'yes';
  return after.some((s) => s.at > at + HEALTH_AFTER_MS) ? 'no' : 'wait';
}

/** The player's own health from the local game telemetry, a few minutes of it. */
export class OwnHealth {
  #samples: HealthSample[] = [];
  /** Kept this long: the oldest line still being decided needs a minute before it. */
  static readonly KEEP_MS = 5 * 60_000;

  record(at: number, health: number | null): void {
    if (health === null || !Number.isFinite(health)) return;
    const last = this.#samples[this.#samples.length - 1];
    if (last && last.health === health && at - last.at < 1000) return; // frames come many times a second
    this.#samples.push({ at, health });
    const cut = at - OwnHealth.KEEP_MS;
    while (this.#samples.length && this.#samples[0].at < cut) this.#samples.shift();
  }

  samples(): readonly HealthSample[] {
    return this.#samples;
  }

  clear(): void {
    this.#samples = [];
  }
}

export const ownHealth = new OwnHealth();

/**
 * Resolves true when the line at `at` was the player's own medical bed visit. Waits (at most ~23 s past the line)
 * when health was below full before it and the rise has not been seen yet.
 */
export function medicalBedIsTheirs(
  at: number,
  deps: { samples: () => readonly HealthSample[]; now?: () => number; setTimer?: (fn: () => void, ms: number) => unknown } = { samples: () => ownHealth.samples() },
): Promise<boolean> {
  const first = healedAt(deps.samples(), at);
  if (first !== 'wait') return Promise.resolve(first === 'yes');
  const now = (deps.now ?? Date.now)();
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms).unref?.());
  return new Promise((done) => {
    setTimer(() => done(healedAt(deps.samples(), at) === 'yes'), Math.max(0, at + HEALTH_AFTER_MS + DECIDE_MARGIN_MS - now));
  });
}
