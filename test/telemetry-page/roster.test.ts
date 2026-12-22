/** Org and Party views (electron/modules/telemetry/page-roster.ts) with a fake server. Made-up players only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orgPeople, partyPeople, ROSTER_MS, TelemetryRoster } from '../../electron/modules/telemetry/page-roster';
import { rosterMessage, rosterRows, type Roster } from '../../shared/telemetry/roster-types';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const iso = (ms = 0) => new Date(NOW - ms).toISOString();
const gauge = (current: number) => ({ current, max: 100 });
const live = (userId: string, username: string, x: any = {}) => ({ userId, username, clientId: '', capturedAt: iso(), receivedAt: iso(), snapshot: { actor: { vitals: { health: gauge(x.health ?? 90), oxygen: gauge(95), heart_rate: 72 }, state: {} }, ...(x.ship ? { vehicle: { state: { class_name: x.ship, name: `${x.ship}_900000001`, health: 0.8, shields: { level: 0.5, faces: [0.5] } } } } : {}) } });

function setup() {
  let signedIn = true;
  const answers: Record<string, any> = {
    '/overlay/my-orgs': { status: 200, body: { orgs: [{ tag: 'WING', name: 'Wingmen' }, { tag: 'TEST', name: 'Testers' }] } },
    '/telemetry/board/org/WING': { status: 200, body: { players: [live('u-ben', 'Ben_Test'), live('me', 'Me_Test'), live('u-ava', 'Ava_Test', { ship: 'DRAK_Cutlass_Black', health: 60 })], timeline: [] } },
    '/telemetry/board/org/TEST': { status: 200, body: { players: [], timeline: [] } },
    '/overlay/party/me': { status: 200, body: { party: null } },
  };
  const calls: string[] = [];
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let tid = 0;
  const sent: Roster[] = [];
  const r = new TelemetryRoster({
    isSignedIn: () => signedIn,
    selfId: () => 'me',
    now: () => NOW,
    get: async (p) => (calls.push(p), answers[p] === undefined ? { status: 404, body: null } : answers[p]),
    setTimer: (fn, ms) => (timers.set(++tid, { fn, ms }), tid),
    clearTimer: (t) => void timers.delete(t as number),
  });
  const flush = () => new Promise((f) => setTimeout(f, 0));
  const tick = async () => {
    const due = [...timers];
    timers.clear();
    due.forEach(([, t]) => t.fn());
    await flush();
  };
  return { r, answers, calls, timers, sent, flush, tick, send: (x: Roster) => void sent.push(x), last: () => sent.at(-1)!, signOut: () => (signedIn = false) };
}

test('org: one org picked, people who share, yourself left out, with ship and vitals', async () => {
  const t = setup();
  t.r.show(1, 'org', 'WING', t.send);
  assert.equal(t.sent[0].status, 'loading');
  await t.flush();
  const r = t.last();
  assert.deepEqual([r.status, r.tag, r.title, r.orgs.map((o) => o.tag)], ['ready', 'WING', 'Wingmen', ['WING', 'TEST']]);
  assert.deepEqual(r.people.map((p) => [p.name, p.canOpen, p.health, p.heartRate]), [['Ava_Test', true, 60, 72], ['Ben_Test', true, 90, 72]]);
  assert.match(r.people[0].ship, /Cutlass/);
  assert.deepEqual(r.ships.map((s) => [s.className, s.hull, s.shields, s.faces]), [['DRAK_Cutlass_Black', 80, 50, [50]]]);
  assert.deepEqual([r.people[0].shipKey, r.people[1].ship, r.people[1].shipKey], [r.ships[0].key, '', null]);
  assert.equal([...t.timers.values()][0].ms, ROSTER_MS);
});

test('org: the picked org is asked; an org you are no longer in falls back to all', async () => {
  const t = setup();
  t.r.show(1, 'org', 'TEST', t.send);
  await t.flush();
  assert.deepEqual([t.last().tag, t.last().people.length], ['TEST', 0]);
  assert.match(rosterMessage(t.last(), 'org'), /^Nobody else in this org is sharing/);
  assert.ok(!t.calls.includes('/telemetry/board/org/WING'));
  t.r.show(1, 'org', 'GONE', t.send);
  await t.flush();
  assert.deepEqual([t.last().tag, t.last().all], ['', true]);
});

test('party: live members, hurt ones, and those not live or not sharing; nobody can be opened; yourself left out', async () => {
  const t = setup();
  t.answers['/overlay/party/me'].body = {
    selfId: 'x1', party: { id: 'p', name: 'Test party' },
    roster: {
      members: [
        { userId: 'x1', name: 'Me_Test', status: 'foot', health: 100, o2: 100, shipKey: null },
        { userId: 'x2', name: 'Cy_Test', status: 'offline', health: null, o2: null, shipKey: null },
        { userId: 'x3', name: 'Ben_Test', status: 'downed', health: null, o2: 70, shipKey: null },
        { userId: 'x4', name: 'Ava_Test', status: 'ship', health: 88, o2: 99, shipKey: 'k', crewRole: 'PILOT' },
      ],
      ships: [{ key: 'k', className: 'DRAK_Cutlass_Black', name: 'DRAK_Cutlass_Black', hull: 77, shields: null, faces: [] }],
    },
  };
  t.r.show(1, 'party', '', t.send);
  await t.flush();
  const r = t.last();
  assert.deepEqual([r.status, r.title], ['ready', 'Test party']);
  assert.deepEqual(r.people.map((p) => [p.name, p.live, p.condition, p.canOpen]), [['Ava_Test', true, 'ok', false], ['Ben_Test', true, 'downed', false], ['Cy_Test', false, 'ok', false]]);
  assert.deepEqual([r.people[0].role, r.ships.map((s) => [s.hull, s.shields])], ['Pilot', [[77, null]]]);
  assert.deepEqual(t.calls, ['/overlay/party/me']);
  assert.deepEqual(partyPeople({}), { people: [], ships: [] });
});

test('every empty state says which one it is', async () => {
  const said = async (kind: 'org' | 'party', set: (t: ReturnType<typeof setup>) => void) => {
    const t = setup();
    set(t);
    t.r.show(1, kind, kind === 'org' ? 'WING' : '', t.send);
    await t.flush();
    return rosterMessage(t.last(), kind);
  };
  assert.match(await said('org', (t) => t.signOut()), /^Sign in/);
  assert.match(await said('party', (t) => t.signOut()), /^Sign in/);
  assert.match(await said('org', (t) => (t.answers['/overlay/my-orgs'].body.orgs = [])), /not a verified member of an org/);
  assert.match(await said('org', (t) => (t.answers['/telemetry/board/org/WING'] = { status: 403, body: null })), /Only verified members/);
  assert.match(await said('party', () => {}), /^Join a party in game with someone who uses VOIDLOG and they show up here/);
  assert.match(await said('party', (t) => (t.answers['/overlay/party/me'].body = { party: { name: 'P' }, roster: { members: [], ships: [] } })), /Nobody else is in your party/);
  for (const [kind, path] of [['org', '/telemetry/board/org/WING'], ['org', '/overlay/my-orgs'], ['party', '/overlay/party/me']] as const) {
    assert.match(await said(kind, (t) => (t.answers[path] = null)), /^No connection to VOIDLOG/);
    assert.match(await said(kind, (t) => (t.answers[path] = { status: 503, body: null })), /answered with an error \(503\)/);
  }
});

test('a missed update keeps the people and says so; 429 waits longer; a refusal drops them', async () => {
  const t = setup();
  t.r.show(1, 'org', 'WING', t.send);
  await t.flush();
  const board = '/telemetry/board/org/WING';
  t.answers[board] = null;
  await t.tick();
  assert.deepEqual([t.last().people.length, t.last().stale, rosterMessage(t.last(), 'org')], [2, true, '']);
  t.answers[board] = { status: 429, body: null };
  await t.tick();
  assert.deepEqual([t.last().people.length, [...t.timers.values()][0].ms], [2, 60_000]);
  t.answers[board] = { status: 403, body: null };
  await t.tick();
  assert.deepEqual([t.last().status, t.last().people.length], ['no-access', 0]);
});

test('hidden: nothing is asked; signed out: nothing stays', async () => {
  const t = setup();
  t.r.show(1, 'org', '', t.send);
  await t.flush();
  t.r.hide(1);
  const n = t.calls.length;
  await t.tick();
  assert.deepEqual([t.calls.length, t.timers.size], [n, 0]);
  t.r.show(1, 'org', '', t.send);
  await t.flush();
  t.signOut();
  t.r.reset();
  await t.flush();
  assert.deepEqual([t.last().status, t.last().people.length, t.last().orgs.length], ['signed-out', 0, 0]);
});

const WING = '/telemetry/board/org/WING';
const TEST = '/telemetry/board/org/TEST';
/** A row as the server sends it once it says who shares a ship. */
const aboard = (id: string, name: string, shipKey: string | undefined, role: string, x: any = {}) => {
  const l: any = live(id, name, { ship: 'RSI_Constellation_Andromeda', ...x });
  l.snapshot.actor.state.crew_role = `ACTOR_CREW_ROLE_${role}`;
  return { ...l, ...(shipKey ? { shipKey } : {}), receivedAt: iso(x.late ?? 0) };
};
const board = (...players: any[]) => ({ status: 200, body: { players, timeline: [] } });

