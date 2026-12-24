/**
 * Party overlay: shared resolver vectors (same file as the server / website), display helpers,
 * settings validation and the main-process feed (fake link). Run: npm run test:overlay
 */
import './effects.test';
import './trips.test';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveOverlay, type OverlayLayout, type OverlayRoster } from '../../shared/overlay/overlay-resolve';
import topviews from '../../shared/overlay/fleetyards-topviews.json';
import { healthTone, noPicture, o2Tone, shieldArcs, shieldColor, shipLabel, topViewUrl } from '../../shared/overlay/overlay-format';
import { shieldFaceColor } from '../../shared/telemetry/live-model';
import { normalizeOrgTag, sanitizeOrgChoices } from '../../shared/overlay/org-tag';
import { pickedSource, SOURCE_PICKED_KEY, markOverlaySwitchTouched, partyOverlayBounds, partyOverlayDefaultOnMigration, pickDisplay, PARTY_OVERLAY_DEFAULTS, runPartyOverlayMigration, sanitizePartyOverlaySetting, type PartyOverlaySettings } from '../../electron/modules/overlay/party-overlay-settings';
import { partySnapshot, SNAPSHOT_MAX_LINES } from '../../shared/party-snapshot';
import { PARTY_DECLINE, declineFor, declineSteps, everythingLine, untilSaved, offerFor, offerText, noticeToOffer, PARTY_LINE_TEXT, isGameParty, overlaySource, partyLine, seenClock } from '../../shared/party-default';
import { PartyOverlayFeed, type FeedLink, type PartyOverlayState } from '../../electron/modules/overlay/party-overlay-feed';
import { EMPTY_ORG_GRACE_MS, fitPlans, isCollapsed, mergeSections, overlayCard, planFit, selectedOrgTags, toggleOrg, visibleSections, WAITING_CARD_MS, type OrgSeenMap, type OverlaySectionState } from '../../shared/overlay/overlay-sections';

const vectors = JSON.parse(readFileSync('shared/overlay/overlay-vectors.json', 'utf8'));
const roster = vectors.roster as OverlayRoster;

for (const c of vectors.cases as Array<{ name: string; roster?: OverlayRoster; layout: OverlayLayout | null; expect: string[]; expanded?: Record<string, boolean>; crew?: Record<string, string[]> }>) {
  test(`resolver vector: ${c.name}`, () => {
    const rows = resolveOverlay(c.roster ?? roster, c.layout);
    assert.deepEqual(rows.map((r) => r.key), c.expect);
    for (const [key, exp] of Object.entries(c.expanded ?? {})) {
      const row = rows.find((r) => r.key === key);
      assert.equal(row?.kind === 'ship' && row.expanded, exp, key);
    }
    for (const [key, ids] of Object.entries(c.crew ?? {})) {
      const row = rows.find((r) => r.key === key);
      assert.deepEqual(row?.kind === 'ship' ? row.crew.map((m) => m.userId) : null, ids);
    }
  });
}

test('format helpers', () => {
  assert.equal(topViewUrl('RSI_Galaxy'), 'https://voidlog.gg/images/ships/top/rsi_galaxy.webp');
  assert.equal(topViewUrl('ANVL_HM6_Ballista'), topViewUrl('ANVL_Ballista'));
  assert.equal(topViewUrl('ORIG_M60'), 'https://voidlog.gg/images/ships/top/orig_m60.webp');
  assert.equal(topViewUrl('RSI_Galaxy_Extra_Token'), topViewUrl('RSI_Galaxy'));
  // a ship the app does not know is asked for at our site; the outline stays if there is no picture
  assert.equal(topViewUrl('NOPE_Unknown_123456789'), 'https://voidlog.gg/images/ships/top/nope_unknown.webp');
  assert.equal(topViewUrl('Ship'), null);
  assert.equal(topViewUrl(''), null);
  assert.deepEqual(shipLabel('DRAK_Cutlass_Black'), { maker: 'DRAK', model: 'Cutlass Black' });
  assert.deepEqual(shipLabel('Ship'), { maker: '', model: 'Ship' });
  // one shield scale: at every level the colour the telemetry pages use (their theme's values written out)
  const theme: Record<string, string> = { 'var(--tl-acc)': '#8484fc', 'var(--tl-warn)': '#fbbf24', 'var(--tl-bad)': '#f87171' };
  for (let level = 0; level <= 100; level += 0.5) assert.equal(shieldColor(level), shieldFaceColor(level).replace(/var\(--tl-[a-z]+\)/g, (v) => theme[v]), String(level));
  assert.equal(healthTone(null), 'dim');
  assert.equal(healthTone(20), 'bad');
  assert.equal(healthTone(40), 'warn');
  assert.equal(o2Tone(80), null);
  assert.equal(o2Tone(22), 'warn');
  assert.equal(o2Tone(9), 'bad');
});

test('shield arcs: a face at 0 is a gap; one face is a full ring; none = nothing', () => {
  assert.equal(shieldArcs([100, 64, 0, 80], 71, 50, 45).length, 3);
  assert.deepEqual(shieldArcs([12], 12, 50, 45).map((a) => a.full), [true]);
  assert.deepEqual(shieldArcs([0], 0, 50, 45), []);
  assert.deepEqual(shieldArcs([], null, 50, 45), []);
  assert.equal(shieldArcs([], 50, 50, 45)[0].full, true);
});

test('settings validation', () => {
  assert.equal(sanitizePartyOverlaySetting('partyOverlayEnabled', 'yes'), undefined);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayEnabled', true), true);
  assert.equal(sanitizePartyOverlaySetting('partyOverlaySource', 'guild'), undefined);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayOrgTag', ' void '), 'VOID');
  assert.equal(sanitizePartyOverlaySetting('partyOverlayOrgTag', 'bad tag!'), undefined);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayScale', 9), 1.5);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayScale', '1'), undefined);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayOffsetY', -4), 0);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayDisplayId', 2779098405), 2779098405);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayDisplayId', -1), undefined);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayDisplayId', 1.5), undefined);
  assert.equal(sanitizePartyOverlaySetting('partyOverlaySwitchHotkey', ' Ctrl+Alt+Shift+P '), 'Ctrl+Alt+Shift+P');
  const prim = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
  const side = { id: 7, bounds: { x: 1920, y: 0, width: 2560, height: 1440 } };
  assert.equal(pickDisplay([prim, side], prim, 0), prim);
  assert.equal(pickDisplay([prim, side], prim, 7), side);
  assert.equal(pickDisplay([prim], prim, 7), prim, 'unplugged display falls back to primary');
  assert.deepEqual(partyOverlayBounds(side.bounds, { partyOverlayScale: 1, partyOverlayOffsetY: 18 }), { x: 4164, y: 259, width: 300, height: 1165 });
  assert.deepEqual(partyOverlayBounds({ x: 0, y: 0, width: 1920, height: 1080 }, { partyOverlayScale: 1, partyOverlayOffsetY: 18 }), { x: 1604, y: 194, width: 300, height: 870 });
});

