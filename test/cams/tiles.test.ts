import test from 'node:test';
import assert from 'node:assert/strict';
import { stepMs } from '../../src/telemetry/cams/rules/clock';
import { commandFeed, type SocketLike } from '../../src/telemetry/cams/rules/feed';
import { placesOf } from '../../src/telemetry/cams/rules/places';
import { rowFromRoster, type Roster } from '../../src/telemetry/cams/rules/room';
import { sameTiles, strangerMate, tilesOf, type Mate } from '../../src/telemetry/cams/rules/tiles';
import { altitudeOf, trends, TREND_S } from '../../src/telemetry/cams/rules/trend';
import { readFileSync } from 'node:fs';
import { flightSource } from '../../src/telemetry/people/flight-of';

const T0 = Date.parse('2026-12-22T20:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const live = (id: string, o: any = {}) => ({
  userId: id, username: id, clientId: '', capturedAt: iso(T0), receivedAt: iso(T0), shipKey: o.key ?? null,
  snapshot: {
    actor: { vitals: { health: { current: o.hp ?? 90, max: 100 }, heart_rate: 80 }, state: { crew_role: o.role ? `ACTOR_CREW_ROLE_${o.role}` : undefined } },
    ...(o.ship ? { vehicle: { state: { class_name: o.ship, name: `${o.ship}_1`, health: 1, ...(o.flies ? { flight: { instruments: { speed: 100, radar_altitude: 12_000 } } } : {}) } } } : {}),
  },
});
function org(players: any[]) {
  const on = new Map<string, any>();
  let t = T0;
  const socket: SocketLike = { connected: true, on: (e, f) => on.set(e, f), off: (e) => on.delete(e), emit: () => undefined };
  const feed = commandFeed(socket, { kind: 'org', tag: 'TEST' }, () => t);
  on.get('telemetryBoard')({ ok: true, scope: 'org', tag: 'TEST', board: { generatedAt: iso(T0), players, timeline: [], alerts: [] } });
  return { on, wait: (ms: number) => (t += ms), tiles: () => { const f = feed.read(); return tilesOf(f.mates, f.keys); }, feed };
}

test('one ship, one panel: the crew by the server key, the pilot first, the ship as who flies it knows it', () => {
  const r = org([live('Zed', { key: 'k', ship: 'DRAK_Corsair', role: 'GUNNER' }), live('Pia', { key: 'k', ship: 'DRAK_Corsair', role: 'PILOT', flies: true }), live('Bo'), live('Una', { ship: 'DRAK_Corsair', key: 'other' })]);
  const tiles = r.tiles();
  assert.deepEqual(tiles.map((t) => t.mates.map((m) => m.row.name)), [['Pia', 'Zed'], ['Una'], ['Bo']]);
  assert.equal(tiles[0].ship?.speed, 100);
  assert.equal(tiles[2].ship, null);
});

test('the same ship without a key is two ships: a name proves nothing', () => {
  assert.equal(org([live('A', { ship: 'DRAK_Corsair' }), live('B', { ship: 'DRAK_Corsair' })]).tiles().length, 2);
});

test('no key ever shown: a panel carries only the id it needs', () => {
  const r = org([live('A', { ship: 'DRAK_Corsair', key: 'k' })]);
  r.on.get('telemetryBoardShips')({ scope: 'org', tag: 'TEST', ships: { A: null } });
  assert.deepEqual(r.tiles().map((t) => t.id), ['ship:one-A']);
});

test('nothing changed, nothing drawn again: also when the same data comes once more', () => {
  const r = org([live('A', { ship: 'DRAK_Corsair', key: 'k' }), live('B')]);
  const one = r.tiles();
  r.on.get('telemetryBoardUpdate')({ userId: 'B', kind: 'snapshot', live: live('B') });
  r.wait(500);
  assert.equal(sameTiles(one, r.tiles()), one);
  r.on.get('telemetryBoardUpdate')({ userId: 'B', kind: 'snapshot', live: live('B', { hp: 41 }) });
  const two = sameTiles(one, r.tiles());
  assert.notEqual(two, one);
  assert.equal(two[0], one[0]);
  assert.equal(two[1].state, 'hurt');
});

