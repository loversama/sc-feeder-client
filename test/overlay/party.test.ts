/** The party overlay: its own switch, one window with the orgs, the player's own log. Names below are made up. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PartyOverlayFeed, PARTY_HOLD_MS, type PartyOverlayState } from '../../electron/modules/overlay/party-overlay-feed';
import { PARTY_OVERLAY_DEFAULTS, runPartyOverlayMigration, runPartyOverlaySplit, type PartyOverlaySettings } from '../../electron/modules/overlay/party-overlay-settings';
import { createLogParty, type LogParty } from '../../shared/overlay/log-party';
import { partyView, NOTICE_MS } from '../../shared/overlay/party-view';
import type { OverlaySectionState } from '../../shared/overlay/overlay-sections';

// ---- settings ----
const store = (init: Record<string, unknown>) => {
  const m = new Map(Object.entries(init));
  return { m, get: (k: string) => m.get(k), set: (k: string, v: unknown) => void m.set(k, v) };
};
/** Both migrations in the app's order; a key never stored reads as its default. */
const start = (s: ReturnType<typeof store>) => {
  runPartyOverlayMigration(s);
  runPartyOverlaySplit(s);
  return { org: s.m.get('partyOverlayEnabled') ?? PARTY_OVERLAY_DEFAULTS.partyOverlayEnabled, party: s.m.get('partyOverlayPartyEnabled') ?? PARTY_OVERLAY_DEFAULTS.partyOverlayPartyEnabled };
};
const migrated = { partyOverlayDefaultOnMigrated: true };

test('after the update the party overlay is on for everybody; the org overlay keeps its own choice', () => {
  assert.deepEqual(start(store({})), { org: true, party: true }, 'fresh install');
  assert.deepEqual(start(store({ ...migrated, partyOverlayEnabled: true, partyOverlaySource: 'org' })), { org: true, party: true });
  assert.deepEqual(start(store({ ...migrated, partyOverlayEnabled: false, partyOverlayEnabledTouched: true, partyOverlaySource: 'org' })), { org: false, party: true }, 'switched off before: party on all the same');
  assert.deepEqual(start(store({ ...migrated, partyOverlayEnabled: true, partyOverlaySource: 'party' })), { org: false, party: true }, 'had chosen Party: no org list');
});

test('the split happens once: an org overlay switched on again stays on', () => {
  const s = store({ ...migrated, partyOverlayEnabled: true, partyOverlaySource: 'party' });
  assert.equal(runPartyOverlaySplit(s), true);
  s.set('partyOverlayEnabled', true);
  assert.equal(runPartyOverlaySplit(s), false);
  assert.equal(start(s).org, true);
  // and the old default-on migration cannot bring it back for somebody coming from before it
  const old = store({ partyOverlaySource: 'party' });
  runPartyOverlaySplit(old);
  runPartyOverlayMigration(old);
  assert.equal(old.m.get('partyOverlayEnabled'), false);
});

// ---- the own log ----
const T0 = Date.parse('2026-01-01T12:00:00.000Z');
const ts = (ms: number) => new Date(T0 + ms).toISOString();
const notice = (ms: number, title: string, body?: string) =>
  body === undefined
    ? [`<${ts(ms)}> [Notice] <SHUDEvent_OnNotification> Added notification "${title}: " [1] to queue. New queue size: 1`]
    : [`<${ts(ms)}> [Notice] <SHUDEvent_OnNotification> Added notification "${title}`, `<${ts(ms)}> ${body}: " [1] to queue. New queue size: 1`];
const marker = (ms: number, id: string) => `<${ts(ms)}> [Notice] <CPartyMarkerComponent RWES> Streamed in party marker id 7. TrackedEntityId: ${id} [Team_GameServices]`;
const login = `<${ts(0)}> [Notice] <AccountLoginCharacterStatus_Character> Character: geid 1000001 - accountId 5 - name Test_Me - state STATE_CURRENT`;
const self = `<${ts(0)}> [Notice] <SubscribeToPlayerSocial> Subscribing to player 1000001 social topics`;
const joinedParty = (ms: number) => notice(ms, 'You have joined', '  party');
const invite = (ms: number, who: string) => notice(ms, who, 'Party Invite Received: Accept Invitation?');
const newMember = (ms: number, who: string) => notice(ms, 'New Member Joined', `${who} has joined the party.`);
const hasLeft = (ms: number, who: string) => notice(ms, 'Member Left', `${who} has left the party.`);
function read(...lines: (string | string[])[]) {
  const t = createLogParty();
  for (const l of lines.flat()) t.line(l);
  return t;
}
const names = (p: LogParty) => p.names;