// --- feed ---------------------------------------------------------------------------------------

class FakeLink implements FeedLink {
  authenticated = true;
  sent: Array<{ event: string; payload: any; ack?: (a: any) => void }> = [];
  handlers = new Map<string, (...a: any[]) => void>();
  events = new Map<string, () => void>();
  sendWithAck(event: string, payload: unknown, onAck?: (a: any) => void) {
    if (!this.authenticated) return false;
    this.sent.push({ event, payload, ack: onAck });
    return true;
  }
  onServer(event: string, fn: (...a: any[]) => void) {
    this.handlers.set(event, fn);
  }
  on(event: string, fn: () => void) {
    this.events.set(event, fn);
  }
}

function makeFeed(over: Partial<PartyOverlaySettings> = {}) {
  const link = new FakeLink();
  let settings: PartyOverlaySettings = { ...PARTY_OVERLAY_DEFAULTS, partyOverlayEnabled: true, partyOverlayOrgTag: 'VOID', ...over };
  const pushes: PartyOverlayState[] = [];
  let t = 0;
  const timers: Array<{ at: number; fn: () => void }> = [];
  const feed = new PartyOverlayFeed({
    link,
    getSettings: () => settings,
    isSignedIn: () => true,
    push: (s) => pushes.push(s),
    now: () => t,
    setTimer: (fn, ms) => {
      const timer = { at: t + ms, fn };
      timers.push(timer);
      return timer;
    },
    clearTimer: () => undefined,
  });
  const advance = (ms: number) => {
    t += ms;
    for (const tm of timers.splice(0)) if (tm.at <= t) tm.fn();
      else timers.push(tm);
  };
  return { link, feed, pushes, advance, setSettings: (s: Partial<PartyOverlaySettings>) => (settings = { ...settings, ...s }) };
}

const ackOk = (layoutVersion = 2) => ({ ok: true, source: { scope: 'org', id: 'VOID', label: '[VOID]' }, roster: { ...roster, generatedAt: 'a' }, layout: { scope: 'org', id: 'VOID', version: layoutVersion, entries: [], shipsExpandedByDefault: true, updatedAt: null, updatedBy: null }, party: null });

const tick = () => new Promise((r) => setImmediate(r));
const VOID_ORG = [{ tag: 'VOID', name: 'Void', primary: true }];
/** Org mode: answer the overlay_orgs request, then the subscribe is sent. Returns the subscribe entry. */
async function answerOrgs(link: FakeLink, orgs: unknown[] | null = VOID_ORG) {
  const req = link.sent.at(-1)!;
  assert.equal(req.event, 'overlay_orgs');
  req.ack!(orgs ? { ok: true, orgs } : undefined);
  await tick();
  return link.sent.at(-1)!;
}
const multiAck = (...tags: string[]) => ({
  ok: true,
  multi: true,
  sections: tags.map((t) => ({ source: { scope: 'org', id: t, label: `[${t}]` }, selfId: `me-${t}`, roster: { ...roster, id: t, generatedAt: 'a' }, layout: { scope: 'org', id: t, version: 1, entries: [], shipsExpandedByDefault: true, updatedAt: null, updatedBy: null } })),
  refused: [],
});

test('feed subscribes to the org, applies pushes, ignores stale layouts and foreign rosters', async () => {
  const { link, feed, pushes, advance } = makeFeed();
  feed.resubscribe();
  const sub = await answerOrgs(link);
  assert.deepEqual(sub.payload, { scope: 'org', tags: ['VOID'] });
  sub.ack!(ackOk(2));
  advance(300);
  assert.equal(feed.current.status, 'live');
  link.handlers.get('overlay_layout')!({ scope: 'org', id: 'VOID', version: 1, entries: [{ kind: 'member', userId: 'x' }], shipsExpandedByDefault: true });
  assert.equal(feed.current.layout?.version, 2);
  link.handlers.get('overlay_layout')!({ scope: 'org', id: 'VOID', version: 3, entries: [], shipsExpandedByDefault: false });
  assert.equal(feed.current.layout?.version, 3);
  link.handlers.get('overlay_roster')!({ ...roster, id: 'OTHER', generatedAt: 'b' });
  assert.equal(feed.current.roster?.generatedAt, 'a');
  link.handlers.get('overlay_roster')!({ ...roster, generatedAt: 'c' });
  assert.equal(feed.current.roster?.generatedAt, 'c');
  advance(300);
  assert.equal(pushes.at(-1)?.roster?.generatedAt, 'c');
});

test('feed throttles pushes to 4 Hz with a trailing push', async () => {
  const { link, feed, pushes, advance } = makeFeed();
  feed.resubscribe();
  (await answerOrgs(link)).ack!(ackOk());
  const before = pushes.length;
  for (let i = 0; i < 20; i++) link.handlers.get('overlay_roster')!({ ...roster, generatedAt: `r${i}` });
  advance(100);
  assert.ok(pushes.length - before <= 1, `pushed ${pushes.length - before} times within 100 ms`);
  advance(300);
  assert.equal(pushes.at(-1)?.roster?.generatedAt, 'r19');
});

test('feed re-subscribes on authenticated; stale acks are ignored; errors map to statuses', async () => {
  const { link, feed, advance, setSettings } = makeFeed();
  feed.resubscribe();
  const first = await answerOrgs(link);
  link.events.get('authenticated')!();
  const second = await answerOrgs(link);
  second.ack!({ ok: false, error: 'no-access' });
  first.ack!(ackOk()); // older request answered late: ignored
  advance(300);
  assert.equal(feed.current.status, 'no-access');
  assert.equal(feed.current.sections[0]?.source.label, '[VOID]', 'header label kept for the card');
  setSettings({ partyOverlayOrgsUnticked: ['VOID'] });
  const sentBefore = link.sent.length;
  feed.resubscribe();
  await tick();
  assert.equal(link.sent.length, sentBefore, 'a settings change reuses the cached org list (no overlay_orgs, nothing to subscribe)');
  assert.equal(feed.current.status, 'no-source');
  assert.match(feed.current.message ?? '', /No orgs selected/);
  setSettings({ partyOverlayEnabled: false });
  feed.resubscribe();
  assert.equal(feed.current.status, 'off');
});

test('feed: party source, removal from the party, offline link', () => {
  const { link, feed, setSettings } = makeFeed({ partyOverlaySource: 'party' });
  feed.resubscribe();
  assert.deepEqual(link.sent[0].payload, { scope: 'party' });
  link.sent[0].ack!({ ...ackOk(), source: { scope: 'party', id: 'p1', label: 'Wing' }, party: { id: 'p1', name: 'Wing', code: 'ABCDEF', ownerId: 'u1', members: [] } });
  link.handlers.get('overlay_party')!(null);
  assert.equal(feed.current.status, 'no-party');
  link.authenticated = false;
  setSettings({});
  feed.resubscribe();
  assert.equal(feed.current.status, 'connecting');
});

