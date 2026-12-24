import test from 'node:test';
import assert from 'node:assert/strict';
import { allCameras, allFeeds } from '../../src/telemetry/cams/rules/all';
import { camFeed } from '../../src/telemetry/cams/rules/cams';
import { commandFeed, type SocketLike } from '../../src/telemetry/cams/rules/feed';
import { effective, marked, pick, saved, sourcesOf } from '../../src/telemetry/cams/rules/rooms';

const T0 = Date.parse('2026-12-22T20:00:00Z');
const iso = new Date(T0).toISOString();
const ORGS = ['AAA', 'BBB'];

function rig(roster?: unknown) {
  const on = new Map<string, Set<any>>();
  const sent: any[] = [];
  let party = roster;
  const socket: SocketLike = {
    connected: true,
    on: (ev, fn) => (on.get(ev) ?? on.set(ev, new Set()).get(ev)!).add(fn),
    off: (ev, fn) => on.get(ev)?.delete(fn),
    emit: (ev, a) => {
      sent.push([ev, a]);
      if (ev === 'subscribe_party_board' && typeof a === 'function') a(party ? { ok: true, selfId: 'p-me', roster: party } : { ok: false, error: 'no-party' });
    },
  };
  return { socket, sent, push: (ev: string, m: any) => on.get(ev)?.forEach((fn) => fn(m)), join: (r: unknown) => (party = r) };
}
const member = (userId: string, name: string, shipKey: string | null = null) => ({ userId, name, status: shipKey ? 'ship' : 'foot', health: 90, o2: 100, shipKey, heartRate: 70 });
const PARTY = { id: 'p', members: [member('p-ann', 'Ann', 'pk'), member('p-bo', 'Bo')], ships: [{ key: 'pk', className: 'DRAK_Cutlass_Black', name: 'Cutlass', hull: 80, shields: 50 }] };
const row = (userId: string, username: string, extra: object = {}) => ({ userId, username, clientId: '', capturedAt: iso, receivedAt: iso, snapshot: { vehicle: { state: { class_name: 'DRAK_Cutlass_Black', name: 'Cutlass', health: 0.8 } } }, ...extra });
const board = (tag: string, players: unknown[]) => ({ ok: true, scope: 'org', tag, board: { generatedAt: iso, players, timeline: [] } });

test('tabs: alone from All, then added and taken away; none left is All again', () => {
  let p = pick([], 'party', ORGS);
  assert.deepEqual(p, ['party']);
  p = pick(p, 'org:BBB', ORGS);
  assert.deepEqual(p, ['party', 'org:BBB']);
  p = pick(p, 'party', ORGS);
  assert.deepEqual(p, ['org:BBB']);
  p = pick(p, 'org:BBB', ORGS);
  assert.deepEqual([p, marked(p, ORGS)], [[], ['all']]);
  p = pick(['party'], 'orgs', ORGS);
  assert.deepEqual([p, marked(p, ORGS)], [['party', 'org:AAA', 'org:BBB'], ['party', 'org:AAA', 'org:BBB', 'orgs']]);
  assert.deepEqual(pick(p, 'orgs', ORGS), ['party']);
  assert.deepEqual(pick(p, 'all', ORGS), []);
});

test('tabs: what was saved stays, what is gone does not count', () => {
  assert.deepEqual(saved(null, null, ORGS), [], 'never picked: All');
  assert.deepEqual(saved(null, 'org:AAA', ORGS), ['org:AAA']);
  assert.deepEqual(saved(null, 'all', ORGS), ['org:AAA', 'org:BBB']);
  assert.deepEqual(saved('[]', 'org:AAA', ORGS), []);
  assert.deepEqual(effective(['party'], ORGS, false), [], 'the party ended: All, not nothing');
  assert.deepEqual(effective(['party', 'org:CCC', 'org:AAA'], ORGS, true), ['party', 'org:AAA']);
  assert.deepEqual(sourcesOf([], ORGS), [{ kind: 'party' }, { kind: 'org', tag: 'AAA' }, { kind: 'org', tag: 'BBB' }]);
  assert.deepEqual(sourcesOf(['org:BBB'], ORGS), [{ kind: 'org', tag: 'BBB' }]);
});

