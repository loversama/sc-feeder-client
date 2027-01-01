/** The party overlay: its own switch, one window with the orgs, the player's own log. Names below are made up. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PartyOverlayFeed, PARTY_HOLD_MS, type PartyOverlayState } from '../../electron/modules/overlay/party-overlay-feed';
import { PARTY_OVERLAY_DEFAULTS, runPartyOverlayMigration, runPartyOverlaySplit, runCompassOffMigration, runCompassOrgDefault, type PartyOverlaySettings } from '../../electron/modules/overlay/party-overlay-settings';
import { createLogParty, type LogParty } from '../../shared/overlay/log-party';
import { partyView, NOTICE_MS } from '../../shared/overlay/party-view';
import { partyNames } from '../../shared/overlay/party-names';
import { drawSections, goneRows, keepPlaces, partyWords, withGone, type Place } from '../../shared/overlay/party-words';
import { EMPTY_ORG_GRACE_MS, visibleSections, type OrgSeenMap, type OverlaySectionState } from '../../shared/overlay/overlay-sections';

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
  assert.deepEqual([names(disbanded.state()), disbanded.state().marked, disbanded.state().events.length], [[], 0, 0], 'the party is over: no row is kept');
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
  assert.deepEqual(v.taken, { 'org:VOID': ['o1'] });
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
function make(over: Partial<PartyOverlaySettings> = {}, logParty: () => LogParty | null = () => null, partyRead = false, orgRead = false) {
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
    partyRead: () => partyRead,
    orgRead: () => orgRead,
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

test('feed: both overlays off but the compass reads the party: the roster comes, nothing is shown', () => {
  const m = make({ partyOverlayEnabled: false, partyOverlayPartyEnabled: false }, () => null, true);
  m.feed.resubscribe();
  assert.deepEqual(m.link.sent.map((s) => s.payload), [{ scope: 'party' }]);
  m.link.sent[0].ack!({ ok: true, ...partySec, party: partyInfo });
  m.advance(300);
  assert.equal(m.feed.current.partySection?.roster?.members.length, 2);
  assert.equal(m.feed.current.view, null);
});

test('feed: org members wanted on the compass: the orgs are read with the org overlay off, and nothing of them is shown', async () => {
  const m = make({ partyOverlayEnabled: false }, () => null, true, true);
  await both(m);
  assert.deepEqual(m.feed.current.sections.map((s) => s.source.id), ['VOID']);
  assert.equal(m.feed.current.partySection?.source.id, 'g1');
  assert.deepEqual(m.feed.current.view?.roster?.members.map((x) => x.name), ['Test_Me', 'Test_Ava']);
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

// ---- nobody twice ----
const orgOf = (tag: string, rows: ReturnType<typeof member>[], ships: any[] = []): OverlaySectionState => ({
  source: { scope: 'org', id: tag, label: `[${tag}]` },
  selfId: `${tag}-me`,
  layout: null,
  vids: Object.fromEntries(rows.map((m) => [m.userId, `v-${m.name}`])),
  roster: { scope: 'org', id: tag, generatedAt: 'x', ships, members: rows },
});
const party3: OverlaySectionState = { ...room([member('me', 'Test_Me'), member('a', 'Test_Ava'), member('b', 'Test_Bo', 'offline')]), vids: { me: 'v-Test_Me', a: 'v-Test_Ava', b: 'v-Test_Bo' } };
const five = () => orgOf('VOID', [member('VOID-me', 'Test_Me'), member('o-a', 'Test_Ava'), member('o-b', 'Test_Bo'), member('o-c', 'Test_Cy'), member('o-d', 'Test_Di')]);
/** The sections under the party, as the window draws them. */
function below(server: OverlaySectionState | null, orgs: OverlaySectionState[], before = { seen: {} as OrgSeenMap, others: {} as Record<string, string[]> }, now = 0, showEmpty = false, l: LogParty | null = log()) {
  const v = partyView(server, l, orgs, now)!;
  const shown = visibleSections(orgs, { showEmpty, now, seen: before.seen, party: { taken: v.taken, others: before.others } });
  return { v, shown, rows: shown.sections.map((s) => s.roster!.members.map((m) => m.name)), online: shown.sections.map((s) => s.roster!.members.filter((m) => m.status !== 'offline').length), seen: shown };
}