test('feed: selfId from the ack stays on the party across broadcasts; a broadcast asks for nothing', () => {
  const { link, feed } = makeFeed({ partyOverlaySource: 'party' });
  feed.resubscribe();
  const party = { id: 'g1', name: 'In-game party', source: 'game', ownerId: '', members: [{ userId: 'aa11', name: 'Bo' }] };
  link.sent[0].ack!({ ...ackOk(), source: { scope: 'party', id: 'g1', label: 'In-game party' }, selfId: 'aa11', party: { ...party, selfId: 'aa11' } });
  link.handlers.get('overlay_party')!({ ...party, members: [...party.members, { userId: 'bb22', name: 'Ava' }] });
  assert.equal(feed.current.party?.selfId, 'aa11');
  assert.equal(feed.current.party?.members.length, 2);
  assert.equal(link.sent.length, 1);
});

test('overlay source: the party while in one, else the org, unless the player picked', () => {
  assert.equal(overlaySource(null, true), 'party');
  assert.equal(overlaySource(null, false), 'org');
  assert.equal(overlaySource('org', true), 'org');
  assert.equal(overlaySource('party', false), 'party');
  // the store holds the default 'org' for everyone: that alone is not a pick
  assert.equal(pickedSource('org', undefined), null);
  assert.equal(pickedSource('org', true), 'org');
  assert.equal(pickedSource('party', undefined), 'party');
  const stored = new Map<string, unknown>();
  markOverlaySwitchTouched({ get: (k: string) => stored.get(k), set: (k: string, v: unknown) => void stored.set(k, v) }, { partyOverlaySource: 'org' });
  assert.equal(stored.get(SOURCE_PICKED_KEY), true);
  assert.equal(isGameParty({ source: 'game' }), true);
  assert.equal(isGameParty({ source: 'code' }), false);
  assert.equal(isGameParty(null), false);
});

test('party line: seen after 5 s of visible time in total', () => {
  let t = 0;
  const clock = seenClock(() => t);
  clock.set(true);
  t = 3000;
  clock.set(false);
  t = 60_000;
  assert.equal(clock.left(), 2000, 'hidden time does not count');
  clock.set(true);
  t = 62_000;
  assert.equal(clock.left(), 0);
});

test('party line: which one is due, and only a line that names gear is one for gear', () => {
  assert.equal(partyLine({ partyNoticeDue: true, gearNoticeDue: true }), 'all');
  assert.equal(partyLine({ partyNoticeDue: false, gearNoticeDue: true }), 'gear-party');
  assert.equal(partyLine({ gearNoticeDue: true, gearOrgNoticeDue: true }), 'gear');
  assert.equal(partyLine({ gearNoticeDue: false, gearOrgNoticeDue: true }), 'gear-orgs', 'nothing for the party: the line does not name it');
  assert.equal(partyLine({ partyNoticeDue: true }), 'old', 'a server from before gear');
  assert.equal(partyLine({ partyNoticeDue: false, gearNoticeDue: false }), null);
  assert.equal(partyLine({}), null);
  for (const line of ['all', 'gear'] as const) assert.match(PARTY_LINE_TEXT[line], /gear and injuries/);
  assert.doesNotMatch(PARTY_LINE_TEXT.old, /gear|injur/);
});

for (const line of ['all', 'gear', 'old'] as const)
  test(`party line '${line}': Don't share turns off what the line was about, and says so`, () => {
    const { patch, text } = declineFor(line);
    if (line === 'gear') {
      assert.deepEqual(patch, { gear: { orgs: [], party: false } });
      assert.equal(text, 'Your party and orgs do not see your gear and injuries.');
    } else {
      assert.deepEqual(Object.keys(patch).sort(), ['contracts', 'gear', 'location', 'status', 'telemetry']);
      assert.equal(text, line === 'old' ? 'Nothing is shared with your party.' : "Sharing with your party is off. Your orgs don't see your gear.");
    }
  });

test("party line: Don't share takes everything from the party, and of the orgs only gear", () => {
  assert.deepEqual(PARTY_DECLINE, { location: { party: false }, contracts: { party: false }, status: { party: false }, telemetry: { party: false }, gear: { orgs: [], party: false } });
});

test('gear line: offered without a party to somebody whose org gets telemetry', () => {
  const due = { gearOrgNoticeDue: true, telemetry: { orgs: ['AAA'] } };
  assert.equal(noticeToOffer(due, false), 'gear-orgs');
  assert.equal(noticeToOffer({ ...due, partyNoticeDue: true }, false), 'all');
  assert.equal(noticeToOffer({ ...due, telemetry: { orgs: [] } }, false), null);
  assert.equal(noticeToOffer({ ...due, telemetry: { orgs: [] } }, true), 'gear-orgs');
  assert.equal(noticeToOffer({ gearNoticeDue: true, telemetry: { orgs: ['AAA'] } }, false), null, 'gear for the party alone waits for a party');
  assert.equal(noticeToOffer({ partyNoticeDue: true, telemetry: { orgs: ['AAA'] } }, false), null, 'the party line waits for a party');
});

// What GET me/sharing answers for somebody who saved a choice: the ship goes to the party, one org gets telemetry.
const CHOSE = { partyAllNoticeDue: true, partyNoticeDue: false, gearNoticeDue: false, gearOrgNoticeDue: false, telemetry: { orgs: ['AAA'], party: true }, location: { party: false }, contracts: { party: false }, status: { party: true }, spending: { party: false }, gear: { party: true } };
const NEW = { ...CHOSE, partyNoticeDue: true, gearNoticeDue: true, gearOrgNoticeDue: true, status: { party: false }, gear: { party: false } };

test('everything-line: somebody new gets the whole sentence; orgs are named only when they get gear with it', () => {
  assert.deepEqual(everythingLine(NEW), { kind: 'new', orgs: true, text: 'Your party can see your health, ship, location, contracts and spending; your party and orgs, your gear and injuries.' });
  assert.deepEqual(everythingLine({ ...NEW, telemetry: { orgs: [] } }), { kind: 'new', orgs: false, text: 'Your party can see your health, ship, location, contracts, spending, gear and injuries.' });
});

test('everything-line: everybody else is told only what is new for them', () => {
  assert.deepEqual(everythingLine(CHOSE), { kind: 'more', orgs: false, text: 'Your party can now also see your location, contracts and spending.' });
  assert.equal(offerText(everythingLine({ ...CHOSE, gear: { party: false } })!), 'Your party can now also see your location, contracts, spending, gear and injuries.');
  assert.equal(offerText(everythingLine({ ...CHOSE, gear: { party: false }, gearOrgNoticeDue: true })!), 'Your party can now also see your location, contracts and spending; your party and orgs, your gear and injuries.');
  assert.equal(offerText(everythingLine({ ...CHOSE, gearOrgNoticeDue: true })!), 'Your party can now also see your location, contracts and spending; your orgs, your gear and injuries.');
  const onlyGear = { ...CHOSE, location: { party: true }, contracts: { party: true }, spending: { party: true }, gear: { party: false } };
  assert.equal(offerText(everythingLine(onlyGear)!), 'Your party can now also see your gear and injuries.');
  assert.equal(offerText(everythingLine({ ...onlyGear, gearOrgNoticeDue: true })!), 'Your party and orgs can now see your gear and injuries.');
  // an item the answer does not have is not named, and no line ever names the body cam
  assert.doesNotMatch(offerText(everythingLine({ ...NEW, ...{ bodycam: { party: false } } })!), /cam/i);
});