test('somebody dead stands on their own, the worst state aboard colours the ship', () => {
  const m = (id: string, state: any): Mate => { const x = strangerMate(id, id); return { row: { ...x.row, ship: { className: 'X' } as any }, person: { ...x.person, state } }; };
  const tiles = tilesOf([m('a', 'ok'), m('b', 'down'), m('c', 'dead')], { a: 'k', b: 'k', c: 'k' });
  assert.deepEqual(tiles.map((t) => [t.state, t.mates.length]), [['down', 2], ['dead', 1]]);
});

test('party: the basics in the same shape, and a missing value stays missing', () => {
  const r: Roster = { id: 'p', members: [], ships: [{ key: 'k', className: 'DRAK_Corsair', name: '', hull: 1, shields: 0 }, { key: 'q', className: 'DRAK_Corsair', name: '', hull: null, shields: 40 }] };
  const row = (o: any) => rowFromRoster(r, { userId: 'u', name: 'U', status: 'ship', health: null, o2: 1, shipKey: 'k', ...o }, T0);
  const a = row({});
  assert.deepEqual([a.health, a.oxygen, a.hunger, a.ship?.hull, a.ship?.shields, a.ship?.flight], [null, 1, null, 1, 0, null]);
  assert.equal(row({ shipKey: 'q' }).ship?.hull, null);
  assert.equal(row({ status: 'downed', shipKey: null }).condition, 'downed');
  assert.equal(row({ status: 'foot', shipKey: null, health: 0 }).condition, 'ok');
});

test('trend: one value a second, two minutes at most, a long gap starts again', () => {
  const s = org([live('A', { ship: 'DRAK_Corsair', flies: true })]).tiles()[0].ship!;
  assert.equal(altitudeOf(s), 12_000);
  const h = trends();
  for (let i = 0; i < 10; i++) h.add('a', s, T0 + i * 500);
  assert.equal(h.of('a')!.speed.length, 5);
  for (let i = 5; i < 200; i++) h.add('a', s, T0 + i * 1000);
  assert.equal(h.of('a')!.speed.length, TREND_S);
  h.add('a', s, T0 + 300_000);
  assert.equal(h.of('a')!.speed.length, 1);
  h.keep(new Set());
  assert.equal(h.of('a'), null);
});

test('places: only by a name that is there once, fresh, and never a guessed place', () => {
  const at = (name: string, o: any = {}) => ({ id: name, name, via: [], position: { source: 'telemetry' as const, seenAt: iso(T0), ...o } });
  const trip = { id: 't', phase: 'travelling' as const, to: { id: 'x', name: 'Hurston' }, startedAt: iso(T0 - 60_000), updatedAt: iso(T0), etaSeconds: 80, remainingM: 25, totalM: 100 };
  const find = placesOf([at('Ada', { trip }), at('Twin', { trip }), at('twin', { trip }), at('Old', { trip, seenAt: iso(T0 - 120_000) })], T0);
  assert.deepEqual([find('ada').trip?.to, find('ada').trip?.eta, find('ada').trip?.progress, find('ada').spot], ['Hurston', 80, 0.75, null]);
  for (const n of ['Twin', 'Old', 'Nobody']) assert.deepEqual(find(n), { spot: null, trip: null });
});