test('nobody twice: party of 3 above, the org shows the OTHER 2 and counts 2; you are only above', () => {
  const r = below(party3, [five()]);
  assert.deepEqual(r.v.roster!.members.map((m) => m.name), ['Test_Me', 'Test_Ava', 'Test_Bo'], 'Bo has no party telemetry: the org card moved up');
  assert.deepEqual(r.v.quiet, []);
  assert.deepEqual(r.rows, [['Test_Cy', 'Test_Di']]);
  assert.deepEqual(r.online, [2]);
  assert.equal(r.v.size, 3);
});

test('nobody twice: an org whose online members are all in the party has no section, the main org neither; it comes back', () => {
  const only = orgOf('VOID', [member('VOID-me', 'Test_Me'), member('o-a', 'Test_Ava'), member('o-b', 'Test_Bo', 'offline')]);
  assert.deepEqual(below(party3, [only]).rows, []);
  assert.deepEqual(below(party3, [only], undefined, 0, true).rows, [], 'also with "show empty orgs": it is not empty, it is above');
  const more = orgOf('VOID', [...only.roster!.members, member('o-c', 'Test_Cy')]);
  const back = below(party3, [more]);
  assert.deepEqual(back.rows, [['Test_Bo', 'Test_Cy']].map(() => ['Test_Cy']));
  // Cy drops for a moment: the same grace as ever
  const gone = orgOf('VOID', [...only.roster!.members, member('o-c', 'Test_Cy', 'offline')]);
  const held = below(party3, [gone], back.shown, 1000);
  assert.equal(held.rows.length, 1);
  assert.equal(below(party3, [gone], held.shown, 1000 + EMPTY_ORG_GRACE_MS).rows.length, 0);
});

test('nobody twice: somebody joining the party moves up in one step, and back when they leave', () => {
  const two = room([member('me', 'Test_Me'), member('a', 'Test_Ava')]);
  const org = orgOf('VOID', [member('VOID-me', 'Test_Me'), member('o-a', 'Test_Ava'), member('o-c', 'Test_Cy')]);
  const solo = orgOf('VOID', [member('VOID-me', 'Test_Me'), member('o-c', 'Test_Cy')]);
  const before = below(two, [org]);
  assert.deepEqual(before.rows, [['Test_Cy']]);
  const joined = below(room([...two.roster!.members, member('c', 'Test_Cy')]), [org], before.shown, 1);
  assert.ok(joined.v.roster!.members.some((m) => m.name === 'Test_Cy'));
  assert.deepEqual(joined.rows, [], 'at once, no empty section left behind for the grace time');
  const left = below(two, [solo], joined.shown, 2);
  assert.deepEqual(left.rows, [['Test_Cy']]);
});

test('nobody twice: one ship is one ship, with the org mate aboard it, and they are not listed again', () => {
  const ship = { key: 's1', className: 'ANVL_Arrow', name: 'ANVL_Arrow', hull: 100, shields: 100, faces: [100] };
  const aboard = (id: string, name: string) => ({ ...member(id, name, 'ship'), shipKey: 's1' });
  const server = room([aboard('me', 'Test_Me'), aboard('a', 'Test_Ava')]);
  server.roster!.ships = [ship];
  const r = below(server, [orgOf('VOID', [aboard('VOID-me', 'Test_Me'), aboard('o-c', 'Test_Cy'), member('o-d', 'Test_Di')], [ship]), orgOf('WING', [aboard('w-c', 'Test_Cy')], [ship])]);
  assert.deepEqual(r.v.roster!.members.map((m) => m.name), ['Test_Me', 'Test_Ava', 'Test_Cy']);
  assert.equal(r.v.roster!.ships.length, 1);
  assert.deepEqual(r.rows, [['Test_Di']]);
  assert.equal(r.v.size, 2, 'an org mate aboard is not a party member');
});