test('everything-line: instead of the older lines in a party; outside one, and from an older server, as before', () => {
  assert.equal((offerFor(NEW, true) as { kind: string }).kind, 'new');
  assert.equal(offerFor(NEW, false), 'all', 'no party: the line from before');
  assert.equal(offerFor({ ...CHOSE, gearOrgNoticeDue: true }, false), 'gear-orgs', 'no party: the gear line');
  assert.equal(offerFor(CHOSE, false), null);
  assert.equal(offerFor({ ...NEW, partyAllNoticeDue: undefined }, true), 'all', 'a server without the flag');
  assert.equal(offerFor({ ...CHOSE, partyAllNoticeDue: false, gearNoticeDue: true }, true), 'gear-party');
});

test("everything-line: Don't share for somebody new takes the whole party; for the others it keeps what was shared", () => {
  assert.deepEqual(declineSteps(everythingLine(NEW)!), { answer: true, patch: { ...PARTY_DECLINE, spending: { party: false } }, text: "Sharing with your party is off. Your orgs don't see your gear." });
  assert.deepEqual(declineSteps(everythingLine({ ...NEW, telemetry: { orgs: [] } })!), { answer: true, patch: { location: { party: false }, contracts: { party: false }, status: { party: false }, telemetry: { party: false }, spending: { party: false } }, text: 'Nothing is shared with your party.' }, 'no org was named: none is spoken of or touched');
  assert.deepEqual(declineSteps(everythingLine(CHOSE)!), { answer: true, patch: null, text: 'Nothing new is shared with your party.' });
  assert.deepEqual(declineSteps(everythingLine({ ...CHOSE, gearOrgNoticeDue: true })!).patch, { gear: { orgs: [] } }, 'gear named for the orgs stays off, the party as it was');
  assert.deepEqual(declineSteps('gear'), { answer: false, ...declineFor('gear') });
});

test('everything-line: with partyAllItems from the server, only what it turns on is named', () => {
  assert.equal(offerText(everythingLine({ ...CHOSE, partyAllItems: ['location', 'contracts'] })!), 'Your party can now also see your location and contracts.');
  assert.equal(offerText(everythingLine({ ...CHOSE, partyAllItems: ['gear'] })!), 'Your party can now also see your gear and injuries.');
});

test("Don't share: both calls at once, only the failed one again, and saved only when both arrived", async () => {
  const sent: string[] = [];
  const waits: number[] = [];
  const answers = ['retry', 'retry', 'ok'] as const;
  let n = 0;
  const saved = await untilSaved(
    [async () => (sent.push('answer'), answers[n++]), async () => (sent.push('patch'), 'ok')],
    async (ms) => void waits.push(ms),
  );
  assert.equal(saved, true);
  assert.deepEqual(sent, ['answer', 'patch', 'answer', 'answer']);
  assert.deepEqual(waits, [1000, 2000]);
  assert.equal(await untilSaved([async () => 'stop'], async () => assert.fail('signed out: no waiting')), false);
});

test("Don't share with the body cam on for the party: no answer says nothing is shared", () => {
  for (const line of [everythingLine(NEW)!, everythingLine({ ...NEW, telemetry: { orgs: [] } })!, 'all', 'old'] as const) {
    const off = declineSteps(line);
    const on = declineSteps(line, true);
    assert.match(on.text, /^Only your body cam is still shared with your party/);
    assert.equal(/orgs/.test(on.text), /orgs/.test(off.text));
    assert.deepEqual(on.patch, off.patch, 'the body cam is left as it is');
  }
  // these speak only of what the line was about, and stay
  for (const line of [everythingLine(CHOSE)!, 'gear', 'gear-party', 'gear-orgs'] as const) assert.equal(declineSteps(line, true).text, declineSteps(line).text);
});

test('party snapshot: only the party lines, multi-line notifications whole, oldest first', () => {
  const s = partySnapshot();
  const login = '<t> [Notice] <AccountLoginCharacterStatus_Character> Character: name Test_Me';
  const social = '<t> [Notice] <SubscribeToPlayerSocial> Subscribing to player 111 social topics';
  const marker = '<t> [Notice] <CPartyMarkerComponent RWES> Streamed in party marker id 5. TrackedEntityId: 222';
  const invite = ['<t> [Notice] <SHUDEvent_OnNotification> Added notification "Test_Ava', '<t> Party Invite Received: Accept Invitation?: " [4] to queue.'];
  const other = ['<t> [Notice] <SHUDEvent_OnNotification> Added notification "Fined 500 UEC: " [5] to queue.', '<t> [Notice] <Actor Death> CActor::Kill: Test_Me', '<t> chat: party at my place'];
  for (const l of [login, ...other, social, ...invite, marker]) s.line(l);
  assert.deepEqual(s.result(), [login, social, ...invite, marker]);
});

test('party snapshot: over the limits, the login and own-id lines stay with the newest of the rest', () => {
  const s = partySnapshot();
  const login = '<AccountLoginCharacterStatus_Character> Test_Me';
  s.line(login);
  for (let i = 0; i < 9000; i++) s.line(`<CPartyMarkerComponent RWES> ${i}`);
  const lines = s.result();
  assert.equal(lines.length, SNAPSHOT_MAX_LINES);
  assert.equal(lines[0], login);
  assert.equal(lines.at(-1), '<CPartyMarkerComponent RWES> 8999');
  const big = partySnapshot();
  for (let i = 0; i < 3000; i++) big.line(`<CPartyMarkerComponent RWES> ${i} ${'x'.repeat(2000)}`);
  const out = big.result();
  assert.ok(Buffer.byteLength(JSON.stringify({ lines: out })) < 800_000);
  assert.ok(out.every((l) => l.length <= 1000) && out.at(-1)!.includes(' 2999 '));
});

test('feed: overlay_revoked shows no access', async () => {
  const { link, feed } = makeFeed();
  feed.resubscribe();
  (await answerOrgs(link)).ack!(ackOk());
  link.handlers.get('overlay_revoked')!({ reason: 'access-revoked' });
  assert.equal(feed.current.status, 'no-access');
  assert.equal(feed.current.roster, null);
});

test('org tag: normalise, validate, sanitise server choices', () => {
  assert.equal(normalizeOrgTag(' void '), 'VOID');
  assert.equal(normalizeOrgTag(''), '');
  assert.equal(normalizeOrgTag('bad tag!'), null);
  assert.equal(normalizeOrgTag('X'.repeat(21)), null);
  assert.deepEqual(
    sanitizeOrgChoices([{ tag: 'wing', name: 'Wingmen' }, { tag: 'VOID', name: 'Voidrunners', primary: true }, { tag: 'VOID' }, { tag: 'no good' }, null]),
    [
      { tag: 'VOID', name: 'Voidrunners', primary: true },
      { tag: 'WING', name: 'Wingmen', primary: false },
    ],
  );
  assert.deepEqual(sanitizeOrgChoices('nope'), []);
});

