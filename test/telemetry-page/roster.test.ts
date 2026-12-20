/** Org and Party views (electron/modules/telemetry/page-roster.ts) with a fake server. Made-up players only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partyPeople, ROSTER_MS, TelemetryRoster } from '../../electron/modules/telemetry/page-roster';
import { rosterMessage, type Roster } from '../../shared/telemetry/roster-types';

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

test('org: the main org first, people who share, yourself left out, with ship and vitals', async () => {
  const t = setup();
  t.r.show(1, 'org', '', t.send);
  assert.equal(t.sent[0].status, 'loading');
  await t.flush();
  const r = t.last();
  assert.deepEqual([r.status, r.tag, r.title, r.orgs.map((o) => o.tag)], ['ready', 'WING', 'Wingmen', ['WING', 'TEST']]);
  assert.deepEqual(r.people.map((p) => [p.name, p.canOpen, p.health, p.heartRate]), [['Ava_Test', true, 60, 72], ['Ben_Test', true, 90, 72]]);
  assert.match(r.people[0].ship, /Cutlass/);
  assert.deepEqual([r.people[0].hull, r.people[0].shields, r.people[1].ship], [80, 50, '']);
  assert.equal([...t.timers.values()][0].ms, ROSTER_MS);
});

test('org: the picked org is asked; an org you are no longer in falls back to the main one', async () => {
  const t = setup();
  t.r.show(1, 'org', 'TEST', t.send);
  await t.flush();
  assert.deepEqual([t.last().tag, t.last().people.length], ['TEST', 0]);
  assert.match(rosterMessage(t.last(), 'org'), /^Nobody else in this org is sharing/);
  assert.ok(!t.calls.includes('/telemetry/board/org/WING'));
  t.r.show(1, 'org', 'GONE', t.send);
  await t.flush();
  assert.equal(t.last().tag, 'WING');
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
  assert.deepEqual([r.people[0].role, r.people[0].hull, r.people[0].shields], ['Pilot', 77, null]);
  assert.deepEqual(t.calls, ['/overlay/party/me']);
  assert.deepEqual(partyPeople({}), []);
});

test('every empty state says which one it is', async () => {
  const said = async (kind: 'org' | 'party', set: (t: ReturnType<typeof setup>) => void) => {
    const t = setup();
    set(t);
    t.r.show(1, kind, '', t.send);
    await t.flush();
    return rosterMessage(t.last(), kind);
  };
  assert.match(await said('org', (t) => t.signOut()), /^Sign in/);
  assert.match(await said('party', (t) => t.signOut()), /^Sign in/);
  assert.match(await said('org', (t) => (t.answers['/overlay/my-orgs'].body.orgs = [])), /not a verified member of an org/);
  assert.match(await said('org', (t) => (t.answers['/telemetry/board/org/WING'] = { status: 403, body: null })), /Only verified members/);
  assert.match(await said('party', () => {}), /not in a party/);
  assert.match(await said('party', (t) => (t.answers['/overlay/party/me'].body = { party: { name: 'P' }, roster: { members: [], ships: [] } })), /Nobody else is in your party/);
  for (const [kind, path] of [['org', '/telemetry/board/org/WING'], ['org', '/overlay/my-orgs'], ['party', '/overlay/party/me']] as const) {
    assert.match(await said(kind, (t) => (t.answers[path] = null)), /^No connection to VOIDLOG/);
    assert.match(await said(kind, (t) => (t.answers[path] = { status: 503, body: null })), /answered with an error \(503\)/);
  }
});

test('a missed update keeps the people and says so; 429 waits longer; a refusal drops them', async () => {
  const t = setup();
  t.r.show(1, 'org', '', t.send);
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
