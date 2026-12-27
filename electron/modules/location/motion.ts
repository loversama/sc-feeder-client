/** The telemetry sections, as the little the position needs. No Electron import. */
import type { Motion } from '../../../shared/location/carry';
import { MAX_FLYING_SPEED } from '../../../shared/location/carry';
import { num, obj, type Obj } from '../telemetry/telemetry-state';

type Sections = {
  sections(now?: number): Array<{ name: string; value: Obj; ageMs: number }>;
};
/** The game drops out for a few seconds now and then: the last frame still counts this long, so nothing flickers. */
const HOLD_MS = 5000;
const truthy = (x: unknown) => x === true || x === 'true';

/** The game's "no reading" is FLT_MAX. */
const read = (x: unknown) => (x !== undefined && x !== null && Math.abs(num(x)) < 1e9 ? num(x) : null);

export function motionOf(state: Sections, now: number, jumping: boolean): Motion | null {
  // by the clock on the wall: the state keeps sections through a silence, the compass says "Position lost"
  const last = (name: string) => state.sections(now).find((s) => s.name === name && s.ageMs < HOLD_MS)?.value;
  const vehicle = last('vehicle');
  if (!last('actor') && !vehicle) return null;
  const flight = obj(obj(vehicle?.state).flight);
  const ins = obj(flight.instruments);
  const aboard = !!flight.instruments;
  // Inside a section the game leaves a zero out, so a missing speed is 0. A missing heading is "no compass here".
  const speed = aboard ? num(ins.speed) : null;
  const coupled = obj(obj(flight.settings).ifcs_coupled);
  return {
    coupled: truthy(coupled.active),
    aboard,
    heading: read(ins.heading),
    speed,
    climb: aboard ? num(ins.vertical_speed_indicator) : null,
    altitude: read(ins.altitude),
    landed: truthy(obj(flight.state).is_landed),
    quantum: jumping || (speed ?? 0) > MAX_FLYING_SPEED,
  };
}