test('nobody twice: a name from the own log is matched against the sections', () => {
  const r = below(null, [five()], undefined, 0, false, log({ names: ['test_cy', 'Test_Zed'] }));
  assert.deepEqual(r.v.roster!.members.map((m) => m.name), ['Test_Cy', 'Test_Me']);
  assert.deepEqual(r.v.quiet.map((q) => q.name), ['Test_Zed']);
  assert.deepEqual(r.rows, [['Test_Ava', 'Test_Bo', 'Test_Di']]);
});

// ---- the Party page ----
const board = (over: object = {}) => ({ status: 200, body: { players: [{ userId: 'me', username: 'Test_Me', you: true }, { userId: 'a', username: 'Test_Ava' }], ...over } });

test('party page: those without telemetry by name, from the server and the own log, never twice', () => {
  const r = partyNames(board({ quiet: [{ userId: 'b', name: 'Test_Bo' }] }), log({ names: ['test_ava', 'Test_Bo', 'Test_Cy'], marked: 4 }));
  assert.deepEqual([r.names, r.more, r.alone], [['Test_Bo', 'Test_Cy'], 1, false]);
  assert.deepEqual(partyNames(board(), null).names, [], 'an older server: no quiet field');
});

test('party page: the server says no party but the own log has one', () => {
  const r = partyNames({ status: 403, body: null }, log({ names: ['Test_Cy'], marked: 2 }));
  assert.deepEqual([r.alone, r.names, r.more], [true, ['Test_Cy'], 1]);
  assert.equal(partyNames({ status: 403, body: null }, log()).alone, false);
  assert.equal(partyNames({ status: 403, body: null }, null).alone, false);
  assert.equal(partyNames(null, log({ names: ['Test_Cy'] })).alone, false, 'no answer says nothing');
});

test('party page: the name played under, never listed as somebody else', () => {
  const r = partyNames(board({ playingAs: 'Test_Alt' }), log({ names: ['Test_Alt'] }));
  assert.deepEqual([r.playingAs, r.names], ['Test_Alt', []]);
});

test('party page: a name RSI did not bear out, also from the refusal', () => {
  const body = { statusCode: 403, message: 'You are not in a party', playingAs: 'Test_Alt', playingAsOk: false };
  const r = partyNames({ status: 403, body }, log({ names: ['Test_Cy'] }));
  assert.deepEqual([r.playingAs, r.playingAsOk, r.alone, r.names], ['Test_Alt', false, true, ['Test_Cy']]);
  assert.equal(partyNames({ status: 403, body }, null).playingAs, 'Test_Alt');
  assert.deepEqual([partyNames(board({ playingAs: 'Test_Alt', playingAsOk: false }), null).playingAsOk, partyNames(board({ playingAs: 'Test_Alt', playingAsOk: true }), null).playingAsOk], [false, true]);
});

// ---- whose invite (the server's rule) ----
const clockAt = (s: number) => new Date(Date.UTC(2026, 0, 1, 12, 0, 0) + s * 1000).toISOString();
const shown = (s: number, text: string) => `<${clockAt(s)}> [Notice] <SHUDEvent_OnNotification> Added notification "${text}: " [1] to queue.`;
const asks = (s: number, who: string) => [shown(s, `${who}`).replace(': " [1]', '\nParty Invite Received: " [1]')];
const accepts = (s: number) => [shown(s, 'You have joined\n    party')];
const quits = (s: number) => [shown(s, 'You have left the party')];
const namesAfter = (...lines: string[][]) => {
  const party = createLogParty();
  for (const l of lines.flat().join('\n').split('\n')) party.line(l);
  return party.state().names;
};