test('own log: the one who invited, later members, markers as a count; never the player', () => {
  const t = read(login, self, invite(1000, 'Test_Ava'), joinedParty(9000), marker(9100, '1000001'), marker(9200, '2000001'), marker(9300, '2000002'), newMember(60_000, 'Test_Bo'), marker(60_100, '2000003'), newMember(61_000, 'Test_Me'));
  assert.deepEqual(names(t.state()), ['Test_Ava', 'Test_Bo']);
  assert.equal(t.state().marked, 3);
  assert.deepEqual(t.state().events.map((e) => [e.kind, e.name]), [['joined', 'Test_Bo']]);
});

test('own log: two different inviters = no name; an invite alone is no party', () => {
  assert.deepEqual(names(read(login, invite(1, 'Test_Ava'), invite(2, 'Test_Bo'), joinedParty(3000)).state()), []);
  assert.deepEqual(names(read(login, invite(1, 'Test_Ava')).state()), []);
});

test('own log: who left goes, their marker too; kicked, disbanded and a new party end it', () => {
  const lines = [login, self, invite(1000, 'Test_Ava'), joinedParty(9000), marker(9100, '2000001'), newMember(60_000, 'Test_Bo'), marker(60_100, '2000002')];
  const t = read(...lines, hasLeft(90_000, 'Test_Bo'));
  assert.deepEqual([names(t.state()), t.state().marked, t.state().left], [['Test_Ava'], 1, ['test_bo']]);
  assert.deepEqual(t.state().events.map((e) => e.kind), ['joined', 'left']);
  const out = read(...lines, notice(90_000, 'You have left the party'));
  assert.deepEqual(out.state(), { names: [], left: [], marked: 0, events: [] });
  assert.deepEqual(read(...lines, notice(90_000, 'You have been kicked from the party')).state().names, []);
  const disbanded = read(...lines, hasLeft(90_000, 'Test_Bo'), notice(90_001, 'Party Disbanded'));
  assert.deepEqual([names(disbanded.state()), disbanded.state().marked, disbanded.state().events.at(-1)?.kind], [[], 0, 'left'], 'the "left" line survives the party ending');
  t.reset();
  assert.deepEqual(t.state(), { names: [], left: [], marked: 0, events: [] }, 'another Game.log');
});

test('own log: members already there when you join are not announced', () => {
  const t = read(login, invite(1000, 'Test_Ava'), joinedParty(9000), newMember(9500, 'Test_Bo'), notice(9600, 'Party', 'Test_Cy connected.'));
  assert.deepEqual(names(t.state()), ['Test_Ava', 'Test_Bo', 'Test_Cy']);
  assert.deepEqual(t.state().events, []);
});

// ---- the view ----
const member = (userId: string, name: string, status = 'foot') => ({ userId, name, status: status as any, health: 90, o2: 100, shipKey: null });
const room = (members: ReturnType<typeof member>[]): OverlaySectionState => ({ source: { scope: 'party', id: 'g1', label: 'Party' }, selfId: 'me', layout: null, roster: { scope: 'party', id: 'g1', generatedAt: 'x', members, ships: [] } });
const log = (over: Partial<LogParty> = {}): LogParty => ({ names: [], left: [], marked: 0, events: [], ...over });

test('view: not in a party = nothing', () => {
  assert.equal(partyView(null, null, [], 0), null);
  assert.equal(partyView(null, log(), [], 0), null);
  assert.equal(partyView(room([member('me', 'Test_Me')]), log(), [], 0), null);
});

test('view: telemetry members as cards, the others by name, the rest as a number', () => {
  const v = partyView(room([member('me', 'Test_Me'), member('a', 'Test_Ava'), member('b', 'Test_Bo', 'offline')]), log({ names: ['test_ava', 'Test_Cy'], marked: 4 }), [], 0)!;
  assert.deepEqual(v.roster!.members.map((m) => m.name), ['Test_Me', 'Test_Ava']);
  assert.deepEqual(v.quiet.map((q) => q.name), ['Test_Bo', 'Test_Cy']);
  assert.equal(v.more, 1);
  assert.equal(v.size, 5);
});

test('view: without the server, the log alone', () => {
  const v = partyView(null, log({ marked: 2 }), [], 0)!;
  assert.deepEqual([v.roster, v.quiet, v.more, v.size], [null, [], 2, 3]);
});

test('view: who the log says left is gone, also while the server still lists them; an org card moves up', () => {
  const org: OverlaySectionState = { source: { scope: 'org', id: 'VOID', label: '[VOID]' }, selfId: null, layout: null, roster: { scope: 'org', id: 'VOID', generatedAt: 'x', ships: [], members: [member('o1', 'Test_Cy')] } };
  const v = partyView(room([member('me', 'Test_Me'), member('a', 'Test_Ava'), member('b', 'Test_Bo')]), log({ names: ['Test_Cy'], left: ['test_bo'] }), [org], 0)!;
  assert.deepEqual(v.roster!.members.map((m) => m.name), ['Test_Me', 'Test_Ava', 'Test_Cy']);
  assert.deepEqual(v.quiet, []);
  assert.ok(v.listed.includes('test_cy'));
});

