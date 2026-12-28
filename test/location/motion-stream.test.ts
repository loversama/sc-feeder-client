import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionStream, liveNow, type LiveNow, type MotionLink, type NowFacts } from '../../electron/modules/location/motion-stream';
import type { Position } from '../../electron/modules/location/position-sender';

const at = (lat: number, speed = 100): Position => ({ at: new Date().toISOString(), fixAt: '2026-12-28T12:00:00.000Z', estimate: true, system: 'nyx', body: 'nyx-i', lat, lon: 0, alt: 100, speed, error: 5 });

function make() {
  const state = { rate: 4, connection: 1, position: at(1) as Position | null, now: 1_000_000, refuse: null as string | null, down: false, said: null as LiveNow | null, takes: { ship: true, jump: true } };
  const sent: Array<{ v: number; n: number; at: string; position: Position }> = [];
  const lines: string[] = [];
  const told: Array<{ v: number } & LiveNow> = [];
  const link: MotionLink = {
    takes: () => state.takes,
    sendNow: (m, onRefused) => { if (state.down) return false; told.push(m); if (state.refuse) onRefused(state.refuse); return true; },
    perSecond: () => state.rate,
    connection: () => state.connection,
    send: (m, onRefused) => {
      if (state.down) return false;
      sent.push(m);
      if (state.refuse) onRefused(state.refuse);
      return true;
    },
  };
  const stream = new MotionStream({ link, position: () => state.position, state: () => state.said, log: (l) => lines.push(l), now: () => state.now });
  /** One game frame, 260 ms after the last, the ship having moved on. */
  const frame = (change: Partial<Position> = {}, ms = 260) => {
    state.now += ms;
    if (state.position) state.position = { ...state.position, lat: state.position.lat! + 0.001, ...change, at: new Date(state.now).toISOString() };
    stream.frame();
  };
  return { state, sent, told, lines, frame };
}

test('every game frame that changes something goes, numbered, at most four a second', () => {
  const m = make();
  m.frame();
  m.frame();
  m.frame({}, 100); // too soon
  m.frame();
  assert.deepEqual(m.sent.map((x) => x.n), [1, 2, 3]);
  assert.equal(m.sent[0].at, new Date(1_000_260).toISOString());
});

test('a slower rate from the server is kept to, and 0 sends nothing', () => {
  const m = make();
  m.state.rate = 1;
  for (let i = 0; i < 8; i++) m.frame();
  assert.equal(m.sent.length, 2);
  m.state.rate = 0;
  for (let i = 0; i < 8; i++) m.frame();
  assert.equal(m.sent.length, 2);
});

test('standing still sends nothing, apart from the one frame that says so', () => {
  const m = make();
  m.frame({ speed: 0 });
  assert.equal(m.sent.length, 0);
  m.frame({ speed: 80 });
  m.frame({ speed: 0 });
  m.frame({ speed: 0 });
  m.frame({ speed: 0 });
  assert.deepEqual(m.sent.map((x) => x.position.speed), [80, 0]);
});

test('nothing changed, nothing sent', () => {
  const m = make();
  m.frame();
  m.frame({ lat: m.state.position!.lat! });
  assert.equal(m.sent.length, 1);
});

test('no position (not shared, a jump, nothing read) stops it at once, and it is said once without a place', () => {
  const m = make();
  m.frame();
  m.state.position = null;
  m.frame();
  m.frame();
  assert.equal(m.sent.length, 1);
  assert.deepEqual(m.lines, ['live position stream: started, up to 4 a second', 'live position stream: stopped, no position to share']);
});

test('an old server or a switched-off stream is left alone until the next connection', () => {
  for (const error of ['unknown kind', 'off', 'not available']) {
    const m = make();
    m.state.refuse = error;
    m.frame();
    m.state.refuse = null;
    m.frame();
    m.frame();
    assert.equal(m.sent.length, 1, error);
    m.state.connection = 2;
    m.frame();
    assert.equal(m.sent.length, 2, error);
  }
});

test('"too many" does not end it, and what could not go is not sent later', () => {
  const m = make();
  m.state.refuse = 'rate limited';
  m.frame();
  m.state.refuse = null;
  m.state.down = true;
  m.frame();
  m.frame();
  m.state.down = false;
  m.frame();
  assert.deepEqual(m.sent.map((x) => x.n), [1, 2]);
  assert.equal(m.sent[1].at, new Date(m.state.now).toISOString());
});