test('feed.orgs: ack, timeout (older server without overlay_orgs) and offline', async () => {
  const { link, feed, advance } = makeFeed();
  const p1 = feed.orgs();
  assert.equal(link.sent.at(-1)!.event, 'overlay_orgs');
  link.sent.at(-1)!.ack!({ ok: true, orgs: [{ tag: 'void', name: 'V', primary: true }] });
  assert.deepEqual(await p1, [{ tag: 'VOID', name: 'V', primary: true }]);
  const p2 = feed.orgs(5000);
  advance(5001);
  assert.equal(await p2, null);
  link.authenticated = false;
  assert.equal(await feed.orgs(), null);
});

// --- multi-org (0.3.6) ----------------------------------------------------------------------------

test('org selection: all verified orgs minus unticked, org order kept, max 10; toggle keeps the unticked set', () => {
  const orgs = ['VOID', 'WING', 'AAA'].map((tag, i) => ({ tag, name: null, primary: i === 0 }));
  assert.deepEqual(selectedOrgTags(orgs, []), ['VOID', 'WING', 'AAA']);
  assert.deepEqual(selectedOrgTags(orgs, ['wing', 'GONE']), ['VOID', 'AAA']);
  const many = Array.from({ length: 12 }, (_, i) => ({ tag: `O${i}`, name: null, primary: false }));
  assert.equal(selectedOrgTags(many, []).length, 10);
  assert.deepEqual(toggleOrg([], 'WING', false), ['WING']);
  assert.deepEqual(toggleOrg(['WING', 'X'], 'WING', true), ['X']);
  assert.deepEqual(toggleOrg(['WING'], 'WING', false), ['WING']);
});

test('settings: unticked orgs are validated (upper-cased, deduped, junk dropped)', () => {
  assert.deepEqual(sanitizePartyOverlaySetting('partyOverlayOrgsUnticked', ['void', 'VOID', 'bad tag', 3, 'wing']), ['VOID', 'WING']);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayOrgsUnticked', 'VOID'), undefined);
  assert.deepEqual(PARTY_OVERLAY_DEFAULTS.partyOverlayOrgsUnticked, [], 'all orgs selected by default');
});

test('feed multi-org: subscribes to every selected org, one section each; pushes and layouts go to the right one', async () => {
  const { link, feed, advance } = makeFeed({ partyOverlayOrgsUnticked: ['MUTE'] });
  feed.resubscribe();
  const sub = await answerOrgs(link, [{ tag: 'VOID', name: 'Void', primary: true }, { tag: 'mute', name: 'M' }, { tag: 'WING', name: 'Wing' }]);
  assert.deepEqual(sub.payload, { scope: 'org', tags: ['VOID', 'WING'] });
  sub.ack!(multiAck('VOID', 'WING'));
  advance(300);
  assert.equal(feed.current.status, 'live');
  assert.deepEqual(feed.current.sections.map((x) => x.source.id), ['VOID', 'WING']);
  assert.equal(feed.current.sections[1].selfId, 'me-WING');
  link.handlers.get('overlay_roster')!({ ...roster, id: 'WING', generatedAt: 'w2' });
  assert.equal(feed.current.sections[1].roster?.generatedAt, 'w2');
  assert.equal(feed.current.sections[0].roster?.generatedAt, 'a');
  link.handlers.get('overlay_layout')!({ scope: 'org', id: 'WING', version: 5, entries: [], shipsExpandedByDefault: false });
  assert.equal(feed.current.sections[1].layout?.version, 5);
  assert.equal(feed.current.sections[0].layout?.version, 1);
  // losing one org drops only its section
  link.handlers.get('overlay_revoked')!({ reason: 'access-revoked', scope: 'org', id: 'VOID' });
  assert.deepEqual(feed.current.sections.map((x) => x.source.id), ['WING']);
  assert.equal(feed.current.status, 'live');
  assert.equal(feed.current.source?.id, 'WING', 'mirror fields follow the first section');
  link.handlers.get('overlay_revoked')!({ reason: 'access-revoked', scope: 'org', id: 'WING' });
  assert.equal(feed.current.status, 'no-access');
});

test('feed multi-org: no verified orgs, older server fallback to the single tag, org list change re-subscribes', async () => {
  const a = makeFeed();
  a.feed.resubscribe();
  await answerOrgs(a.link, []);
  assert.equal(a.feed.current.status, 'no-source');
  assert.match(a.feed.current.message ?? '', /No verified org/);

  const b = makeFeed({ partyOverlayOrgTag: 'OLD' });
  b.feed.resubscribe();
  const sub = await answerOrgs(b.link, null); // server without overlay_orgs
  assert.deepEqual(sub.payload, { scope: 'org', tag: 'OLD' });

  const c = makeFeed();
  c.feed.resubscribe();
  (await answerOrgs(c.link)).ack!(ackOk());
  const p = c.feed.refreshOrgs();
  c.link.sent.at(-1)!.ack!({ ok: true, orgs: [...VOID_ORG, { tag: 'NEW', name: 'Joined later' }] });
  await p;
  await tick();
  const sub2 = c.link.sent.at(-1)!;
  assert.equal(sub2.event, 'overlay_subscribe');
  assert.deepEqual(sub2.payload, { scope: 'org', tags: ['VOID', 'NEW'] }, 'a newly joined org is on without ticking it');
});

test('feed multi-org: a server without tags support ("bad tag") gets the first org as a single tag', async () => {
  const { link, feed } = makeFeed();
  feed.resubscribe();
  const sub = await answerOrgs(link, [...VOID_ORG, { tag: 'WING', name: 'W' }]);
  sub.ack!({ ok: false, error: 'bad tag' });
  const retry = link.sent.at(-1)!;
  assert.deepEqual(retry.payload, { scope: 'org', tag: 'VOID' });
  retry.ack!(ackOk());
  assert.equal(feed.current.status, 'live');
  assert.deepEqual(feed.current.sections.map((x) => x.source.id), ['VOID']);
});

test('feed multi-org: org list cached across settings saves; a failed refetch on reconnect keeps it', async () => {
  const { link, feed, advance, setSettings } = makeFeed();
  feed.resubscribe();
  (await answerOrgs(link, [...VOID_ORG, { tag: 'WING', name: 'W' }])).ack!(multiAck('VOID', 'WING'));
  const orgsCalls = () => link.sent.filter((x) => x.event === 'overlay_orgs').length;
  for (let i = 0; i < 5; i++) {
    setSettings({ partyOverlayCompact: i % 2 === 0 });
    feed.resubscribe();
    await tick();
  }
  assert.equal(orgsCalls(), 1, 'five settings saves, still one overlay_orgs');
  assert.deepEqual(link.sent.at(-1)!.payload, { scope: 'org', tags: ['VOID', 'WING'] });
  // reconnect: refetch; it times out (rate-limited / slow) -> the cached list is used, not the legacy tag
  link.events.get('authenticated')!();
  assert.equal(orgsCalls(), 2);
  advance(5001);
  await tick();
  assert.deepEqual(link.sent.at(-1)!.payload, { scope: 'org', tags: ['VOID', 'WING'] });
});