test('view: a notice runs about 6 seconds from when it is first shown; old lines are not announced', () => {
  const shown = new Map<number, number>();
  const events = [{ id: 1, kind: 'joined' as const, name: 'Test_Bo', at: 100_000 }, { id: 2, kind: 'left' as const, name: 'Test_Ava', at: 1000 }];
  const v = partyView(null, log({ events }), [], 101_000, shown)!;
  assert.deepEqual(v.notices.map((n) => n.name), ['Test_Bo']);
  assert.equal(partyView(null, log({ events }), [], 101_000 + NOTICE_MS - 1, shown)!.notices.length, 1);
  assert.equal(partyView(null, log({ events }), [], 101_000 + NOTICE_MS, shown), null);
});

test('view: telemetry that merely stops is not a leave', () => {
  const shown = new Map<number, number>();
  const v = partyView(room([member('me', 'Test_Me'), member('a', 'Test_Ava', 'offline')]), log(), [], 0, shown)!;
  assert.deepEqual([v.quiet.map((q) => q.name), v.notices], [['Test_Ava'], []]);
});

// ---- the feed ----
class Link {
  authenticated = true;
  sent: Array<{ event: string; payload: any; ack?: (a: any) => void }> = [];
  handlers = new Map<string, (...a: any[]) => void>();
  events = new Map<string, () => void>();
  sendWithAck(event: string, payload: unknown, ack?: (a: any) => void) {
    this.sent.push({ event, payload, ack });
    return true;
  }
  onServer(event: string, fn: (...a: any[]) => void) {
    this.handlers.set(event, fn);
  }
  on(event: string, fn: () => void) {
    this.events.set(event, fn);
  }
}
function make(over: Partial<PartyOverlaySettings> = {}, logParty: () => LogParty | null = () => null) {
  const link = new Link();
  let settings: PartyOverlaySettings = { ...PARTY_OVERLAY_DEFAULTS, ...over };
  const pushes: PartyOverlayState[] = [];
  let t = 1000;
  let timers: Array<{ at: number; fn: () => void; off?: boolean }> = [];
  const feed = new PartyOverlayFeed({
    link,
    getSettings: () => settings,
    isSignedIn: () => true,
    push: (s) => pushes.push(structuredClone(s)),
    now: () => t,
    setTimer: (fn, ms) => {
      const timer = { at: t + ms, fn };
      timers.push(timer);
      return timer;
    },
    clearTimer: (x) => {
      if (x) (x as { off?: boolean }).off = true;
    },
    logParty,
  });
  const advance = (ms: number) => {
    t += ms;
    const due = timers.filter((x) => x.at <= t && !x.off);
    timers = timers.filter((x) => x.at > t && !x.off);
    for (const x of due) x.fn();
  };
  return { link, feed, pushes, advance, set: (s: Partial<PartyOverlaySettings>) => (settings = { ...settings, ...s }) };
}
const tick = () => new Promise((r) => setImmediate(r));
const ORGS = { ok: true, orgs: [{ tag: 'VOID', name: 'Void', primary: true }] };
const members = [member('me', 'Test_Me'), member('a', 'Test_Ava')];
const partyInfo = { id: 'g1', name: 'Party', source: 'game', ownerId: '', members: members.map(({ userId, name }) => ({ userId, name })) };
const partySec = { source: { scope: 'party', id: 'g1', label: 'Party' }, selfId: 'me', roster: room(members).roster, layout: null };
const orgSec = { source: { scope: 'org', id: 'VOID', label: '[VOID]' }, selfId: 'x', layout: null, roster: { scope: 'org', id: 'VOID', generatedAt: 'x', ships: [], members: [member('x', 'Test_Me')] } };
const combined = { ok: true, multi: true, sections: [partySec, orgSec], party: partyInfo, refused: [] };
async function both(m: ReturnType<typeof make>, ack: unknown = combined) {
  m.feed.resubscribe();
  m.link.sent.at(-1)!.ack!(ORGS);
  await tick();
  const sub = m.link.sent.at(-1)!;
  assert.deepEqual(sub.payload, { scope: 'org', tags: ['VOID'], party: true });
  sub.ack!(ack);
  m.advance(300);
}