test('invite: accepted late still names the one who invited, up to 15 minutes', () => {
  assert.deepEqual(namesAfter(asks(0, 'Test_Ava'), accepts(390)), ['Test_Ava']);
  assert.deepEqual(namesAfter(asks(0, 'Test_Ava'), accepts(901)), []);
  assert.deepEqual(namesAfter(asks(0, 'Test_Ava'), asks(60, 'Test_Bo'), accepts(390)), [], 'two late ones: nobody knows');
  assert.deepEqual(namesAfter(asks(0, 'Test_Ava'), asks(350, 'Test_Bo'), accepts(390)), ['Test_Bo'], 'a fresh one before a late one');
  assert.deepEqual(namesAfter(asks(350, 'Test_Ava'), asks(360, 'Test_Bo'), accepts(390)), []);
});

test('invite: a used one is spent, and a late one from before a party that was left does not count', () => {
  assert.deepEqual(namesAfter(asks(0, 'Test_Ava'), accepts(10), quits(100), accepts(400)), []);
  assert.deepEqual(namesAfter(asks(0, 'Test_Ava'), quits(100), accepts(400)), []);
  assert.deepEqual(namesAfter(asks(200, 'Test_Ava'), quits(100), accepts(400)), ['Test_Ava']);
  assert.deepEqual(namesAfter(asks(0, 'Test_Ava'), quits(390), accepts(390)), ['Test_Ava'], 'leaving and joining in one moment');
});

// ---- "Joined" / "Left" by the name (A9) ----
const line = (kind: 'joined' | 'left', name: string, id = 1) => ({ id, kind, name, until: 6000 });
const seat = (name: string, shipKey: string | null = null) => ({ userId: name, name, status: 'foot' as const, health: 90, o2: 100, shipKey });

test('words: the newest one per person, and who left keeps the place they had', () => {
  const words = partyWords([line('joined', 'Test_Ava', 1), line('left', 'Test_Ava', 2)]);
  assert.deepEqual([...words.values()].map((w) => w.text), ['Left']);
  const places = new Map<string, Place>();
  keepPlaces(places, [{ kind: 'member', key: 'a', member: seat('Test_Bo') }, { kind: 'member', key: 'b', member: seat('Test_Ava') }], [{ name: 'Test_Cy' }], 1000);
  const gone = goneRows(words, places, new Set(['test_bo']), new Map());
  assert.deepEqual(gone.map((g) => [g.name, g.index, g.quiet]), [['Test_Ava', 1, false]]);
  assert.deepEqual(withGone(['Bo', 'Dee'], gone.map((g) => ({ index: g.index, entry: g.name }))), ['Bo', 'Test_Ava', 'Dee']);
});

test('words: never a second entry for somebody listed elsewhere; a place is remembered for a while only', () => {
  const words = partyWords([line('left', 'Test_Ava')]);
  const places = new Map<string, Place>();
  keepPlaces(places, [], [{ name: 'Test_Ava' }], 1000);
  assert.deepEqual(goneRows(words, places, new Set(['test_ava']), new Map()), []);
  keepPlaces(places, [], [], 20_000);
  assert.equal(goneRows(words, places, new Set(), new Map())[0].quiet, true);
  keepPlaces(places, [], [], 60_000);
  assert.equal(places.size, 0);
});

test('words: party over keeps no row', () => {
  const party = createLogParty();
  for (const l of [...asks(0, 'Test_Ava'), ...accepts(5), shown(100, 'Test_Ava has left the party.').replace('Added notification "', 'Added notification "\n'), shown(101, 'Party Disbanded')].join('\n').split('\n')) party.line(l);
  assert.deepEqual(party.state().events, []);
});