test('sections: a member in two orgs is listed once, in the first section (by vid, not name); online = real org total', () => {
  const m = (userId: string, name: string, status = 'on-foot') => ({ userId, name, status, health: 100, o2: null, shipKey: null }) as any;
  const sec = (id: string, members: any[], vids?: Record<string, string>) => ({ source: { scope: 'org' as const, id, label: `[${id}]` }, selfId: null, layout: null, vids, roster: { scope: 'org' as const, id, generatedAt: 'x', members, ships: [] } });
  // Bo is a1 in A and b1 in B (room ids differ) with the same vid; "Twin" in B is a different person with the same name
  const out = mergeSections([
    sec('A', [m('a1', 'Bo'), m('a2', 'Ava', 'offline'), m('a3', 'Twin')], { a1: 'v-bo', a2: 'v-ava', a3: 'v-twin1' }),
    sec('B', [m('b1', 'Bo'), m('b2', 'Cy'), m('b3', 'Twin')], { b1: 'v-bo', b2: 'v-cy', b3: 'v-twin2' }),
  ]);
  assert.deepEqual(out[0].roster!.members.map((x) => x.name), ['Bo', 'Ava', 'Twin']);
  assert.deepEqual(out[1].roster!.members.map((x) => x.name), ['Cy', 'Twin'], 'same name, different vid: both shown');
  assert.deepEqual(out.map((x) => x.online), [2, 3], 'header count = the org\'s real online total');
  assert.deepEqual(out.map((x) => x.shownOnline), [2, 2]);
  // no vids (single org / older server): nothing is merged
  const plain = mergeSections([sec('A', [m('a1', 'Bo')]), sec('B', [m('b1', 'Bo')])]);
  assert.deepEqual(plain.map((x) => x.roster!.members.length), [1, 1]);
});

test('feed multi-org: vids from the ack and overlay_vids updates land on the right section', async () => {
  const { link, feed } = makeFeed();
  feed.resubscribe();
  const ack = multiAck('VOID', 'WING');
  (ack.sections[0] as any).vids = { x1: 'v1' };
  (ack.sections[1] as any).vids = { y1: 'v1' };
  (await answerOrgs(link, [...VOID_ORG, { tag: 'WING', name: 'W' }])).ack!(ack);
  assert.deepEqual(feed.current.sections[1].vids, { y1: 'v1' });
  link.handlers.get('overlay_vids')!({ scope: 'org', id: 'WING', vids: { y1: 'v1', y2: 'v9' } });
  assert.deepEqual(feed.current.sections[1].vids, { y1: 'v1', y2: 'v9' });
  assert.deepEqual(feed.current.sections[0].vids, { x1: 'v1' });
  link.handlers.get('overlay_vids')!({ scope: 'org', id: 'NOPE', vids: { z: 'z' } });
  link.handlers.get('overlay_vids')!(undefined);
  assert.equal(feed.current.sections.length, 2);
});

test('status card: shown without a live roster; "Waiting for Star Citizen" only for the first 30 s', () => {
  assert.equal(overlayCard({ status: 'off' }, null), null);
  assert.equal(overlayCard({ status: 'no-source', message: 'No orgs selected. Tick one in Settings' }, 0)?.detail, 'No orgs selected. Tick one in Settings');
  assert.equal(overlayCard({ status: 'connecting' }, null)?.title, 'Connecting to VOIDLOG.GG');
  const offlineSelf = [{ source: { scope: 'org' as const, id: 'A', label: '[A]' }, selfId: 'me', layout: null, roster: { scope: 'org' as const, id: 'A', generatedAt: 'x', ships: [], members: [{ userId: 'me', name: 'Me', status: 'offline', health: null, o2: null, shipKey: null }] } }] as any;
  assert.equal(overlayCard({ status: 'live', sections: offlineSelf }, 1000)?.title, 'Waiting for Star Citizen');
  assert.equal(overlayCard({ status: 'live', sections: offlineSelf }, WAITING_CARD_MS + 1), null);
  const onlineSelf = JSON.parse(JSON.stringify(offlineSelf));
  onlineSelf[0].roster.members[0].status = 'on-foot';
  assert.equal(overlayCard({ status: 'live', sections: onlineSelf }, 1000), null);
});

test('auto-fit: full if it fits, else compact, else collapse the lowest sections; the main org never collapses', async () => {
  // fake renderer: 3 sections, full rows 400 px each, compact 250, a collapsed section 30
  const height = (p: { compact: boolean; collapsed: number }) => [0, 1, 2].reduce((h, i) => h + (isCollapsed(p, i, 3) ? 30 : p.compact ? 250 : 400), 0);
  const fit = (max: number, userCompact = false) => planFit(3, userCompact, max, async (p) => height(p));
  assert.deepEqual(await fit(1300), { compact: false, collapsed: 0 }, 'everything fits');
  assert.deepEqual(await fit(869), { compact: true, collapsed: 0 }, '1080p: compact fits');
  assert.deepEqual(await fit(600), { compact: true, collapsed: 1 }, 'lowest section folded');
  assert.deepEqual(await fit(320), { compact: true, collapsed: 2 }, 'all but the main org folded');
  assert.deepEqual(await fit(100), { compact: true, collapsed: 2 }, 'nothing fits: most folded, main org still open');
  assert.deepEqual(await fit(1300, true), { compact: true, collapsed: 0 }, 'user compact: never goes back to full');
  assert.deepEqual(await planFit(3, false, null, async () => 99999), { compact: false, collapsed: 0 }, 'unknown height: no fitting');
  assert.equal(isCollapsed({ compact: true, collapsed: 5 }, 0, 3), false);
  assert.deepEqual(fitPlans(1, false), [{ compact: false, collapsed: 0 }, { compact: true, collapsed: 0 }]);
});

// --- 0.3.7: on by default -----------------------------------------------------------------------

test('defaults (fresh install): overlay on, source Org, every verified org ticked', () => {
  assert.equal(PARTY_OVERLAY_DEFAULTS.partyOverlayEnabled, true);
  assert.equal(PARTY_OVERLAY_DEFAULTS.partyOverlaySource, 'org');
  assert.deepEqual(PARTY_OVERLAY_DEFAULTS.partyOverlayOrgsUnticked, []);
});

