import { test } from 'node:test';
import assert from 'node:assert/strict';
import { momentOf, MAX_DEATH_ERROR, MAX_MARK_ERROR, type Moment, type MomentFacts } from '../../shared/location/moments';
import { AWAY_MS, ShipWatch, type Mark } from '../../shared/location/ship-moments';
import { MomentWatch } from '../../electron/modules/location/moment-watch';
import type { LivePosition } from '../../shared/location/carry';

const now = Date.parse('2026-12-27T16:00:05.000Z');
const at = '2026-12-27T16:00:00.000Z';
const position: LivePosition = { system: 'stanton', bodyId: 'daymar', bodyName: 'Daymar', lat: 10.12345678, lon: -20, height: 12.4, estimate: true, error: 130.4, fixAt: 0, near: null };
const facts: MomentFacts = { now, position, point: null, site: null, system: 'stanton' };
const site = { id: 'somewhere', body: { id: 'daymar', system: 'stanton' } };

test('a death and a ship left are marked with coordinates where the spot is known', () => {
  assert.deepEqual(momentOf({ type: 'player_dead', at }, facts), { kind: 'death', age: 5000, spot: { system: 'stanton', body: 'daymar', lat: 10.123457, lon: -20 }, error: 130 });
  assert.equal(momentOf({ type: 'vehicle_exited', at, vehicle: { className: 'DRAK_Cutter' } }, facts)!.ship, 'DRAK_Cutter');
  const open = momentOf({ type: 'player_dead', at }, { ...facts, position: { ...position, bodyId: null }, point: { x: 1.4, y: 2, z: 3 } })!;
  assert.deepEqual(open.spot, { system: 'stanton', space: { x: 1, y: 2, z: 3 } });
  assert.deepEqual(momentOf({ type: 'vehicle_entered', at }, facts), { kind: 'ship', age: 5000, gone: true });
});

test('a loose or missing position is never given as fact: the named place, else only the system', () => {
  const loose = { ...facts, position: { ...position, error: MAX_DEATH_ERROR + 1 } };
  // a ship is pinned only within 500 m, a death within 5 km
  const rough = { ...facts, position: { ...position, error: MAX_MARK_ERROR + 1 } };
  assert.equal(momentOf({ type: 'vehicle_exited', at }, rough)!.error, undefined);
  assert.equal(momentOf({ type: 'player_dead', at }, rough)!.error, MAX_MARK_ERROR + 1);
  assert.deepEqual(momentOf({ type: 'player_dead', at }, { ...loose, site }), { kind: 'death', age: 5000, spot: { system: 'stanton', body: 'daymar', place: 'somewhere' } });
  assert.deepEqual(momentOf({ type: 'player_dead', at }, loose)!.spot, { system: 'stanton', body: 'daymar' });
  assert.deepEqual(momentOf({ type: 'player_dead', at }, { ...facts, position: null })!.spot, { system: 'stanton' });
  assert.equal(momentOf({ type: 'player_dead', at }, { ...facts, position: null, system: null }), null);
  assert.equal(momentOf({ type: 'player_downed', at }, facts), null);
});

const seat = (standing: boolean, ship = 'DRAK_Cutter') => {
  const w = new ShipWatch();
  w.seated(ship, standing, facts);
  return w;
};

test('a ship is marked once it stood and the player stayed off the seat for a minute', () => {
  const w = seat(true);
  w.left(now);
  assert.equal(w.tick(now + AWAY_MS - 1), null);
  const m = w.tick(now + AWAY_MS)!;
  assert.deepEqual([m.kind, m.age, m.ship, m.spot?.body], ['ship', AWAY_MS, 'DRAK_Cutter', 'daymar']);
  assert.equal(w.tick(now + 2 * AWAY_MS), null, 'once');
  assert.equal(w.entered('MISC_Freelancer', now), null, 'another ship: the marker stays');
  assert.deepEqual(w.entered('drak_cutter_1234567', now), { kind: 'ship', age: 0, gone: true });
});

test('nothing in flight, nothing on getting up for a moment; a ship destroyed loses its marker', () => {
  const flying = seat(false);
  flying.left(now);
  assert.equal(flying.tick(now + AWAY_MS), null);
  const brief = seat(true);
  brief.left(now);
  assert.equal(brief.entered('DRAK_Cutter', now + 5000), null);
  assert.equal(brief.tick(now + AWAY_MS), null);
  const lost = seat(true);
  lost.left(now);
  assert.ok(lost.tick(now + AWAY_MS));
  assert.equal(lost.destroyed('MISC_Freelancer', now), null);
  assert.deepEqual(lost.destroyed('DRAK_Cutter', now), { kind: 'ship', age: 0, gone: true });
});


// ---- the whole chain: what telemetry and the log say, to what is sent ----

