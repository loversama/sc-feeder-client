import test from 'node:test';
import { tilesOf, withOwnGear } from '../../src/telemetry/cams/rules/tiles';
import assert from 'node:assert/strict';
import { commandFeed, GONE_MS, LINK_MS, LOST_MS, type SocketLike } from '../../src/telemetry/cams/rules/feed';
import { fitGauges, fromRoster, keepPlaces, spoken, uprightRows, wall, type Gauge, type Person, type Roster, type State } from '../../src/telemetry/cams/rules/room';

const T0 = Date.parse('2026-12-22T20:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const who = (id: string, state: State = 'ok'): Person => ({ id, name: id, state, bpm: 80, heart: 'ok', gauges: [], ship: null });
const many = (n: number, bad: Record<number, State> = {}) => Array.from({ length: n }, (_, i) => who(`p${i}`, bad[i]));

function rig(source: Parameters<typeof commandFeed>[1], answer: any = null) {
  const on = new Map<string, any>();
  const sent: any[] = [];
  let t = T0;
  const socket: SocketLike = {
    connected: true,
    on: (ev, fn) => on.set(ev, fn),
    off: (ev) => on.delete(ev),
    emit: (ev, ...a) => { sent.push([ev, a[0]]); if (typeof a.at(-1) === 'function' && answer) a.at(-1)(answer()); },
  };
  const feed = commandFeed(socket, source, () => t);
  return { feed, socket, sent, on, push: (ev: string, m?: any) => on.get(ev)?.(m), wait: (ms: number) => (t += ms), now: () => t, names: () => feed.read().mates.map((m) => m.row.name) };
}
const live = (userId: string, at: number, vitals: any = {}, more: any = {}) => ({ userId, username: userId, clientId: '', capturedAt: iso(at), receivedAt: iso(at), snapshot: { actor: { vitals: { health: { current: 90, max: 100 }, heart_rate: 80, ...vitals }, state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT' } }, ...more } });
const org = (players: any[], extra: any = {}) => ({ ok: true, scope: 'org', tag: 'TEST', board: { generatedAt: iso(T0), players, timeline: [], alerts: [], ...extra } });
const openOrg = (...ids: string[]) => { const r = rig({ kind: 'org', tag: 'test' }); r.push('telemetryBoard', org(ids.map((i) => live(i, T0)))); return r; };

test('org: whoever stops sharing is gone with the next list, without a word', () => {
  const r = openOrg('a', 'b');
  assert.deepEqual(r.names(), ['a', 'b']);
  r.push('telemetryBoardShips', { scope: 'org', tag: 'TEST', ships: { a: null } });
  assert.deepEqual(r.names(), ['a']);
});

test('org: data about somebody the server does not list is never shown; a newcomer appears once listed', () => {
  const r = openOrg('a');
  r.push('telemetryBoardUpdate', { userId: 'x', kind: 'snapshot', live: live('x', T0) });
  assert.deepEqual(r.names(), ['a']);
  r.push('telemetryBoardShips', { scope: 'org', tag: 'TEST', ships: { a: null, x: null } });
  assert.deepEqual(r.names(), ['a', 'x']);
});

test('org: messages for another board change nothing', () => {
  const r = openOrg('a');
  r.push('telemetryBoardShips', { scope: 'org', tag: 'OTHER', ships: {} });
  r.push('telemetryBoardShips', { scope: 'admin', ships: { b: null } });
  r.push('telemetryBoard', { ...org([live('z', T0)]), tag: 'OTHER' });
  assert.deepEqual(r.names(), ['a']);
});

test('org: data stops = no signal without a pulse, later the panel is gone', () => {
  const r = openOrg('a');
  r.wait(LOST_MS + 1);
  const p = r.feed.read().mates[0].person;
  assert.equal(p.state, 'lost');
  assert.equal(p.bpm, null);
  r.wait(GONE_MS - LOST_MS);
  assert.deepEqual(r.names(), []);
});

test('own connection lost: everybody is without signal and nobody disappears; the room is asked for again', () => {
  const r = openOrg('a', 'b');
  r.socket.connected = false;
  r.push('disconnect');
  r.wait(LINK_MS - 1);
  assert.deepEqual(r.feed.read().mates.map((m) => m.person.state), ['ok', 'ok']);
  r.wait(GONE_MS);
  assert.deepEqual(r.feed.read().mates.map((m) => m.person.state), ['lost', 'lost']);
  r.socket.connected = true;
  r.push('connect');
  assert.equal(r.sent.filter(([ev]) => ev === 'subscribe_telemetry_board').length, 2);
});

test('org: refused, also later, empties the room', () => {
  const r = openOrg('a');
  r.push('telemetryBoard', { ok: false, scope: 'org', tag: 'TEST', error: 'org members only' });
  assert.deepEqual(r.feed.read(), { status: 'denied', mates: [], keys: {} });
});

test('org: a missing value leaves no gauge; dead has no pulse although the game still sends one', () => {
  const r = rig({ kind: 'org', tag: 'TEST' });
  r.push('telemetryBoard', org([live('a', T0), live('b', T0, { health: { max: 100 }, heart_rate: 60 })], { timeline: [{ id: '1', type: 'player_dead', at: iso(T0), summary: '', userId: 'b' }] }));
  const [a, b] = r.feed.read().mates.map((m) => m.person);
  assert.deepEqual(a.gauges.map((g) => g.key), ['health']);
  assert.deepEqual([b.state, b.bpm, b.gauges.length], ['dead', null, 0]);
});

const member = (userId: string, more: any = {}) => ({ userId, name: userId, status: 'foot', health: 90, o2: 100, shipKey: null, ...more });
const party = (...members: any[]): Roster => ({ id: 'p', members, ships: [{ key: 'k', className: 'AEGS_Gladius', name: 'AEGS_Gladius', hull: 92, shields: null }] });

test('party: offline has no panel, a ship shows its name and only the values it has', () => {
  const [a, b, ...rest] = fromRoster(party(member('a'), member('b', { status: 'ship', shipKey: 'k', crewRole: 'PILOT', heartRate: 78, water: 50 }), member('c', { status: 'offline', health: null, o2: null })), false);
  assert.equal(rest.length, 0);
  assert.equal(a.bpm, null);
  assert.deepEqual(b.ship, { name: 'Gladius', className: 'AEGS_Gladius', seat: 'Pilot' });
  assert.deepEqual(b.gauges.map((g) => g.key), ['hull', 'health', 'oxygen']);
  assert.equal(fromRoster(party(member('d', { crewRole: 'NONE', status: 'ship', shipKey: 'k' })), false)[0].ship?.seat, '');
});

test('party: states follow the server; hurt is health under 50 or oxygen under 25', () => {
  const states = fromRoster(party(member('a', { status: 'downed', health: null }), member('b', { status: 'dead', health: null }), member('c', { health: 49 }), member('d', { o2: 24 }), member('e', { health: 50, water: 3 })), false).map((p) => p.state);
  assert.deepEqual(states, ['down', 'dead', 'hurt', 'hurt', 'ok']);
});

test('party: none, then one, then removed from it', () => {
  let answer: any = { ok: false, error: 'no-party' };
  const r = rig({ kind: 'party' }, () => answer);
  assert.equal(r.feed.read().status, 'none');
  answer = { ok: true, roster: party(member('a')) };
  r.push('overlay_party_available');
  assert.deepEqual(r.names(), ['a']);
  r.push('overlay_roster', party(member('a'), member('b')));
  assert.deepEqual(r.names(), ['a', 'b']);
  answer = { ok: false, error: 'no-party' };
  r.push('overlay_party', null);
  assert.deepEqual(r.feed.read(), { status: 'none', mates: [], keys: {} });
  r.push('overlay_roster', party(member('late')));
  assert.deepEqual(r.names(), []);
});

test('leaving a room takes every listener away and says so to the server', () => {
  for (const s of [{ kind: 'party' }, { kind: 'org', tag: 'TEST' }] as const) {
    const r = rig(s);
    r.feed.stop();
    assert.equal(r.on.size, 0);
    assert.match(r.sent.at(-1)[0], /^unsubscribe_/);
  }
});

test('places never change: people keep theirs, newcomers join at the end', () => {
  assert.deepEqual(keepPlaces(['c', 'a', 'b'], [who('a'), who('z'), who('c'), who('d')]), ['c', 'a', 'd', 'z']);
});

test('wall: everybody has one place, 1 to 20 people', () => {
  for (let n = 1; n <= 20; n++) {
    const w = wall(many(n));
    const all = [...w.rows.flatMap((r) => r.cells.map((c) => c.item.id)), ...w.low.map((p) => p.id)];
    assert.deepEqual(all, many(n).map((p) => p.id));
    assert.equal(w.low.length, Math.max(0, n - 12));
  }
});

test('wall: trouble grows in place; from the low row it swaps with the last person who is fine', () => {
  const w = wall(many(14, { 1: 'down', 11: 'hurt', 13: 'dead' }));
  const top = w.rows.flatMap((r) => r.cells);
  assert.equal(top[1].item.id, 'p1');
  assert.ok(top[1].weight > top[0].weight);
  assert.equal(top[10].item.id, 'p13');
  assert.deepEqual(w.low.map((p) => p.id), ['p12', 'p10']);
  assert.equal(wall(many(13, Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i, 'down'])))).low[0].id, 'p12');
});

test('wall: a row stands upright as a whole, on narrow panels only', () => {
  assert.deepEqual(uprightRows(wall(many(3, { 1: 'dead' })).rows, 1584, 830), [true]);
  assert.deepEqual(uprightRows(wall(many(2)).rows, 1584, 830), [true]);
  assert.deepEqual(uprightRows(wall(many(6)).rows, 1584, 830), [false, false]);
});

test('rings: all get smaller first, then only those that need attention', () => {
  const g = (key: any, level: any): Gauge => ({ key, label: key, pct: 50, level });
  const list = [g('health', 'ok'), g('oxygen', 'ok'), g('water', 'ok'), g('food', 'bad')];
  const got = (w: number) => { const f = fitGauges(list, w, 40, 8); return [f.list.length, f.ring]; };
  assert.deepEqual(got(400), [4, 40]);
  const narrow = fitGauges(list, 140, 40, 8);
  assert.equal(narrow.list.length, 4);
  assert.ok(narrow.ring >= 20 && narrow.ring < 40);
  assert.deepEqual(fitGauges(list, 60, 40, 8).list.map((x) => x.key), ['food']);
  assert.deepEqual(fitGauges(list, 10, 40, 8).list.map((x) => x.key), ['food']);
});

test('spoken: name, state and what is low, never a missing value', () => {
  assert.equal(spoken({ ...who('Ada', 'hurt'), gauges: [{ key: 'health', label: 'Health', pct: 41, level: 'warn' }, { key: 'oxygen', label: 'Oxygen', pct: 90, level: 'ok' }] }), 'Ada, Hurt, heart rate 80, health 41%');
});



test('org: the ship somebody left and the gear they share come with them, and go when they should', () => {
  const r = rig({ kind: 'org', tag: 'test' });
  const left = { shipKey: 'k', name: 'Cutlass Black', className: 'DRAK_Cutlass_Black' };
  r.push('telemetryBoard', org([{ ...live('a', T0), lastShip: left, gear: { v: 1 } }, { ...live('b', T0), shipKey: 'k' }]));
  const a = () => r.feed.read().mates.find((m) => m.row.id === 'a')!.extra!;
  assert.deepEqual(a(), { lastShip: left, live: true, gear: { v: 1 } });
  // nobody aboard any more: as they left it
  r.push('telemetryBoardShips', { scope: 'org', tag: 'TEST', ships: { a: null, b: null }, lastShips: { a: left } });
  assert.equal(a().live, false);
  // aboard again: no ship is left behind
  r.wait(1000);
  r.push('telemetryBoardUpdate', { userId: 'a', kind: 'snapshot', live: live('a', r.now(), {}, { vehicle: { state: { class_name: 'DRAK_Cutlass_Black' } } }) });
  assert.equal(a().lastShip, undefined);
});

test('org: somebody who stops sharing gear or a ship loses them at once, the board is not asked again', () => {
  const left = { shipKey: 'k', name: 'Cutlass Black', className: 'DRAK_Cutlass_Black' };
  const r = rig({ kind: 'org', tag: 'test' });
  r.push('telemetryBoard', org([{ ...live('a', T0), lastShip: left, gear: { v: 1 } }]));
  const a = () => r.feed.read().mates.find((m) => m.row.id === 'a')!.extra!;
  assert.deepEqual(a().gear, { v: 1 });
  // the server sends the row without gear to an org it is no longer shared with
  r.wait(1000);
  r.push('telemetryBoardUpdate', { userId: 'a', kind: 'snapshot', live: live('a', r.now()) });
  assert.equal(a().gear, undefined);
  assert.deepEqual(a().lastShip, left);
  // ...and leaves lastShips out of the list when there are none
  r.push('telemetryBoardShips', { scope: 'org', tag: 'TEST', ships: { a: null } });
  assert.equal(a().lastShip, undefined);
});

test('party: the same when the next board no longer has them', () => {
  const r = rig({ kind: 'party' }, () => ({ ok: true, selfId: 'me', roster: { id: 'p', members: [{ userId: 'a', name: 'a', status: 'foot', health: 90, o2: 100, shipKey: null, heartRate: 77 }], ships: [] } }));
  const board = (more: any) => ({ generatedAt: iso(r.now()), players: [{ ...live('a', r.now()), ...more }], timeline: [] });
  r.feed.full(board({ gear: { v: 1 }, lastShip: { shipKey: 'k', name: 'Cutlass Black' } }));
  const a = () => r.feed.read().mates.find((m) => m.row.id === 'a')!.extra!;
  assert.deepEqual(Object.keys(a()).sort(), ['gear', 'lastShip', 'live']);
  r.wait(1000);
  r.feed.full(board({}));
  assert.deepEqual(a(), {});
});

test('cams: yourself in this PC\'s gear whatever you share; others only in what the board sends, gone when switched off', () => {
  const r = rig({ kind: 'org', tag: 'test' });
  r.push('telemetryBoard', org([{ ...live('me', T0) }, { ...live('a', T0), gear: { slots: { core: 'x_core' } } }, live('b', T0)]));
  const mine = { slots: { core: 'my_core' } };
  const gearOf = () => {
    const f = r.feed.read();
    const tiles = withOwnGear(tilesOf(f.mates, f.keys), 'me', mine);
    return Object.fromEntries(tiles.flatMap((t) => t.mates).map((m) => [m.row.id, (m.extra?.gear as typeof mine | undefined)?.slots.core]));
  };
  assert.deepEqual(gearOf(), { me: 'my_core', a: 'x_core', b: undefined });
  // every update keeps it while it is shared, and takes it away when it is not
  r.wait(1000);
  r.push('telemetryBoardUpdate', { userId: 'a', kind: 'snapshot', live: { ...live('a', r.now()), gear: { slots: { core: 'x_core' } } } });
  assert.equal(gearOf().a, 'x_core');
  r.wait(1000);
  r.push('telemetryBoardUpdate', { userId: 'a', kind: 'snapshot', live: live('a', r.now()) });
  assert.deepEqual(gearOf(), { me: 'my_core', a: undefined, b: undefined });
});