test('feed: both on = one subscribe; the party is apart from the orgs, and both get their pushes', async () => {
  const m = make();
  await both(m);
  assert.deepEqual(m.feed.current.sections.map((s) => s.source.id), ['VOID']);
  assert.equal(m.feed.current.partySection?.source.id, 'g1');
  assert.deepEqual(m.feed.current.view?.roster?.members.map((x) => x.name), ['Test_Me', 'Test_Ava']);
  m.link.handlers.get('overlay_roster')!({ scope: 'party', id: 'g1', generatedAt: 'y', ships: [], members: [members[0]] });
  m.advance(300);
  assert.equal(m.feed.current.view, null);
  assert.equal(m.feed.current.sections.length, 1);
  // the party ends: the orgs stay
  m.link.handlers.get('overlay_party')!(null);
  m.advance(300);
  assert.deepEqual([m.feed.current.partySection, m.feed.current.status, m.feed.current.sections.length], [null, 'live', 1]);
});

test('feed: not in a party -> no party section; one appearing subscribes again', async () => {
  const m = make();
  await both(m, { ok: true, multi: true, sections: [orgSec], party: null, refused: [] });
  assert.equal(m.feed.current.view, null);
  const before = m.link.sent.length;
  m.link.handlers.get('overlay_party_available')!({ id: 'g1' });
  await tick();
  assert.deepEqual(m.link.sent.slice(before).map((s) => s.payload), [{ scope: 'org', tags: ['VOID'], party: true }]);
});

test('feed: party only = only the party room, no org list asked', () => {
  const m = make({ partyOverlayEnabled: false });
  m.feed.resubscribe();
  assert.deepEqual(m.link.sent.map((s) => s.payload), [{ scope: 'party' }]);
  m.link.sent[0].ack!({ ok: false, error: 'no-party' });
  m.advance(300);
  assert.equal(m.feed.current.view, null);
});

test('feed: org only asks as before, without the party', async () => {
  const m = make({ partyOverlayPartyEnabled: false });
  m.feed.resubscribe();
  m.link.sent[0].ack!(ORGS);
  await tick();
  assert.deepEqual(m.link.sent[1].payload, { scope: 'org', tags: ['VOID'] });
});

test('feed: no org to show still shows the party', async () => {
  const m = make();
  m.feed.resubscribe();
  m.link.sent[0].ack!({ ok: true, orgs: [] });
  await tick();
  assert.deepEqual(m.link.sent[1].payload, { scope: 'party' });
  m.link.sent[1].ack!({ ok: true, ...partySec, party: partyInfo });
  m.advance(300);
  assert.equal(m.feed.current.status, 'no-source');
  assert.equal(m.feed.current.view?.size, 2);
});

test('feed: a reconnect neither empties the party nor announces anybody', async () => {
  const m = make();
  await both(m);
  const before = m.pushes.length;
  m.link.authenticated = false;
  m.link.events.get('unauthenticated')!();
  m.advance(5000);
  m.link.authenticated = true;
  m.link.events.get('authenticated')!();
  m.link.sent.at(-1)!.ack!(ORGS);
  await tick();
  m.link.sent.at(-1)!.ack!(combined);
  m.advance(300);
  m.advance(PARTY_HOLD_MS);
  const after = m.pushes.slice(before);
  assert.ok(after.length > 0 && after.every((p) => p.view?.size === 2 && !p.view.notices.length), JSON.stringify(after.map((p) => p.view?.size)));
});

test('feed: a server gone for long takes its party with it', async () => {
  const m = make();
  await both(m);
  m.link.authenticated = false;
  m.link.events.get('unauthenticated')!();
  m.advance(PARTY_HOLD_MS + 1000);
  m.advance(300);
  assert.equal(m.feed.current.view, null);
});

test('feed: a notice goes by itself after about 6 seconds', () => {
  let events = [{ id: 1, kind: 'left' as const, name: 'Test_Bo', at: 1000 }];
  const m = make({ partyOverlayEnabled: false }, () => log({ events }));
  m.feed.poke();
  assert.equal(m.pushes.at(-1)!.view?.notices[0].name, 'Test_Bo');
  m.advance(NOTICE_MS + 50);
  m.advance(300);
  assert.equal(m.pushes.at(-1)!.view, null);
});

test('names from the own log are never sent to the server', async () => {
  const t = read(login, self, invite(1000, 'Test_Quiet'), joinedParty(9000), marker(9100, '2000001'), newMember(60_000, 'Test_Silent'));
  const m = make({}, () => t.state());
  await both(m);
  m.feed.poke();
  m.link.handlers.get('overlay_party_available')!({ id: 'other' });
  await tick();
  m.link.events.get('authenticated')!();
  m.link.sent.at(-1)!.ack!(ORGS);
  await tick();
  void m.feed.party('leave');
  assert.ok(m.pushes.some((p) => p.view?.quiet.some((q) => q.name === 'Test_Quiet')), 'the overlay does show them');
  const sent = JSON.stringify(m.link.sent.map((s) => [s.event, s.payload]));
  assert.doesNotMatch(sent, /quiet|silent|2000001/i);
});
