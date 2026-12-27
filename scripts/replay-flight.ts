/**
 * How far the carried position was off, reading by reading, from a telemetry recording that holds `position` lines.
 * Runs the app's own LocationService over the recording. Prints distances and times only, never a coordinate.
 *
 *   npx esbuild scripts/replay-flight.ts --bundle --platform=node --format=esm --outfile=/tmp/replay.mjs
 *   node /tmp/replay.mjs <recording.log>
 */
import { readFileSync } from 'node:fs';
import { LocationService, POLL_MS } from '../electron/modules/location/location-service';
import { motionOf } from '../electron/modules/location/motion';
import { bodyById, spotOn, wrap180, rad } from '../shared/location/geo';

const lines = readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const flat = new Map<string, string>();
/** `a.b.c` = "v" back into nested objects. */
function sections(now: number) {
  const root: Record<string, any> = {};
  for (const [path, v] of flat) {
    const keys = path.replace(/\[(\d+)\]/g, '.$1').split('.');
    let o = root;
    for (const k of keys.slice(0, -1)) o = o[k] ??= {};
    o[keys.at(-1)!] = v;
  }
  return Object.entries(root).map(([name, value]) => ({ name, value, ageMs: now - seenAt }));
}
let seenAt = 0;
let now = Date.parse(lines[0].t);
let system: string | null = null;
const state = { sections };
const service = new LocationService({
  readClipboard: () => '', enabled: () => true, gameRunning: () => true, streaming: () => true,
  motion: (t) => motionOf(state, t, false), system: () => system, now: () => now,
});
const stretch = () => ({ flown: 0, turned: 0, climbed: 0, heading: null as number | null });
let s = stretch(), count = 0;
/** The last direction the point moved in: along and side are measured against it. */
let way = 0;
console.log('  # |     s | flown km | turns° | climb km | off m | along | side | height | said ±');
const run = (to: number) => {
  for (; now + POLL_MS <= to; ) {
    now += POLL_MS;
    seenAt = now; // the game sends all the time; the recording only holds what changed
    service.tick();
    way = service.carried?.course ?? way;
    const m = motionOf(state, now, false);
    if (!m?.aboard || m.landed) continue;
    s.flown += ((m.speed ?? 0) * POLL_MS) / 1000;
    s.climbed += (Math.abs(m.climb ?? 0) * POLL_MS) / 1000;
    if (m.heading !== null && s.heading !== null) s.turned += Math.abs(wrap180(m.heading - s.heading));
    s.heading = m.heading;
  }
};
for (const line of lines) {
  if (line.kind !== 'changes' && line.kind !== 'position') continue;
  run(Date.parse(line.kind === 'position' ? line.readAt : line.t));
  if (line.kind === 'changes') {
    if (line.full) flat.clear();
    for (const [p, [, v]] of Object.entries(line.changes as Record<string, [unknown, string | null]>)) v === null ? flat.delete(p) : flat.set(p, v);
    continue;
  }
  system = line.system || system;
  const at = Date.parse(line.readAt), p = { x: line.x, y: line.y, z: line.z };
  const c = service.carried;
  if (c && !c.ended && c.bodyId && c.bodyId === line.body) {
    const body = bodyById(c.bodyId)!, truth = spotOn(body, p, at);
    const north = rad(truth.lat - c.lat) * body.radius, east = rad(wrap180(truth.lon - c.lon)) * body.radius * Math.cos(rad(truth.lat));
    const up = truth.height - c.height, h = rad(way);
    const along = north * Math.cos(h) + east * Math.sin(h), side = east * Math.cos(h) - north * Math.sin(h);
    console.log([++count, Math.round((at - c.fixAt) / 1000), (s.flown / 1000).toFixed(1), Math.round(s.turned), (s.climbed / 1000).toFixed(1), Math.round(Math.hypot(north, east, up)), Math.round(along), Math.round(side), Math.round(up), Math.round(c.error)].map((v, i) => String(v).padStart([3, 5, 8, 6, 8, 5, 5, 5, 6, 6][i])).join(' | '));
  }
  service.take(p, at);
  s = stretch();
}
console.log(count ? `${count} stretches` : 'No stretch between two readings at a planet or moon in this recording.');