test('words: one entry per person at every moment, with and without an org, and the count of a crew leaves out who left', () => {
  const ship = { key: '1', model: 'RSI Galaxy', name: null } as never;
  const crew = (...names: string[]) => ({ kind: 'ship' as const, key: '1', ship, crew: names.map((n) => seat(n, '1')), expanded: true });
  const solo = (name: string) => ({ kind: 'member' as const, key: name, member: seat(name) });
  const party = (rows: unknown[], quiet: string[], notices: ReturnType<typeof line>[]) => ({ rows: rows as never[], party: { quiet: quiet.map((n) => ({ key: n, name: n })), notices } });
  const everybody = (drawn: ReturnType<typeof drawSections>) =>
    drawn.flatMap((s) => [...s.rows.flatMap((r) => (r.kind === 'member' ? [r.member.name] : r.crew.map((m) => m.name))), ...s.quiet.map((q) => q.name)]);
  const once = (list: string[]) => assert.equal(new Set(list).size, list.length, list.join(' '));
  for (const [before, after] of [
    [party([crew('Test_Me', 'Test_Ava')], [], []), party([crew('Test_Me')], [], [line('left', 'Test_Ava', 2)])],
    [party([solo('Test_Ava'), solo('Test_Me')], [], []), party([solo('Test_Me')], [], [line('left', 'Test_Ava', 2)])],
    [party([solo('Test_Me')], ['Test_Ava'], []), party([solo('Test_Me')], [], [line('left', 'Test_Ava', 2)])],
  ]) {
    for (const org of [[], [{ rows: [solo('Test_Ava')] as never[] }]]) {
      const places = new Map<string, Place>();
      once(everybody(drawSections([before] as never[], places, 1000)));
      // long after the last redraw: the place is still known
      const drawn = drawSections([after, ...org] as never[], places, 120_000);
      once(everybody(drawn));
      assert.ok(everybody(drawn).includes('Test_Ava'), 'still there for the word');
      const said = drawn.map((s) => s.wordOf('Test_Ava')?.text).filter(Boolean);
      assert.deepEqual(said, org.length ? ['Left', 'Left party'] : ['Left']);
    }
  }
});

test('feed: an incomplete answer or push leaves the last good list as it is', async () => {
  const m = make();
  await both(m);
  const before = () => [m.feed.current.status, m.feed.current.sections.map((s) => s.source.id), m.feed.current.partySection?.source.label, m.feed.current.view?.roster?.members.length];
  const good = before();
  assert.deepEqual(good, ['live', ['VOID'], 'Party', 2]);
  m.link.handlers.get('overlay_party')!({ id: 'g1' });
  m.link.handlers.get('overlay_roster')!({ scope: 'party', id: 'g1' });
  m.link.handlers.get('overlay_roster')!({ scope: 'org', id: 'VOID' });
  for (const ack of [{ ok: true }, { ok: true, multi: true, sections: [{ roster: null }] }]) {
    m.feed.resubscribe();
    await tick();
    m.link.sent.at(-1)!.ack!(ack);
    m.advance(300);
    assert.deepEqual(before(), good, JSON.stringify(ack));
  }
});

test('overlays off means the compass off too, once, and a compass switch used since is left alone', () => {
  const off = { partyOverlayEnabled: false, partyOverlayPartyEnabled: false, compassOverlay: true };
  const s = store(off);
  assert.equal(runCompassOffMigration(s), true);
  assert.equal(s.m.get('compassOverlay'), false);
  s.m.set('compassOverlay', true);
  assert.equal(runCompassOffMigration(s), false, 'once');
  assert.equal(s.m.get('compassOverlay'), true);
  for (const keep of [{ ...off, partyOverlayPartyEnabled: true }, { ...off, partyOverlayEnabled: true }, { ...off, compassOverlayTouched: true }, {}]) {
    const k = store(keep);
    assert.equal(runCompassOffMigration(k), false);
    assert.notEqual(k.m.get('compassOverlay'), false);
  }
});

test('org members on the compass are on by default, once for those from before; a switch used since is left alone', () => {
  // the file holds the old default for everybody who never touched it
  const old = store({ compassOrg: false });
  assert.equal(runCompassOrgDefault(old), true);
  assert.equal(old.m.get('compassOrg'), true);
  old.m.set('compassOrg', false);
  assert.equal(runCompassOrgDefault(old), false, 'once');
  assert.equal(old.m.get('compassOrg'), false);
  const chosen = store({ compassOrg: false, compassOrgTouched: true });
  assert.equal(runCompassOrgDefault(chosen), false);
  assert.equal(chosen.m.get('compassOrg'), false);
});