test('places: the jump speed comes from how fast the distance left shrinks', () => {
  const at = (ms: number, remainingM: number) => [{ id: 'a', name: 'Ada', via: [], position: { source: 'telemetry' as const, seenAt: iso(ms), trip: { id: 't', phase: 'travelling' as const, to: { id: 'x', name: 'Hurston' }, startedAt: iso(T0), updatedAt: iso(ms), remainingM } } }];
  const samples = new Map();
  const speed = (ms: number, left: number) => placesOf(at(ms, left), ms, samples)('Ada').trip?.speed;
  assert.equal(speed(T0, 1e9), null); // one reading says nothing
  assert.equal(speed(T0 + 1000, 8e8), 2e8);
  assert.equal(speed(T0 + 1000, 8e8), 2e8); // the same reading again is no standstill
  assert.equal(speed(T0 + 2000, 8e8), 2e8); // nor is a resent distance with a newer time
  assert.equal(speed(T0 + 3000, 4e8), 2e8); // over the last readings: 6e8 m in 3 s
  assert.equal(speed(T0 + 4000, 0), 250e6); // speeding up
  assert.equal(speed(T0 + 5000, 0), 250e6);
  assert.equal(speed(T0 + 20_000, 1e8), null); // after a silence: nothing until there are two again
  assert.equal(speed(T0 + 21_000, 0.9e8), 1e7); // slowing down
});

test('pace: without a graphics card everything moves 4 times a second', () => {
  assert.deepEqual([[true, true], [true, false], [false, true], [false, false]].map(([c, l]) => Math.round(1000 / stepMs(c, l))), [12, 6, 4, 4]);
});

test('the speed history keeps its seconds, and the jump keeps the metres left', () => {
  const h = trends();
  const ship = (speed: number) => ({ readouts: [], speed, shields: 1 }) as any;
  h.add('a', ship(10), T0);
  h.add('a', ship(20), T0 + 1000);
  const t = Math.floor(T0 / 1000);
  assert.deepEqual(h.speeds('a'), [[t, 10], [t + 1, 20]]);
  assert.deepEqual(h.speeds('nobody'), []);
  const jump = { id: 't', phase: 'travelling' as const, to: { id: 'x', name: 'Hurston' }, startedAt: iso(T0), updatedAt: iso(T0), remainingM: 5e9 };
  assert.equal(placesOf([{ id: 'a', name: 'Ada', via: [], position: { source: 'telemetry', seenAt: iso(T0), trip: jump } }], T0)('Ada').trip?.distance, 5e9);
});

test("somebody else's Flight gets their ship and jump, and nothing of the viewer's own", () => {
  const ship = { speed: 0, readouts: [] } as any;
  const source = flightSource(ship, { stage: 'travelling', to: 'Hurston', eta: 80, progress: 0.5, distance: 5e9, speed: 2e8 }, [[1, 100], [2, 120]]);
  assert.deepEqual(Object.keys(source).sort(), ['local', 'own', 'ship', 'trend', 'trip']);
  assert.equal(source.local, null);
  assert.equal(source.own, false);
  assert.equal(source.ship, ship);
  assert.deepEqual([source.trip?.target?.name, source.trip?.distance, source.trip?.speed, source.trip?.origin], ['Hurston', 5e9, 2e8, null]);
  assert.deepEqual(source.trend, [[1, 100, null, null, null, null, null], [2, 120, null, null, null, null, null]]);
  assert.equal(flightSource(ship, null, undefined).trip, null);
  // the speed's history: a flat line while it stands still, nothing only when nothing is read
  const trend = (...speeds: (number | null)[]) => flightSource(ship, null, speeds.map((v, i) => [i, v])).trend.map((s) => s[1]);
  assert.deepEqual([trend(), trend(null, null)], [[], []]);
  assert.deepEqual(trend(0, null, 0), [0, null, 0]);
  assert.deepEqual(trend(214, null, 230), [214, null, 230]);
  const component = readFileSync('src/telemetry/people/FlightOf.vue', 'utf8');
  assert.ok(!/useTelemetry\(|\.\.\.page/.test(component), "it never reads the page's own data");
  // a reading it isn't given leaves the whole panel empty
  const reads = readFileSync('src/telemetry/widgets/FlightWidget.vue', 'utf8').match(/const \{ ([^}]+) \} = useTelemetry\(\)/)![1].split(', ');
  assert.deepEqual(reads.filter((k) => !new RegExp(`\\n  ${k}[:,]`).test(component)), []);
});