const ship = (shield: number): LiveNow => ({ ship: { cls: 'TEST_Ship', shield, hull: 90, landed: true } });

test('a change goes at once, then at most four a second, moving or not, and a new connection is told again', () => {
  const m = make();
  m.state.position = null;
  m.state.said = ship(100);
  m.frame();
  m.frame();
  m.state.said = ship(80);
  m.frame();
  assert.deepEqual(m.told.map((x) => x.ship?.shield), [100, 80]);
  assert.equal(m.told[0].v, 1);
  m.state.connection = 2;
  m.frame();
  assert.equal(m.told.length, 3);
});

test('the last value arrives even when the game says nothing more', async () => {
  const m = make();
  m.state.said = ship(100);
  m.frame();
  m.state.said = ship(40);
  m.frame({}, 100); // too soon, and no frame after it
  assert.equal(m.told.length, 1);
  m.state.now += 200;
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(m.told.map((x) => x.ship?.shield), [100, 40]);
});

test('a server that does not say it takes it gets none; refused stops until the next connection, too many is sent again', () => {
  const m = make();
  m.state.said = ship(100);
  m.state.takes = { ship: false, jump: false };
  m.frame();
  assert.equal(m.told.length, 0);
  m.state.takes = { ship: true, jump: true };
  m.state.refuse = 'rate limited';
  m.frame();
  m.state.refuse = null;
  m.frame();
  m.frame();
  assert.equal(m.told.length, 2);
  m.state.refuse = 'unknown kind';
  m.state.said = ship(1);
  m.frame();
  m.state.said = ship(2);
  m.frame();
  assert.equal(m.told.length, 3);
});

const facts = (over: Partial<NowFacts> = {}): NowFacts => ({
  telemetry: true, position: true, foot: undefined, line: null, trip: { stage: 'idle', distance: null, progress: null },
  vehicle: { class_name: 'TEST_Ship', health: 0.8, shields: { level: 0.5 }, flight: { state: { is_landed: true, gear: 'FLIGHT_GEAR_STATE_DEPLOYED' }, instruments: { boost: { reserves: 0.63, engaged: true } } }, master_mode: { mode: 'VEHICLE_MASTER_MODE_NAV' } },
  ...over,
});

test('the ship as the boards show it; on foot down or dead; unknown left out', () => {
  assert.deepEqual(liveNow(facts())!.ship, { cls: 'TEST_Ship', shield: 50, hull: 80, landed: true, gear: 'deployed', boost: 65, boosting: true, mode: 'nav' });
  assert.deepEqual(liveNow(facts({ vehicle: undefined, foot: { downed: true, dead: false } })), { ship: null, state: 'downed', jump: null });
  assert.equal(liveNow(facts({ vehicle: undefined, telemetry: false, position: false })), null);
  assert.deepEqual(liveNow(facts({ vehicle: undefined })), { jump: null });
});

test('each part goes by its own switch: the jump by the position, the rest by the telemetry', () => {
  const trip = { stage: 'travelling', distance: 1_234_567, progress: 0.42 };
  const line = { bodyId: 'nyx-i', from: { lat: 1, lon: 2, height: 3 }, to: [{ name: 'Test Place', lat: 4, lon: 5, height: 6, strength: 0.96 }], marker: false, near: false, progress: 0.4, alt: null };
  const both = liveNow(facts({ trip, line }))!;
  assert.deepEqual(both.jump, { stage: 'travelling', left: 1_230_000, progress: 0.4, body: 'nyx-i', marker: false, near: false, from: { lat: 1, lon: 2, height: 3 }, to: [{ name: 'Test Place', lat: 4, lon: 5, height: 6, strength: 0.96 }] });
  assert.deepEqual(Object.keys(liveNow(facts({ trip, line, position: false }))!), ['ship']);
  assert.deepEqual(Object.keys(liveNow(facts({ trip, line, telemetry: false }))!), ['jump']);
});

test('each part is switched on by itself by the server', () => {
  const m = make();
  m.state.said = { ship: { cls: 'TEST_Ship' }, state: 'ok', jump: null };
  m.state.takes = { ship: true, jump: false };
  m.frame();
  m.state.takes = { ship: false, jump: true };
  m.frame();
  assert.deepEqual(m.told, [{ v: 1, ship: { cls: 'TEST_Ship' }, state: 'ok' }, { v: 1, jump: null }]);
});
