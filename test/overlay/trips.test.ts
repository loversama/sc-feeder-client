import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OverlayTrips } from '../../electron/modules/overlay/party-overlay-trips';
import { sanitizePartyOverlaySetting, PARTY_OVERLAY_DEFAULTS } from '../../electron/modules/overlay/party-overlay-settings';
import type { OverlaySectionState } from '../../shared/overlay/overlay-sections';
import type { Trip } from '../../shared/telemetry/trip';

const section = (members: any[]): OverlaySectionState => ({ source: { scope: 'party', id: 'p', label: 'Party' }, selfId: 'me', layout: null, roster: { scope: 'party', id: 'p', generatedAt: '', ships: [], members } });
const aboard = (userId: string, name: string) => ({ userId, name, status: 'ship' as const, health: 100, o2: 100, shipKey: 's1' });
const T0 = Date.parse('2026-01-01T12:00:00Z');
const answer = (trip: object | null, at = T0) => ({ status: 200, body: { generatedAt: new Date(at).toISOString(), people: [{ name: 'Kit', position: { seenAt: new Date(at).toISOString(), ...(trip ? { trip: { id: 't', startedAt: new Date(T0).toISOString(), updatedAt: new Date(at).toISOString(), to: { id: 'z', name: 'Port Tressler' }, ...trip } } : {}) } }] } });

function make(next: () => { status: number; body: any } | null) {
  const asked: string[] = [];
  const pushed: Array<Record<string, Trip>> = [];
  const t = new OverlayTrips({ get: async (p) => (asked.push(p), next()), push: (x) => pushed.push(x), now: () => T0 });
  return { t, asked, pushed };
}
const settle = () => new Promise((r) => setImmediate(r));

test('shared jumps: nobody else aboard = nothing is asked', async () => {
  const { t, asked } = make(() => answer(null));
  t.watch([section([aboard('me', 'Me'), { userId: 'a', name: 'Kit', status: 'foot', health: 1, o2: 1, shipKey: null }])]);
  await settle();
  assert.deepEqual(asked, []);
});

test('shared jumps: lining up, travelling, cut short; gone with whoever stops sharing', async () => {
  let res = answer({ phase: 'planned' });
  const { t, asked } = make(() => res);
  const shown = [section([aboard('a', 'Kit')])];
  t.watch(shown);
  await settle();
  assert.deepEqual(asked, ['/starmap/people?scope=party']);
  assert.equal(t.trips['party:p:s1'].stage, 'aligning');
  res = answer({ phase: 'travelling', etaSeconds: 40, remainingM: 5e8, totalM: 1e9 });
  await t.poll();
  assert.equal(t.trips['party:p:s1'].stage, 'travelling');
  assert.equal(t.trips['party:p:s1'].progress, 0.5);
  res = answer({ phase: 'cancelled', remainingM: 4e8 });
  await t.poll();
  assert.equal(t.trips['party:p:s1'].stage, 'interrupted');
  res = answer(null);
  await t.poll();
  assert.deepEqual(t.trips, {});
  res = answer({ phase: 'travelling', etaSeconds: 40 });
  await t.poll();
  t.watch([section([])]);
  assert.deepEqual(t.trips, {}, 'at once, without asking');
  t.watch(null);
});

test('shared jumps: a line-up that was called off shows nothing; a refusal drops what was held', async () => {
  let res: { status: number; body: any } = answer({ phase: 'planned' });
  const { t } = make(() => res);
  t.watch([section([aboard('a', 'Kit')])]);
  await settle();
  res = answer({ phase: 'cancelled' });
  await t.poll();
  assert.deepEqual(t.trips, {});
  res = answer({ phase: 'travelling' });
  await t.poll();
  res = { status: 403, body: null };
  await t.poll();
  assert.deepEqual(t.trips, {});
  t.watch(null);
});

test('shared jumps: the party is asked on top of three orgs, none of them loses its own', async () => {
  const org = (id: string): OverlaySectionState => ({ ...section([aboard('a', 'Kit')]), source: { scope: 'org', id, label: id } });
  const { t, asked } = make(() => answer(null));
  t.watch([section([aboard('a', 'Kit')]), org('AAA'), org('BBB'), org('CCC'), org('DDD')]);
  await settle();
  assert.deepEqual(asked, ['/starmap/people?scope=party', '/starmap/people?scope=org&tag=AAA', '/starmap/people?scope=org&tag=BBB', '/starmap/people?scope=org&tag=CCC']);
  t.watch(null);
});

test('effects setting: on by default, only the three words', () => {
  assert.equal(PARTY_OVERLAY_DEFAULTS.partyOverlayEffects, 'on');
  assert.equal(sanitizePartyOverlaySetting('partyOverlayEffects', 'calm'), 'calm');
  assert.equal(sanitizePartyOverlaySetting('partyOverlayEffects', 'loud'), undefined);
});
