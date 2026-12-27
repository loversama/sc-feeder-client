/** The telemetry sections, as the little the position needs. No Electron import. */
import type { Motion } from '../../../shared/location/carry';
import { MAX_FLYING_SPEED } from '../../../shared/location/carry';
import { FROZEN_SPEED, headingToTrust } from '../../../shared/location/heading';
import type { ShipSample } from '../../../shared/location/good-moment';
import { num, obj, type Obj } from '../telemetry/telemetry-state';

type Sections = {
  sections(now?: number): Array<{ name: string; value: Obj; ageMs: number }>;
};
/** The game drops out for a few seconds now and then: the last frame still counts this long, so nothing flickers. */
const HOLD_MS = 5000;
const truthy = (x: unknown) => x === true || x === 'true';

/** The game's "no reading" is FLT_MAX. */
const read = (x: unknown) => (x !== undefined && x !== null && Math.abs(num(x)) < 1e9 ? num(x) : null);

/** Since when each telemetry state has sent the very same heading in flight. */
const same = new WeakMap<Sections, { value: number; since: number }>();

function sameFor(state: Sections, heading: number | null, speed: number, now: number): number {
  if (heading === null || speed <= FROZEN_SPEED) {
    same.delete(state);
    return 0;
  }
  const seen = same.get(state);
  if (seen?.value === heading) return now - seen.since;
  same.set(state, { value: heading, since: now });
  return 0;
}

/** What steering would change, for shared/location/good-moment.ts; undefined out of a ship. */
export function shipSample(state: Sections, now: number): ShipSample | undefined {
  const section = state.sections(now).find((s) => s.name === 'vehicle' && s.ageMs < 1000);
  const flight = obj(obj(section?.value.state).flight);
  if (!flight.instruments) return undefined;
  const ins = obj(flight.instruments);
  return {
    heading: read(ins.heading),
    speed: num(ins.speed),
    climb: num(ins.vertical_speed_indicator),
    radar: read(ins.radar_altitude),
    gear: String(obj(flight.state).gear ?? ''),
    landed: truthy(obj(flight.state).is_landed),
  };
}

export function motionOf(state: Sections, now: number, jumping: boolean): Motion | null {
  // by the clock on the wall: the state keeps sections through a silence, the compass says "Position lost"
  const sections = state.sections(now);
  const last = (name: string) => sections.find((s) => s.name === name && s.ageMs < HOLD_MS)?.value;
  const vehicle = last('vehicle');
  if (!last('actor') && !vehicle) return null;
  const flight = obj(obj(vehicle?.state).flight);
  const ins = obj(flight.instruments);
  const aboard = !!flight.instruments;
  // Inside a section the game leaves a zero out, so a missing speed is 0. A missing heading is "no compass here".
  const speed = aboard ? num(ins.speed) : null;
  // Sent and empty = switched off (decoupled); not sent at all = not known.
  const coupled = obj(flight.settings).ifcs_coupled;
  const quantum = jumping || (speed ?? 0) > MAX_FLYING_SPEED;
  return {
    ...(coupled === undefined ? {} : { coupled: truthy(obj(coupled).active) }),
    aboard,
    // only a heading that can be believed: everything that steers by it gets this one
    heading: headingToTrust({
      heading: read(ins.heading), altitude: read(ins.altitude), radarAltitude: read(ins.radar_altitude), quantum,
      ageMs: sections.find((s) => s.name === 'vehicle')?.ageMs ?? Infinity, sameMs: sameFor(state, read(ins.heading), speed ?? 0, now),
    }),
    speed,
    climb: aboard ? num(ins.vertical_speed_indicator) : null,
    altitude: read(ins.altitude),
    landed: truthy(obj(flight.state).is_landed),
    above: read(ins.radar_altitude),
    quantum,
  };
}