test('all orgs: the default with more than one; each person once, with the orgs they share through', async () => {
  const t = setup();
  t.answers[TEST] = board(live('u-ben', 'Ben_Test'), live('u-cy', 'Cy_Test'));
  t.r.show(1, 'org', '', t.send);
  await t.flush();
  const r = t.last();
  assert.deepEqual([r.status, r.all, r.tag, r.missing, r.stale], ['ready', true, '', [], false]);
  assert.deepEqual(r.people.map((p) => [p.name, p.orgs, p.via]), [['Ava_Test', ['WING'], 'WING'], ['Ben_Test', ['WING', 'TEST'], 'WING'], ['Cy_Test', ['TEST'], 'TEST']]);
  assert.equal([...t.timers.values()][0].ms, ROSTER_MS);
  t.answers[WING] = board();
  t.answers[TEST] = board();
  await t.tick();
  assert.match(rosterMessage(t.last(), 'org'), /^Nobody else in your orgs is sharing/);
});

test('all orgs: with one org there is nothing to merge, that org is shown', async () => {
  const t = setup();
  t.answers['/overlay/my-orgs'].body.orgs.pop();
  t.r.show(1, 'org', '', t.send);
  await t.flush();
  assert.deepEqual([t.last().all, t.last().tag], [false, 'WING']);
});

