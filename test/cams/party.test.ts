import test from 'node:test';
import assert from 'node:assert/strict';
import { commandFeed, LOST_MS, type SocketLike } from '../../src/telemetry/cams/rules/feed';
import { allFeeds } from '../../src/telemetry/cams/rules/all';
import { tilesOf } from '../../src/telemetry/cams/rules/tiles';

const T0 = Date.parse('2026-12-22T20:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const member = (id: string, o: any = {}) => ({ userId: id, name: id.toUpperCase(), status: 'ship', health: 80, o2: 100, shipKey: 'k', crewRole: 'PILOT', heartRate: 70, ...o });
const roster = (...members: any[]) => ({ id: 'p', members, ships: [{ key: 'k', className: 'DRAK_Corsair', name: '', hull: 90, shields: 50 }] });
const row = (id: string, o: any = {}) => ({
  userId: id, username: 'other-name', clientId: '', shipKey: 'another-key', capturedAt: iso(T0), receivedAt: iso(T0),
  snapshot: { actor: { vitals: { health: { current: 80, max: 100 }, heart_rate: 71 }, state: { crew_role: 'ACTOR_CREW_ROLE_PILOT' } }, vehicle: { state: { class_name: 'DRAK_Corsair', health: 0.9, flight: { instruments: { speed: 321 } } } } }, ...o,
});
function rig(...members: any[]) {
  const on = new Map<string, any>();
  let t = T0;
  let inParty = true;
  const socket: SocketLike = { connected: true, on: (e, f) => on.set(e, f), off: (e) => on.delete(e), emit: (e, a) => e === 'subscribe_party_board' && a(inParty ? { ok: true, selfId: 'me', roster: roster(...members) } : { ok: false, error: 'no-party' }) };
  const feed = commandFeed(socket, { kind: 'party' }, () => t);
  const speeds = () => feed.read().mates.map((m) => [m.row.name, m.row.ship?.speed ?? null]);
  const noParty = () => ((inParty = false), on.get('overlay_party')(null));
  return { feed, noParty, speeds, push: (e: string, m?: any) => on.get(e)?.(m), wait: (ms: number) => (t += ms) };
}
const board = (...players: any[]) => ({ generatedAt: iso(T0), players, timeline: [{ id: 'e1', type: 'x', at: iso(T0), severity: 'info', summary: 'Took off', userId: 'a', username: 'A' }] as any[] });

test('party: who shares live telemetry shows everything, the others the basics, in one ship panel', () => {
  const r = rig(member('a'), member('b', { crewRole: 'GUNNER' }));
  assert.deepEqual(r.speeds(), [['A', null], ['B', null]]);
  r.feed.full(board(row('a')));
  assert.deepEqual(r.speeds(), [['A', 321], ['B', null]]);
  const f = r.feed.read();
  assert.equal(tilesOf(f.mates, f.keys).length, 1);
  assert.equal(r.feed.events('a').length, 1);
});

test('party: only people on the party list, whatever the board says', () => {
  const r = rig(member('a'), member('gone', { status: 'offline' }));
  r.feed.full(board(row('a'), row('gone'), row('stranger', { contract: { name: 'Secret' }, position: {} })));
  assert.deepEqual(r.speeds().map(([n]) => n), ['A']);
  assert.equal(r.feed.contract('stranger'), null);
  assert.deepEqual(r.feed.positions(), []);
});

test('party: stops sharing, a refusal or old data: back to the basics at once', () => {
  const r = rig(member('a'));
  r.feed.full(board(row('a')));
  r.feed.full(board());
  assert.deepEqual(r.speeds(), [['A', null]]);
  r.feed.full(board(row('a')));
  r.feed.full(null);
  assert.deepEqual([r.speeds(), r.feed.events('a')], [[['A', null]], []]);
  r.feed.full(board(row('a')));
  r.wait(LOST_MS + 1);
  assert.deepEqual(r.speeds(), [['A', null]]);
});

test('party: contract and place only from who sends them; nothing stays after leaving', () => {
  const r = rig(member('a'), member('b'));
  const contract = { name: 'Haul', objective: 'Deliver 4 boxes' };
  r.feed.full(board(row('a', { contract, position: { source: 'telemetry', seenAt: iso(T0) } }), row('b')));
  assert.deepEqual([r.feed.contract('a'), r.feed.contract('b')], [contract, null]);
  assert.deepEqual(r.feed.positions().map((p) => p.name), ['A']);
  // Out of the party: gone at once, and the answer to a question asked before changes nothing.
  const socketSaysNo = rig(member('a'));
  socketSaysNo.feed.full(board(row('a', { contract })));
  socketSaysNo.noParty();
  socketSaysNo.feed.full(board(row('a', { contract })));
  const f = socketSaysNo.feed;
  assert.deepEqual([f.read().status, f.read().mates, f.contract('a'), f.positions(), f.events('a')], ['none', [], null, [], []]);
});

const HAUL = { name: 'Haul' };
const snap = (live: any) => ({ userId: live.userId, kind: 'snapshot', live });
function orgRig(tag: string, ...players: any[]) {
  const on = new Map<string, any>();
  let t = T0;
  const feed = commandFeed({ connected: true, on: (e, f) => on.set(e, f), off: (e) => on.delete(e), emit: () => {} }, { kind: 'org', tag }, () => t);
  const push = (ev: string, m?: any) => on.get(ev)?.(m);
  push('telemetryBoard', { ok: true, scope: 'org', tag, board: board(...players) });
  return { feed, push, wait: (ms: number) => (t += ms), says: (contracts: any, more: any = {}) => push('telemetryBoardContracts', { scope: 'org', tag, contracts, ...more }), of: (id = 'a') => feed.read().mates.find((m) => m.row.id === id)?.extra?.contract };
}

test('a shared contract stays over live snapshots and goes with a message without it', () => {
  const r = orgRig('ONE', row('a'), row('b'));
  r.says({ a: HAUL });
  for (let i = 0; i < 10; i++) {
    r.wait(1000);
    r.push('telemetryBoardUpdate', snap(row('a')));
    assert.deepEqual([r.of(), r.feed.contract('a')], [HAUL, HAUL]);
  }
  r.says({ x: HAUL }, { tag: 'TWO' }); // another board's set
  r.says({}, { scope: 'party' });
  assert.deepEqual(r.of(), HAUL);
  r.says({ b: HAUL });
  assert.deepEqual([r.of(), r.of('b'), r.feed.contract('a')], [undefined, HAUL, null]);
  r.says(undefined, { unknown: true }); // could not look: nothing stays up
  assert.equal(r.of('b'), undefined);
  r.push('telemetryBoardUpdate', snap(row('b', { contract: HAUL })));
  assert.equal(r.of('b'), undefined, 'and no row brings them back');
  r.says({ b: HAUL }); // the next answer that knows
  assert.deepEqual([r.of('b'), r.feed.contract('b')], [HAUL, HAUL]);
});

test('a contract goes when the person leaves the board, and with the board', () => {
  for (const old of [false, true]) {
    const r = orgRig('ONE', row('a', old ? { contract: HAUL } : {}), row('b'));
    if (!old) r.says({ a: HAUL });
    r.push('telemetryBoardUpdate', snap(row('a')));
    assert.deepEqual(r.of(), HAUL, 'an older server: what the board said stays until the next one');
    r.push('telemetryBoardShips', { scope: 'org', tag: 'ONE', ships: { b: null } });
    assert.deepEqual([r.of(), r.feed.contract('a')], [undefined, null]);
    r.push('telemetryBoard', { ok: false, scope: 'org', tag: 'ONE' });
    assert.equal(r.feed.contract('a'), null);
  }
});

test('party: the contract is the party board\'s own, and only while that keeps coming', () => {
  const r = rig(member('a'), member('b'));
  const carried = () => r.feed.read().mates.map((m) => m.extra?.contract);
  r.feed.full(board(row('a', { contract: HAUL })));
  assert.deepEqual(carried(), [HAUL, undefined]);
  r.feed.full(board(row('a')));
  assert.deepEqual(carried(), [undefined, undefined]);
  r.feed.full(board(row('a', { contract: HAUL })));
  r.wait(LOST_MS + 1);
  assert.deepEqual(carried(), [undefined, undefined]);
  r.feed.full(board(row('a', { contract: HAUL })));
  r.noParty();
  assert.equal(r.feed.contract('a'), null);
});

test('all orgs: the card has the contract whichever org it is shared with', () => {
  const [one, two] = [orgRig('ONE', row('a')), orgRig('TWO', row('a'))];
  two.says({ a: HAUL });
  const all = allFeeds([one.feed, two.feed]);
  const first = all.read().mates[0];
  assert.deepEqual([first.extra?.contract, all.contract('a'), one.of()], [HAUL, HAUL, undefined]);
  assert.equal(all.read().mates[0], first, 'nothing changed, the same card');
  two.says({});
  assert.equal(all.read().mates[0].extra?.contract, undefined);
});