test('default-on migration: upgrade switches on once; a later "off" sticks; users who chose sticks', () => {
  const store = (init: Record<string, unknown>) => {
    const m = new Map(Object.entries(init));
    return { m, get: (k: string) => m.get(k), set: (k: string, v: unknown) => void m.set(k, v) };
  };
  // upgrade from 0.3.6: the old default (off) was stored, no flags yet -> on, migration recorded
  const up = store({ partyOverlayEnabled: false });
  assert.equal(runPartyOverlayMigration(up), true);
  assert.equal(up.m.get('partyOverlayEnabled'), true);
  assert.equal(up.m.get('partyOverlayDefaultOnMigrated'), true);
  // the user turns it off in Settings -> touched; next start: the migration does nothing, it stays off
  markOverlaySwitchTouched(up, { partyOverlayEnabled: false });
  up.set('partyOverlayEnabled', false);
  assert.equal(runPartyOverlayMigration(up), false);
  assert.equal(up.m.get('partyOverlayEnabled'), false);
  // other settings saves do not count as touching the switch
  const other = store({});
  markOverlaySwitchTouched(other, { partyOverlayCompact: true });
  assert.equal(other.m.get('partyOverlayEnabledTouched'), undefined);
  // fresh install: nothing stored -> on (same as the default), recorded
  const fresh = store({});
  assert.equal(runPartyOverlayMigration(fresh), true);
  assert.equal(fresh.m.get('partyOverlayEnabled'), true);
  // touched but not yet migrated (switch used in 0.3.7 before the migration ran): the choice wins
  assert.deepEqual(partyOverlayDefaultOnMigration({ migrated: undefined, touched: true }), { migrated: true });
  assert.equal(partyOverlayDefaultOnMigration({ migrated: true, touched: undefined }), null);
});

// ---- Which org sections are drawn: main org always, others only with someone else online ----
type Who = [roomId: string, name: string, vid: string, status: string];
const room = (id: string, people: Who[]): OverlaySectionState => ({
  source: { scope: 'org', id, label: `[${id}]` },
  selfId: `${id}-me`, // the player has a different member id in every room, and the same vid
  layout: null,
  vids: Object.fromEntries(people.map(([uid, , vid]) => [uid, vid])),
  roster: { scope: 'org', id, generatedAt: 'x', ships: [], members: people.map(([userId, name, , status]) => ({ userId, name, status: status as any, health: 100, o2: null, shipKey: null })) },
});
const me = (id: string, status = 'foot'): Who => [`${id}-me`, 'Me', 'v-me', status];
const shown = (secs: Array<{ source: { id: string }; roster: any }>) => secs.map((x) => `${x.source.id}:${x.roster.members.map((m: any) => m.name).join(',')}`);
const three = (trdr = 'offline', wingShared = 'offline', meStatus = 'foot') => [
  room('MAIN', [me('MAIN', meStatus), ['MAIN-a', 'Ava', 'v-ava', wingShared], ['MAIN-b', 'Bo', 'v-bo', 'offline']]),
  room('TRDR', [me('TRDR', meStatus), ['TRDR-m', 'Mo', 'v-mo', trdr]]),
  room('WING', [me('WING', meStatus), ['WING-a', 'Ava', 'v-ava', wingShared], ['WING-r', 'Rex', 'v-rex', 'offline']]),
];

test('org visibility: main org only when nobody else is online (the player is in it, also while offline)', () => {
  const v = visibleSections(three(), { showEmpty: false, now: 1000, seen: {} });
  assert.deepEqual(shown(v.sections), ['MAIN:Me,Ava,Bo']);
  assert.equal(v.nextCheckAt, null);
  const offline = visibleSections(three('offline', 'offline', 'offline'), { showEmpty: false, now: 1000, seen: {} });
  assert.deepEqual(shown(offline.sections), ['MAIN:Me,Ava,Bo'], 'the main org stays even before the game sends anything');
});

test('org visibility: another org appears as soon as one of its other members comes online', () => {
  let seen: OrgSeenMap = {};
  let v = visibleSections(three(), { showEmpty: false, now: 1000, seen });
  seen = v.seen;
  assert.deepEqual(v.sections.map((x) => x.source.id), ['MAIN']);
  v = visibleSections(three('foot'), { showEmpty: false, now: 2000, seen });
  assert.deepEqual(shown(v.sections), ['MAIN:Me,Ava,Bo', 'TRDR:Me,Mo'], 'the player is in every shown org, marked as you; others once');
  assert.equal(v.sections[1].online, 2, 'header count is still the org\'s real online total (incl. the player)');
});

test('org visibility: it goes again after the grace period once they all left, without flickering on short drops', () => {
  let v = visibleSections(three('foot'), { showEmpty: false, now: 0, seen: {} });
  const t0 = 10_000;
  // Mo logs off: TRDR stays for the grace period from now, and says when to look again
  v = visibleSections(three('offline'), { showEmpty: false, now: t0, seen: v.seen });
  assert.deepEqual(v.sections.map((x) => x.source.id), ['MAIN', 'TRDR']);
  assert.equal(v.nextCheckAt, t0 + EMPTY_ORG_GRACE_MS);
  v = visibleSections(three('offline'), { showEmpty: false, now: t0 + 1000, seen: v.seen });
  assert.equal(v.nextCheckAt, t0 + EMPTY_ORG_GRACE_MS, 'the grace is not restarted by later empty pushes');
  // a relog inside the grace: still there, and the next drop starts a new grace
  v = visibleSections(three('foot'), { showEmpty: false, now: t0 + 30_000, seen: v.seen });
  assert.equal(v.nextCheckAt, null);
  v = visibleSections(three('offline'), { showEmpty: false, now: t0 + 31_000, seen: v.seen });
  assert.deepEqual(v.sections.map((x) => x.source.id), ['MAIN', 'TRDR']);
  assert.equal(v.nextCheckAt, t0 + 31_000 + EMPTY_ORG_GRACE_MS);
  // nobody back: gone after the grace, and forgotten (no grace the next time it is empty)
  v = visibleSections(three('offline'), { showEmpty: false, now: t0 + 31_000 + EMPTY_ORG_GRACE_MS, seen: v.seen });
  assert.deepEqual(v.sections.map((x) => x.source.id), ['MAIN']);
  assert.equal(v.nextCheckAt, null);
  assert.deepEqual(v.seen, {});
});

test('org visibility: the grace runs from when the org is first seen empty, not from the last push with someone online', () => {
  let v = visibleSections(three('foot'), { showEmpty: false, now: 0, seen: {} });
  // no roster push for 10 minutes while Mo idles online, then the push that says he left
  v = visibleSections(three('offline'), { showEmpty: false, now: 600_000, seen: v.seen });
  assert.deepEqual(v.sections.map((x) => x.source.id), ['MAIN', 'TRDR']);
  assert.equal(v.nextCheckAt, 600_000 + EMPTY_ORG_GRACE_MS);
});

test('org visibility: "Show orgs with nobody online" keeps every ticked org', () => {
  const v = visibleSections(three(), { showEmpty: true, now: 1000, seen: {} });
  assert.deepEqual(shown(v.sections), ['MAIN:Me,Ava,Bo', 'TRDR:Me,Mo', 'WING:Me,Rex'], 'Ava stays listed once, under MAIN; the player is in each org');
  assert.equal(v.nextCheckAt, null);
});