test('all orgs: one that fails hides nobody, is named, and people open through an org that answers', async () => {
  const t = setup();
  t.answers[TEST] = board(live('u-ben', 'Ben_Test'));
  t.r.show(1, 'org', '', t.send);
  await t.flush();
  for (const bad of [null, { status: 503, body: null }]) {
    t.answers[WING] = bad;
    await t.tick();
    const r = t.last();
    assert.deepEqual([r.status, r.missing, r.people.map((p) => [p.name, p.via])], ['ready', ['WING'], [['Ava_Test', 'WING'], ['Ben_Test', 'TEST']]]);
  }
  t.answers[WING] = { status: 403, body: null }; // no longer a member: nobody from it stays, and it is not "missing"
  await t.tick();
  assert.deepEqual([t.last().missing, t.last().people.map((p) => [p.name, p.orgs])], [[], [['Ben_Test', ['TEST']]]]);
  t.answers[TEST] = { status: 403, body: null };
  await t.tick();
  assert.deepEqual([t.last().status, t.last().people.length], ['no-access', 0]);
});

test('all orgs: none answers -> the last people stay and it says so; 429 waits; 401 is signed out', async () => {
  const t = setup();
  t.r.show(1, 'org', '', t.send);
  await t.flush();
  t.answers[WING] = t.answers[TEST] = null;
  await t.tick();
  assert.deepEqual([t.last().status, t.last().stale, t.last().people.length, rosterMessage(t.last(), 'org')], ['offline', true, 2, '']);
  t.answers[WING] = { status: 429, body: null };
  t.answers[TEST] = board();
  await t.tick();
  assert.deepEqual([t.last().people.length, [...t.timers.values()][0].ms], [2, 60_000]);
  t.answers[TEST] = { status: 401, body: null };
  await t.tick();
  assert.deepEqual([t.last().status, t.last().people.length], ['signed-out', 0]);
});

test('all orgs: a slow org does not hold up the first list; many orgs are asked less often', async () => {
  const t = setup();
  let answer!: (x: any) => void;
  t.answers[TEST] = new Promise((r) => (answer = r));
  t.r.show(1, 'org', '', t.send);
  await t.flush();
  assert.deepEqual([t.last().status, t.last().people.length, t.timers.size], ['ready', 2, 0]);
  answer(board(live('u-cy', 'Cy_Test')));
  await t.flush();
  assert.deepEqual([t.last().people.length, t.timers.size], [3, 1]);
  const many = setup();
  many.answers['/overlay/my-orgs'].body.orgs = Array.from({ length: 11 }, (_, i) => ({ tag: `ORG${i}`, name: `Org ${i}` }));
  many.r.show(1, 'org', '', many.send);
  await many.flush();
  assert.equal([...many.timers.values()][0].ms, ROSTER_MS * 3);
});