test('party and org: nobody twice, the readings of whoever says more, and one ship', () => {
  const r = rig(PARTY);
  const feed = allFeeds([commandFeed(r.socket, { kind: 'party' }, () => T0), commandFeed(r.socket, { kind: 'org', tag: 'AAA' }, () => T0)]);
  r.push('telemetryBoard', board('AAA', [row('u-ann', 'Ann', { shipKey: 'ok', gear: { slots: {} } }), row('u-cy', 'Cy', { shipKey: 'ok' })]));
  const view = feed.read();
  assert.equal(view.status, 'live');
  assert.deepEqual(view.mates.map((m) => m.row.id).sort(), ['p-ann', 'p-bo', 'u-cy']);
  const ann = view.mates.find((m) => m.row.id === 'p-ann')!;
  assert.deepEqual([ann.person.id, ann.basic ?? false, !!ann.extra?.gear], ['p-ann', false, true]);
  assert.equal(view.keys['p-ann'], view.keys['u-cy'], 'aboard the same ship, though only Ann is in both');
  assert.equal(feed.who!().same.get('u-ann'), 'p-ann');
  assert.equal(feed.read().mates.find((m) => m.row.id === 'p-ann'), ann, 'the same object while nothing changes');
  feed.stop();
});

test('party and org: a party that begins and ends while both are shown', () => {
  const r = rig();
  const feed = allFeeds([commandFeed(r.socket, { kind: 'party' }, () => T0), commandFeed(r.socket, { kind: 'org', tag: 'AAA' }, () => T0)]);
  r.push('telemetryBoard', board('AAA', [row('u-cy', 'Cy')]));
  const ids = () => feed.read().mates.map((m) => m.row.id).sort();
  assert.deepEqual([feed.read().status, ids()], ['live', ['u-cy']]);
  r.join(PARTY);
  r.push('overlay_party_available', {});
  assert.deepEqual(ids(), ['p-ann', 'p-bo', 'u-cy']);
  r.join(undefined);
  r.push('overlay_party', null);
  assert.deepEqual([feed.read().status, ids()], ['live', ['u-cy']]);
  feed.stop();
});

test('cams: from the group that has one, once, under the id the wall shows', async () => {
  const r = rig();
  const frames = (who: Array<[string, string]>) => ({ frames: who.map(([userId, username]) => ({ userId, username, ageMs: 100, live: true })) });
  const asked: string[] = [];
  const fetchers = {
    json: async (p: string) => frames(p.endsWith('party') ? [['p-bo', 'Bo']] : [['u-bo', 'Bo'], ['u-ann', 'Ann']]),
    blob: async (p: string) => (asked.push(p), new Blob(['x'])),
  };
  const who = { same: new Map<string, string>(), names: new Map([['ann', 'p-ann'], ['bo', 'p-bo']]) };
  const cameras = allCameras([camFeed(r.socket, { kind: 'party' }, fetchers, null, () => T0), camFeed(r.socket, { kind: 'org', tag: 'AAA' }, fetchers, null, () => T0)], () => who);
  const settle = () => new Promise((done) => setImmediate(done));
  await settle();
  cameras.read();
  cameras.show(['p-ann', 'p-bo'], null);
  await settle();
  const got = cameras.read();
  assert.deepEqual([...got.names.keys()].sort(), ['p-ann', 'p-bo'], 'two people, two cams');
  assert.deepEqual([...got.cams.keys()].sort(), ['p-ann', 'p-bo']);
  assert.ok(asked.some((p) => p.includes('/party/') && p.includes('p-bo')), "Bo's from the party");
  assert.ok(asked.some((p) => p.includes('/org/AAA/') && p.includes('u-ann')), "Ann's from the org, which alone has it");
  assert.ok(!asked.some((p) => p.includes('u-bo')), 'nobody is fetched twice');
  cameras.stop();
});
