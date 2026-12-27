/** The telemetry sections, as the little the position needs. No Electron import. */
import type { Motion } from '../../../shared/location/carry';
import { MAX_FLYING_SPEED } from '../../../shared/location/carry';
import { num, obj, type Obj } from '../telemetry/telemetry-state';

type Sections = { section(name: string, now?: number): Obj | undefined };
const truthy = (x: unknown) => x === true || x === 'true';

/** The game's "no reading" is FLT_MAX. */
const read = (x: unknown) => (x !== undefined && x !== null && Math.abs(num(x)) < 1e9 ? num(x) : null);

export function motionOf(state: Sections, now: number, jumping: boolean): Motion | null {
  if (!state.section('actor', now) && !state.section('vehicle', now)) return null;
  const flight = obj(obj(state.section('vehicle', now)?.state).flight);
  const ins = obj(flight.instruments);
  const aboard = !!flight.instruments;
  // Inside a section the game leaves a zero out, so a missing speed is 0. A missing heading is "no compass here".
  const speed = aboard ? num(ins.speed) : null;
  return {
    aboard,
    heading: read(ins.heading),
    speed,
    climb: aboard ? num(ins.vertical_speed_indicator) : null,
    altitude: read(ins.altitude),
    landed: truthy(obj(flight.state).is_landed),
    quantum: jumping || (speed ?? 0) > MAX_FLYING_SPEED,
  };
}
