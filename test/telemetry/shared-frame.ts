/**
 * What a sharing player's app uploads, made by the app's own code from the recorded session: the shape every board
 * row's `snapshot` has (the ship is under `vehicle.state`). Use this instead of writing a snapshot by hand.
 */
import { TelemetryState } from '../../electron/modules/telemetry/telemetry-state';
import { expandSession, type SessionFixture } from '../../shared/telemetry/replay';
import session from './fixtures/session.json';

let made: string | null = null;

/** A fresh copy each time, taken in flight. */
export function sharedSnapshot(): Record<string, any> {
  if (!made) {
    const state = new TelemetryState();
    let at = 0;
    for (const f of expandSession(session as unknown as SessionFixture)) {
      if (f.t > 500_000) break;
      state.applyFrame(f.frame as Record<string, unknown>, (at = f.t));
    }
    made = JSON.stringify(state.buildSharedSnapshot({}, at));
  }
  return JSON.parse(made);
}