function rig(mark: Mark | null = null) {
  const o = {
    now, wanted: true, ship: 'DRAK_Cutter' as string | null, saved: mark,
    motion: { aboard: true, quantum: false, landed: true, speed: 0 } as { aboard: boolean; quantum: boolean; landed: boolean; speed: number } | null,
    position: position as LivePosition | null, point: null as { x: number; y: number; z: number } | null,
  };
  const sent: Moment[] = [];
  const make = () => new MomentWatch({
    wanted: () => o.wanted,
    facts: (at) => ({ ...facts, now: at, position: o.position, point: o.point }),
    motion: () => o.motion,
    ship: () => o.ship,
    send: (m) => sent.push(m),
    store: { load: () => o.saved, save: (m) => void (o.saved = m) },
    now: () => o.now,
  });
  let w = make();
  /** Half-second looks, as the app does them. */
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 2; i++) (o.now += 500), w.tick();
  };
  const event = (type: string, extra: object = { data: { className: 'DRAK_Cutter' } }) => w.event({ type, at: new Date(o.now).toISOString(), ...extra });
  /** Up from the seat: telemetry reports no ship after that. */
  const getUp = () => {
    event('vehicle_exited');
    o.ship = null;
    o.motion = { aboard: false, quantum: false, landed: false, speed: 0 };
  };
  const sit = () => {
    o.ship = 'DRAK_Cutter';
    o.motion = { aboard: true, quantum: false, landed: true, speed: 0 };
    event('vehicle_entered');
    run(1);
  };
  return { o, sent, run, event, getUp, sit, restart: () => (w = make()), lost: (name: string) => w.shipLost(name) };
}

test('death in space, on foot and in the ship', () => {
  const space = rig();
  space.o.position = { ...position, bodyId: null };
  space.o.point = { x: 5, y: 6, z: 7 };
  space.event('player_dead', {});
  assert.deepEqual(space.sent[0].spot, { system: 'stanton', space: { x: 5, y: 6, z: 7 } });
  const foot = rig();
  foot.o.motion = { aboard: false, quantum: false, landed: false, speed: 0 };
  foot.o.ship = null;
  foot.event('player_dead', {});
  assert.deepEqual([foot.sent[0].kind, foot.sent[0].spot?.body, foot.sent[0].error], ['death', 'daymar', 130]);
  const aboard = rig();
  aboard.run(5);
  aboard.event('player_dead', {});
  assert.deepEqual(aboard.sent.map((m) => m.kind), ['death']);
});

test('leaving the seat: marked after a minute when the ship stood, never in flight or mid-jump', () => {
  const r = rig();
  r.run(5);
  r.getUp();
  r.run(59);
  assert.equal(r.sent.length, 0);
  r.run(2);
  assert.deepEqual(r.sent.map((m) => [m.kind, m.ship, m.spot?.body, m.error]), [['ship', 'DRAK_Cutter', 'daymar', 130]]);
  for (const motion of [{ aboard: true, quantum: false, landed: false, speed: 180 }, { aboard: true, quantum: true, landed: false, speed: 0 }]) {
    const flying = rig();
    flying.o.motion = motion;
    flying.run(5);
    flying.getUp();
    flying.run(90);
    assert.deepEqual(flying.sent, [], JSON.stringify(motion));
  }
});

test('back in the seat, or the ship destroyed while away: the marker goes', () => {
  const r = rig();
  r.run(5);
  r.getUp();
  r.run(70);
  r.sit();
  assert.deepEqual(r.sent.map((m) => !!m.gone), [false, true]);
  const d = rig();
  d.run(5);
  d.getUp();
  d.run(70);
  d.lost('MISC_Freelancer_123456789');
  assert.equal(d.sent.length, 1, 'another ship');
  d.lost('DRAK_Cutter_123456789');
  assert.deepEqual(d.sent[1], { kind: 'ship', age: 0, gone: true });
});

test('a bed logout: the game closes within the minute, nothing is marked', () => {
  const r = rig();
  r.run(5);
  r.getUp();
  r.run(20);
  r.o.wanted = false;
  r.run(120);
  r.o.wanted = true;
  r.run(120);
  assert.deepEqual(r.sent, []);
});

test('the app restarts in between: the marker still goes when the player sits in that ship, event or not', () => {
  const r = rig();
  r.run(5);
  r.getUp();
  r.run(70);
  r.restart();
  r.o.ship = 'DRAK_Cutter';
  r.o.motion = { aboard: true, quantum: false, landed: true, speed: 0 };
  r.run(3);
  assert.deepEqual(r.sent.map((m) => !!m.gone), [false, true], 'once');
  assert.equal(r.o.saved, null);
  const old = rig({ ship: 'DRAK_Cutter', at: now - 25 * 3_600_000 });
  old.run(3);
  assert.deepEqual(old.sent, [], 'a day old: the server has dropped it already');
});

test('no telemetry, or not shared: nothing at all', () => {
  const r = rig();
  r.o.wanted = false;
  r.event('player_dead', {});
  r.run(5);
  r.getUp();
  r.run(90);
  r.lost('DRAK_Cutter');
  assert.deepEqual(r.sent, []);
});
