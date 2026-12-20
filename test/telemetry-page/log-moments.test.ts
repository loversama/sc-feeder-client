/**
 * Game.log moments on the Telemetry page: which rows, what they say, and the cause of a balance change.
 * Made-up values.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { LogMoments, logMoment, withBalanceCauses, LOG_MOMENTS_MAX } from '../../electron/modules/telemetry/log-moments';
import { TelemetryPageFeed, type FeedSource } from '../../electron/modules/telemetry/page-feed';
import { eventView } from '../../shared/telemetry/live-model';
import type { KillEvent } from '../../shared/types';
import type { PageEvent, TelemetryPageFrame } from '../../shared/telemetry/page-types';

const T0 = Date.parse('2026-11-30T14:12:35.000Z');
const iso = (ms: number) => new Date(T0 + ms).toISOString();
const local = { source: { local: true, server: false, external: false } };
const row = (over: Partial<KillEvent>): KillEvent =>
  ({ id: 'x', timestamp: iso(0), killers: [], victims: [], deathType: 'Unknown', eventDescription: '', isPlayerInvolved: true, metadata: local, ...over }) as KillEvent;
const contract = row({ id: 'mission_complete_m1', eventType: 'mission_complete', missionName: 'Sample Bounty Sweep', eventDescription: 'Contract Complete: Sample Bounty Sweep' });
const claim = row({ id: 'claim_1', eventType: 'hangar', timestamp: iso(60_000), eventData: { action: 'insurance_claim', expedited: false } });
const balance = (ms: number, delta: number): PageEvent => ({
  id: `b${ms}`, type: 'balance_changed', at: iso(ms), severity: 'info', summary: `aUEC ${delta >= 0 ? '+' : ''}${delta.toLocaleString('en-US')}`, data: { delta, localOnly: true },
});

test('own Game.log rows become timeline lines; deaths, other sources and noise do not', () => {
  const m = logMoment(contract)!;
  assert.equal(m.type, 'log_mission_complete');
  assert.equal(m.data?.tag, 'Contract');
  assert.match(m.summary, /^Sample Bounty Sweep: Contract complete/);
  assert.equal(m.at, contract.timestamp);
  const v = eventView({ ...m, userId: 'me' });
  assert.equal(v.tag, 'Contract');
  assert.match(v.text, /Sample Bounty Sweep/);

  assert.equal(logMoment({ ...contract, metadata: { source: { local: false, server: true, external: true } } } as KillEvent), null, 'a server or org copy is not this PC');
  assert.equal(logMoment(row({ eventType: undefined, killers: ['Environment'], victims: ['TestPilot'], deathType: 'Collision' })), null, 'deaths: telemetry tells them');
  assert.equal(logMoment(row({ eventType: 'voip_channel', eventData: { action: 'joined' } })), null);
  assert.equal(logMoment(row({ eventType: 'location_change', eventData: { zoneType: 'armistice', action: 'enter' } })), null, 'zone flapping stays out');
  assert.equal(logMoment(row({ eventType: 'quantum_travel', eventData: { phase: 'selected' } })), null, 'an unnamed plan says nothing');
  assert.ok(logMoment(row({ eventType: 'quantum_travel', eventData: { phase: 'arrived', durationSec: 228 } })));
  assert.equal(logMoment(claim)!.data?.action, 'insurance_claim');
});

test('a row that updates (the title arrives) replaces its line; an unchanged one is no news', () => {
  const lm = new LogMoments({ now: () => T0 });
  assert.ok(lm.add({ ...contract, missionName: undefined, eventDescription: 'Contract Complete' }));
  const rev = lm.eventsRev;
  assert.ok(lm.add(contract));
  assert.equal(lm.events.length, 1);
  assert.match(lm.events[0].summary, /Sample Bounty Sweep/);
  assert.equal(lm.add(contract), false);
  assert.equal(lm.eventsRev, rev + 1);
  for (let i = 0; i < LOG_MOMENTS_MAX + 20; i++) lm.add(row({ id: `r${i}`, eventType: 'reward_earned', timestamp: iso(i * 1000), eventData: { reward: `Scrip ${i}` } }));
  assert.equal(lm.events.length, LOG_MOMENTS_MAX);
  assert.ok(Date.parse(lm.events[0].at) >= Date.parse(lm.events[1].at), 'newest first');
});

test('a balance change says what it was for, only when a money moment is right before it', () => {
  const moments = [logMoment(contract)!, logMoment(claim)!];
  const before = [balance(1100, 8200), balance(61_300, -12_500), balance(30_000, -7), balance(-5000, 500)];
  const out = withBalanceCauses(before, moments);
  assert.equal(out[0].summary, 'aUEC +8,200 · contract reward: Sample Bounty Sweep');
  assert.equal(out[0].context?.cause, 'contract reward: Sample Bounty Sweep');
  assert.equal(out[1].summary, 'aUEC -12,500 · insurance claim');
  assert.equal(out[2].summary, 'aUEC -7', 'nothing near it: no guess');
  assert.equal(out[3].summary, 'aUEC +500', 'money that moved long before the moment is not its cause');
  assert.equal(before[0].summary, 'aUEC +8,200', 'the telemetry records themselves are not changed');
});

test('page feed: moments join the timeline, are sent only when they change, and start no timer of their own', async () => {
  const em = new EventEmitter();
  const lm = new LogMoments({ now: () => T0 });
  const src = Object.assign(em, {
    status: 'streaming',
    state: { section: () => undefined, fps: () => 0, lastFrameAt: 0 },
    recentEvents: [balance(1100, 8200)],
    log: lm,
  }) as unknown as FeedSource;
  const feed = new TelemetryPageFeed({ source: src, intervalMs: 20 });
  assert.equal(feed.running, false);
  const got: TelemetryPageFrame[] = [];
  feed.subscribe(1, (f) => got.push(f), true);
  assert.deepEqual(got[0].events!.map((e) => e.type), ['balance_changed']);
  lm.add(contract);
  feed.logChanged();
  await new Promise((r) => setTimeout(r, 60));
  const withEvents = got.filter((f) => f.events);
  assert.equal(withEvents.length, 2, 'one re-send for the change');
  const last = withEvents.at(-1)!.events!;
  assert.deepEqual(last.map((e) => e.type), ['balance_changed', 'log_mission_complete']);
  assert.match(last[0].summary, /contract reward: Sample Bounty Sweep/);
  feed.stop();
});

test('the currency keeps its name in the timeline', () => {
  assert.equal(eventView({ ...balance(0, 8200), userId: 'me' }).text, 'aUEC +8,200');
});

test("rows from another session (a backup scan, an old log read again) stay out", () => {
  const lm = new LogMoments({ now: () => T0 + 7 * 3600_000 });
  assert.equal(lm.add(contract), false);
  assert.equal(lm.events.length, 0);
});

test('the session starts with the telemetry stream, not with older Game.log moments', async () => {
  const { sessionStats } = await import('../../shared/telemetry/live-model');
  const ev = [{ ...balance(0, 1), userId: 'me' }, { ...logMoment({ ...contract, timestamp: iso(-3600_000) })!, userId: 'me' }];
  assert.equal(sessionStats(ev as any).since, iso(0));
});
