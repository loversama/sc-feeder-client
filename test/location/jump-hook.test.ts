import test from 'node:test';
import assert from 'node:assert/strict';
import { LocationService } from '../../electron/modules/location/location-service';
import { AfterJump } from '../../shared/location/after-jump';
import { bodyById, groundDistance, pointOf, step } from '../../shared/location/geo';
import type { JumpReading } from '../../shared/location/jump-target';

const R = bodyById('nyx-i')!.radius;
function service() {
  const c = { now: 1_800_000_000_000, enabled: true, running: true, places: [] as string[], system: 'nyx' as string | null, offs: [] as number[] };
  const s = new LocationService({ readClipboard: () => '', enabled: () => c.enabled, places: () => c.places, gameRunning: () => c.running, streaming: () => true, motion: () => null, system: () => c.system, now: () => c.now, onEstimate: (r) => c.offs.push(r.off) });
  return { s, c };
}
const spot = { bodyId: 'nyx-i', lat: 10, lon: 20, height: 100, error: 20_000 };

test('the worked-out end of a jump shows on the maps only, and a reading replaces it', () => {
  const { s, c } = service();
  s.estimate({ spot, kind: 'target', near: ['Test'] }, c.now);
  const on = s.onMap()!;
  assert.equal(on.kind, 'target');
  assert.equal(on.position.estimate, true);
  assert.equal(on.position.lat, 10);
  assert.equal(s.position(), null, 'no real position: nothing for the route or the asking');
  assert.equal(s.shown(), null);
  assert.equal(s.carried, null);
  s.take(on.point, (c.now += 1000));
  assert.equal(s.onMap()!.kind, undefined);
  assert.equal(s.shown()!.lat, s.position()!.lat, 'no slide from the estimate');
  assert.equal(c.offs.length, 1, 'how far off it was, as a number');
  s.forget();
  assert.equal(s.onMap(), null);
});

test('without a real position the last one stays, with its time, until the body is left', () => {
  const { s, c } = service();
  s.tick();
  s.take(pointOf(bodyById('nyx-i')!, spot, c.now), c.now);
  s.tick();
  const seen = c.now;
  c.now += 60_000; // nothing from telemetry: the carried position is not shown any more
  s.tick();
  assert.equal(s.position(), null);
  assert.equal(s.onMap()!.kind, 'last');
  assert.equal(s.onMap()!.position.fixAt, seen, 'its age');
  c.system = 'pyro';
  s.tick();
  assert.equal(s.onMap(), null, 'another system');
});

const reading = (stage: string, more: Partial<JumpReading> = {}): JumpReading => ({ now: 0, stage, distance: null, progress: null, heading: null, position: null, ...more });
const start = { bodyId: 'nyx-i', lat: 10, lon: 20, height: 100, error: 100 };

test('after a jump nothing names: the spot from start, heading and length', () => {
  const a = new AfterJump();
  a.step(reading('idle', { position: start }), null, null);
  a.step(reading('travelling', { distance: 500_000, progress: 0, heading: 90 }), null, null);
  const out = a.step(reading('arrived'), null, null);
  assert.ok(out && out !== 'left' && out.kind === 'worked-out');
  const want = step(start, 90, (500_000 * R) / (R + 75_000), R);
  assert.ok(groundDistance(out.spot, want, R) < 1000);
  assert.equal(out.spot.error, 40_100);
});

test('no heading: the last position stays; a jump further than the body reaches drops it; a named target wins', () => {
  const a = new AfterJump();
  a.step(reading('idle', { position: start }), null, null);
  a.step(reading('travelling'), null, null);
  assert.equal(a.step(reading('arrived'), null, null), null);
  assert.equal(a.step(reading('travelling', { distance: 30_000_000, progress: 0, heading: 1 }), null, null), 'left');
  a.step(reading('idle'), null, null);
  a.step(reading('travelling'), null, null);
  const out = a.step(reading('arrived'), { names: ['Test', 'Other'], marker: false, near: false, bodyId: 'nyx-i', spot: { lat: 1, lon: 2, height: 3, error: 4 } }, null);
  assert.ok(out && out !== 'left' && out.kind === 'fork');
});

/** A real position on Nyx I, then nothing from telemetry: what is left is 'last'. */
function withLast(places: string[] = []) {
  const { s, c } = service();
  c.places = places;
  s.tick();
  s.take(pointOf(bodyById('nyx-i')!, spot, c.now), c.now);
  s.tick();
  c.now += 60_000;
  s.tick();
  assert.equal(s.onMap()!.kind, 'last');
  return { s, c };
}

test('a death that ends elsewhere, or another server: neither the last position nor the carried one stays', () => {
  const { s, c } = withLast();
  s.elsewhere();
  s.tick();
  assert.equal(s.onMap(), null);
  s.estimate({ spot, kind: 'target' }, c.now);
  s.elsewhere();
  assert.equal(s.onMap(), null, 'an estimate too');
});

test('a restart of the game keeps nothing', () => {
  const { s, c } = withLast();
  c.running = false;
  s.tick();
  c.running = true;
  s.tick();
  assert.equal(s.onMap(), null);
});

test('a place the game names since, that does not fit, wins over the last position', () => {
  for (const [then, now, stays] of [
    [['Nyx', 'Nyx I'], ['Nyx', 'Nyx I', 'Somewhere'], true],
    [['Nyx', 'Outpost A'], ['Nyx'], true],
    [['Nyx', 'Outpost A'], ['Nyx', 'Station B'], false],
    [['Nyx', 'Nyx I'], ['Nyx', 'Nyx II'], false],
    [[], ['Nyx', 'Station B'], false],
  ] as Array<[string[], string[], boolean]>) {
    const { s, c } = withLast(then);
    c.places = now;
    s.tick();
    assert.equal(s.onMap()?.kind === 'last', stays, `${then} -> ${now}`);
  }
});

test('a compass read late in the jump is not the course at the start', () => {
  const a = new AfterJump();
  a.step(reading('idle', { position: start }), null, null);
  a.step(reading('travelling', { distance: 250_000, progress: 0.5, heading: 90 }), null, null);
  assert.equal(a.step(reading('arrived'), null, null), null, 'the last position stays');
  a.step(reading('idle', { position: start }), null, null);
  a.step(reading('travelling', { distance: 450_000, progress: 0.1, heading: 90 }), null, null);
  a.step(reading('travelling', { distance: 100_000, progress: 0.8, heading: 120 }), null, null);
  const out = a.step(reading('arrived'), null, null);
  assert.ok(out && out !== 'left');
  assert.ok(groundDistance(out.spot, step(start, 90, (500_000 * R) / (R + 75_000), R), R) < 1000);
  a.reset();
  a.step(reading('travelling', { distance: 500_000, progress: 0, heading: 90 }), null, null);
  assert.equal(a.step(reading('arrived'), null, null), null, 'nothing seen before a reset counts');
});