test('a ship: its crew together across orgs, pilot first, newest reading; nobody is put together by a guess', () => {
  const wing = { tag: 'WING', body: { players: [aboard('u-gus', 'Gus_Test', 'k1', 'TURRET', { late: 4000 }), aboard('u-solo', 'Solo_Test', undefined, 'PILOT'), live('u-foot', 'Foot_Test')] } };
  const other = { tag: 'TEST', body: { players: [aboard('u-ava', 'Ava_Test', 'k1', 'PILOT'), aboard('u-two', 'Two_Test', undefined, 'PILOT')] } };
  other.body.players[0].snapshot.vehicle.state.health = 0.33;
  const r = orgPeople([wing, other], 'me', NOW);
  const rows = rosterRows(r).map((x) => (x.ship ? [x.ship.hull, x.crew.map((p) => p.name)] : x.person.name));
  assert.deepEqual(rows, [[33, ['Ava_Test', 'Gus_Test']], [80, ['Solo_Test']], [80, ['Two_Test']], 'Foot_Test']);
});

test('you are listed only with somebody in your ship, and cannot be opened', () => {
  const body = (mine: string) => ({ players: [aboard('me', 'Me_Test', mine, 'PILOT'), aboard('u-gus', 'Gus_Test', 'k1', 'TURRET')] });
  const named = (mine: string) => orgPeople([{ tag: 'WING', body: body(mine) }], 'me', NOW).people.map((p) => [p.name, !!p.self, p.canOpen]);
  assert.deepEqual(named('k1'), [['Gus_Test', false, true], ['Me_Test', true, false]]);
  assert.deepEqual(named('k2'), [['Gus_Test', false, true]]);
});

test('dead: out of the ship, on their own card; downed: still among the crew', () => {
  const event = (userId: string, type: string) => ({ id: userId, userId, type, at: iso(5000), summary: '' });
  const players = [aboard('u-a', 'A_Test', 'k', 'PILOT', { health: 0 }), aboard('u-b', 'B_Test', 'k', 'TURRET', { health: 0 })];
  const r = orgPeople([{ tag: 'WING', body: { players, timeline: [event('u-a', 'player_dead'), event('u-b', 'player_downed')] } }], 'me', NOW);
  const rows = rosterRows(r);
  assert.deepEqual(rows.map((x) => (x.ship ? x.crew.map((p) => [p.name, p.condition]) : [x.person.name, x.person.condition])), [[['B_Test', 'downed']], ['A_Test', 'dead']]);
});

test('two boards that key one crew differently still show one ship; a different ship or an old reading is not joined', () => {
  const at = (late: number) => ({ late });
  // WING sees Ava + Gus (key a1); TEST sees Gus + Cy (key b7): Gus is in both, so it is one crew.
  const wing = { tag: 'WING', body: { players: [aboard('u-ava', 'Ava_Test', 'a1', 'PILOT'), aboard('u-gus', 'Gus_Test', 'a1', 'TURRET')] } };
  const test = { tag: 'TEST', body: { players: [aboard('u-gus', 'Gus_Test', 'b7', 'TURRET'), aboard('u-cy', 'Cy_Test', 'b7', 'COPILOT')] } };
  const crews = (boards: any[]) => rosterRows(orgPeople(boards, 'me', NOW)).flatMap((x) => (x.ship ? [x.crew.map((p) => p.name)] : []));
  assert.deepEqual(crews([wing, test]), [['Ava_Test', 'Cy_Test', 'Gus_Test']]);
  // Gus seen a minute earlier on TEST: that reading may be another ship, so nothing is joined.
  const old = { tag: 'TEST', body: { players: [aboard('u-gus', 'Gus_Test', 'b7', 'TURRET', at(60_000)), aboard('u-cy', 'Cy_Test', 'b7', 'COPILOT')] } };
  assert.deepEqual(crews([wing, old]), [['Ava_Test', 'Gus_Test'], ['Cy_Test']]);
  // Gus in another class of ship on TEST: not joined either.
  const other = structuredClone(test);
  other.body.players[0].snapshot.vehicle.state.class_name = 'AEGS_Gladius';
  assert.deepEqual(crews([wing, other]), [['Ava_Test', 'Gus_Test'], ['Cy_Test']]);
});
