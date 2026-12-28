import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionStream, shipNow, type MotionLink, type ShipNow } from '../../electron/modules/location/motion-stream';
import type { Position } from '../../electron/modules/location/position-sender';

const at = (lat: number, speed = 100): Position => ({ at: new Date().toISOString(), fixAt: '2026-12-28T12:00:00.000Z', estimate: true, system: 'nyx', body: 'nyx-i', lat, lon: 0, alt: 100, speed, error: 5 });

function make() {
  const state = { rate: 4, connection: 1, position: at(1) as Position | null, now: 1_000_000, refuse: null as string | null, down: false, ship: null as ShipNow | null, takesShip: true };
  const sent: Array<{ n: number; at: string; position: Position }> = [];
  const lines: string[] = [];
  const ships: ShipNow[] = [];
  const link: MotionLink = {
    takesShip: () => state.takesShip,
    sendShip: (s) => { if (state.down) return false; ships.push(s); return true; },
    perSecond: () => state.rate,
    connection: () => state.connection,
    send: (m, onRefused) => {
      if (state.down) return false;
      sent.push(m);
      if (state.refuse) onRefused(state.refuse);
      return true;
    },
  };
  const stream = new MotionStream({ link, position: () => state.position, ship: () => state.ship, log: (l) => lines.push(l), now: () => state.now });
  /** One game frame, 260 ms after the last, the ship having moved on. */
  const frame = (change: Partial<Position> = {}, ms = 260) => {
    state.now += ms;
    if (state.position) state.position = { ...state.position, lat: state.position.lat! + 0.001, ...change, at: new Date(state.now).toISOString() };
    stream.frame();
  };
  return { state, sent, ships, lines, frame };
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

test('the ship goes when shields, hull or landing change, moving or not, at most four a second', () => {
  const m = make();
  m.state.position = null;
  m.state.ship = { shield: 100, hull: 90, landed: true };
  m.frame();
  m.frame();
  m.state.ship = { shield: 80, hull: 90, landed: true };
  m.frame({}, 100); // too soon
  m.frame();
  assert.deepEqual(m.ships.map((s) => s.shield), [100, 80]);
  m.state.connection = 2; // a new connection is told again
  m.frame();
  assert.equal(m.ships.length, 3);
});

test('a server that does not say it takes the ship gets none; what could not go is sent with the next frame', () => {
  const m = make();
  m.state.ship = { shield: 100 };
  m.state.takesShip = false;
  m.frame();
  assert.equal(m.ships.length, 0);
  m.state.takesShip = true;
  m.state.down = true;
  m.frame();
  m.state.down = false;
  m.frame();
  assert.equal(m.ships.length, 1);
});

test('the ship as the boards show it, unknown left out, nothing outside a ship', () => {
  assert.equal(shipNow(undefined), null);
  assert.equal(shipNow({}), null);
  assert.deepEqual(shipNow({ health: 0.8, shields: { level: 0.5 }, flight: { state: { is_landed: true } } }), { shield: 50, hull: 80, landed: true });
  assert.deepEqual(shipNow({ flight: {} }), { hull: 0, landed: false });
});