test('org visibility: a member in several orgs is listed once; an org whose only online member is shown above stays hidden', () => {
  const v = visibleSections(three('offline', 'foot'), { showEmpty: false, now: 1000, seen: {} });
  assert.deepEqual(shown(v.sections), ['MAIN:Me,Ava,Bo'], 'Ava (online) is in MAIN and WING: listed under MAIN, WING has nobody new');
  const both = visibleSections(three('foot', 'foot'), { showEmpty: false, now: 1000, seen: {} });
  assert.deepEqual(shown(both.sections), ['MAIN:Me,Ava,Bo', 'TRDR:Me,Mo']);
  // Rex (online) is in TRDR and WING: TRDR shows him, WING has nobody new and stays hidden
  const rexBoth = [three()[0], room('TRDR', [me('TRDR'), ['TRDR-r', 'Rex', 'v-rex', 'foot']]), room('WING', [me('WING'), ['WING-r', 'Rex', 'v-rex', 'foot']])];
  assert.deepEqual(shown(visibleSections(rexBoth, { showEmpty: false, now: 1, seen: {} }).sections), ['MAIN:Me,Ava,Bo', 'TRDR:Me,Rex']);
  const rexWingOnly = [three()[0], room('TRDR', [me('TRDR'), ['TRDR-m', 'Mo', 'v-mo', 'offline']]), room('WING', [me('WING'), ['WING-m', 'Mo', 'v-mo', 'offline'], ['WING-r', 'Rex', 'v-rex', 'foot']])];
  assert.deepEqual(shown(visibleSections(rexWingOnly, { showEmpty: false, now: 1, seen: {} }).sections), ['MAIN:Me,Ava,Bo', 'WING:Me,Mo,Rex'], 'hidden TRDR does not claim offline Mo: he is listed under WING');
});

test('org visibility: party mode and a single section pass through unchanged', () => {
  const party: OverlaySectionState = { ...room('P1', [me('P1'), ['P1-x', 'X', 'v-x', 'offline']]), source: { scope: 'party', id: 'P1', label: 'party' } };
  assert.deepEqual(shown(visibleSections([party], { showEmpty: false, now: 1, seen: {} }).sections), ['P1:Me,X']);
  assert.deepEqual(shown(visibleSections([three()[1]], { showEmpty: false, now: 1, seen: {} }).sections), ['TRDR:Me,Mo']);
});

test('settings: "Show orgs with nobody online" is off by default and only takes booleans', () => {
  assert.equal(PARTY_OVERLAY_DEFAULTS.partyOverlayShowEmptyOrgs, false);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayShowEmptyOrgs', true), true);
  assert.equal(sanitizePartyOverlaySetting('partyOverlayShowEmptyOrgs', 'yes'), undefined);
});

test('org sections: the player is listed in every shown org (as you), other shared members once; counts are of others', () => {
  const v = visibleSections(three('foot', 'foot'), { showEmpty: true, now: 1, seen: {} });
  assert.deepEqual(v.sections.map((x) => x.roster!.members.filter((m) => m.userId === x.selfId).map((m) => m.name)), [['Me'], ['Me'], ['Me']]);
  assert.deepEqual(shown(v.sections), ['MAIN:Me,Ava,Bo', 'TRDR:Me,Mo', 'WING:Me,Rex']);
  assert.deepEqual(v.sections.map((x) => x.shownOnline), [1, 1, 0], '"+N more online" counts other members only');
});

test('feed: an in-game party becomes available -> subscribe again; not when it is already shown, or in org mode', () => {
  const { link, feed, setSettings } = makeFeed({ partyOverlaySource: 'party' });
  feed.resubscribe();
  link.sent[0].ack!({ ok: false, error: 'no-party' });
  assert.equal(feed.current.status, 'no-party');
  link.handlers.get('overlay_party_available')!({ id: 'g1', source: 'game' });
  assert.deepEqual(link.sent[1]?.payload, { scope: 'party' });
  const game = { id: 'g1', name: 'In-game party', source: 'game', ownerId: '', max: 10, members: [{ userId: 'm1', name: 'Test_Ava' }, { userId: 'm2', name: 'Test_Bo' }], selfId: 'm1', isOwner: false };
  link.sent[1].ack!({ ...ackOk(), source: { scope: 'party', id: 'g1', label: 'In-game party' }, selfId: 'm1', party: game });
  assert.deepEqual([feed.current.status, feed.current.party?.source, feed.current.party?.isOwner], ['live', 'game', false]);
  // a broadcast of the in-game party: nobody owns it, so no code is asked for
  link.handlers.get('overlay_party')!({ ...game, selfId: undefined, isOwner: undefined });
  assert.equal(link.sent.length, 2, 'no "get" for a party nobody owns');
  // the same party again: nothing to do
  link.handlers.get('overlay_party_available')!({ id: 'g1', source: 'game' });
  assert.equal(link.sent.length, 2);
  // another party (a code party after leaving the in-game one): subscribe again
  link.handlers.get('overlay_party_available')!({ id: 'p7', source: 'code' });
  assert.deepEqual(link.sent[2]?.payload, { scope: 'party' });
  // org mode or overlay off: ignored
  setSettings({ partyOverlaySource: 'org' });
  link.handlers.get('overlay_party_available')!({ id: 'g2' });
  setSettings({ partyOverlaySource: 'party', partyOverlayEnabled: false });
  link.handlers.get('overlay_party_available')!({ id: 'g2' });
  assert.equal(link.sent.length, 3);
});

test('feed: leaving shows no party at once, then subscribes again', async () => {
  const { link, feed } = makeFeed({ partyOverlaySource: 'party' });
  feed.resubscribe();
  const game = { id: 'g1', name: 'In-game party', source: 'game', ownerId: '', members: [{ userId: 'm1', name: 'Test_Ava' }], selfId: 'm1', isOwner: false };
  link.sent[0].ack!({ ...ackOk(), source: { scope: 'party', id: 'g1', label: 'In-game party' }, selfId: 'm1', party: game });
  const left = feed.party('leave');
  link.sent[1].ack!({ ok: true });
  assert.deepEqual((await left).ok, true);
  assert.deepEqual([feed.current.status, feed.current.party], ['no-party', null]);
  assert.deepEqual(link.sent[2]?.payload, { scope: 'party' });
});

test('every listed ship gives an address on our own site', () => {
  const ships = (topviews as { ships: string[] }).ships;
  assert.ok(ships.length >= 257 && ['orig_m60', 'rsi_skylark', 'anvl_lightning_f8'].every((k) => ships.includes(k)));
  for (const k of [...ships, 'anvl_hm6_spartan', 'rsi_skylark']) assert.match(topViewUrl(k) ?? '', /^https:\/\/voidlog\.gg\/images\/ships\/top\/[a-z0-9_]+\.webp$/, k);
});

test('a ship that has no picture is asked for once; a listed one is asked again', () => {
  const guess = topViewUrl('RSI_Not_Drawn')!;
  noPicture(guess);
  assert.equal(topViewUrl('RSI_Not_Drawn'), null);
  const listed = topViewUrl('ORIG_M60')!;
  noPicture(listed); // offline for a moment
  assert.equal(topViewUrl('ORIG_M60'), listed);
});
