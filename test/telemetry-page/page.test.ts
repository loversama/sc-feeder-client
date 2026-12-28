import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import session from '../telemetry/fixtures/session.json';
import { TelemetryState } from '../../electron/modules/telemetry/telemetry-state';
import { TelemetryPageFeed, TREND_MAX, type FeedSource } from '../../electron/modules/telemetry/page-feed';
import { TelemetryPeople } from '../../electron/modules/telemetry/page-people';
import { expandSession, type SessionFixture } from '../../shared/telemetry/replay';
import { buildRow, foldEvents, eventView, seatName, shieldFaceColor, FACE_LABELS } from '../../shared/telemetry/live-model';
import { crewRoleText } from '../../shared/telemetry/crew-role';
import { flatten } from '../../electron/modules/telemetry/telemetry-state';
import { bubblePaths, bubbleShip, quadrantPaths, quadrantShip, QUADRANT_ORDER_VERIFIED } from './fixtures/shield-faces';
import { topViewUrl } from '../../shared/overlay/overlay-format';
import { pageScale, parseLayout, roomFor, rowCount, rowHeight, rowRules, shrinkEmpty, SIZE_ORDER, SIZES, sizeClass } from '../../src/telemetry/layout/grid';
import { autoView, builtInLayout, LEGEND, VIEW_IDS } from '../../src/telemetry/layout/views';
import type { PersonFrame, TelemetryPageFrame } from '../../shared/telemetry/page-types';

const frames = expandSession(session as unknown as SessionFixture);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeService() {
  const em = new EventEmitter();
  const state = new TelemetryState();
  const src = Object.assign(em, { status: 'streaming', state, recentEvents: [] as any[] }) as unknown as FeedSource & EventEmitter;
  return { src, state, frame: (f: any, now: number) => { for (const e of state.applyFrame(f, now)) { (src.recentEvents as any[]).unshift(e); em.emit('event', e); } em.emit('frame', f); } };
}

test('fixture: plays back, holds no real name, id or clock', () => {
  assert.ok(frames.length > 200);
  const all = JSON.stringify(session);
  assert.ok(!/player_name|contract_id|shard/i.test(all));
  assert.ok(!/_\d{6,}/.test(all.replace(/_7000000000\d\d\b/g, '')), 'entity ids are replaced');
  assert.ok(!/\b1[67]\d{11}\b/.test(all), 'no epoch clock');
  const flying = frames.find((f) => f.frame.vehicle?.state?.flight?.instruments?.speed > 100)!;
  const row = buildRow({ userId: 'me', clientId: '', snapshot: flying.frame, capturedAt: '', receivedAt: new Date().toISOString() }, { now: Date.now(), events: [] });
  assert.equal(row.ship?.name, 'Syulen');
  assert.ok(row.ship!.speed! > 100);
});

test('feed: nothing runs while nobody is looking, a visible window gets everything at once', async (t) => {
  const s = fakeService();
  const feed = new TelemetryPageFeed({ source: s.src, intervalMs: 20 });
  t.after(() => feed.stop());
  s.frame(frames.at(-1)!.frame, Date.now());
  assert.equal(feed.running, false);
  const got: TelemetryPageFrame[] = [];
  feed.subscribe(1, (f) => got.push(f), false);
  assert.equal(feed.running, false, 'a hidden window starts no timer');
  await sleep(60);
  assert.equal(got.length, 0);
  feed.subscribe(1, (f) => got.push(f), true);
  assert.equal(got.length, 1, 'sent immediately');
  assert.ok(got[0].snapshot.actor && got[0].events && got[0].trend);
  feed.subscribe(1, (f) => got.push(f), false);
  assert.equal(feed.running, false);
});

test('feed: 20 game frames a second become at most one update per interval; events only when they change', async (t) => {
  const s = fakeService();
  const feed = new TelemetryPageFeed({ source: s.src, intervalMs: 50 });
  t.after(() => feed.stop());
  const got: TelemetryPageFrame[] = [];
  s.frame(frames.at(-1)!.frame, Date.now());
  feed.subscribe(1, (f) => got.push(f), true);
  const end = Date.now() + 500;
  while (Date.now() < end) {
    s.frame(frames.at(-1)!.frame, Date.now());
    await sleep(5);
  }
  // 10 intervals fit; a loaded PC runs fewer of them, never more
  assert.ok(got.length >= 2 && got.length <= 12, `${got.length} updates`);
  assert.ok(got.slice(1).every((f) => !f.events), 'unchanged events are not sent again');
  const n = got.length;
  await sleep(200);
  assert.ok(got.length - n <= 1, 'quiet game, quiet page');
});

test('feed: only known sections reach the page', (t) => {
  const s = fakeService();
  const feed = new TelemetryPageFeed({ source: s.src });
  t.after(() => feed.stop());
  s.frame({ ...frames.at(-1)!.frame, force_feedback: { gunfire: 1 }, something_new: { secret: 1 } }, Date.now());
  assert.deepEqual(Object.keys(feed.snapshot().snapshot).filter((k) => !['actor', 'vehicle', 'weapons'].includes(k)), []);
});

test('feed: the ship stays through a silence and drops out once reports come without it', (t) => {
  const s = fakeService();
  let now = 1_000_000;
  const feed = new TelemetryPageFeed({ source: s.src, now: () => now });
  t.after(() => feed.stop());
  s.frame(frames.find((f) => f.frame.vehicle)!.frame, now);
  assert.ok(feed.snapshot().snapshot.vehicle);
  now += 3500;
  assert.ok(feed.snapshot().snapshot.vehicle, 'silence: the last state stays, the page says how old it is');
  for (let i = 0; i < 8; i++) s.frame({ actor: { vitals: {}, state: {} } }, (now += 500));
  assert.equal(feed.snapshot().snapshot.vehicle, undefined);
});

test('trends: capped, peaks exact', (t) => {
  const s = fakeService();
  const feed = new TelemetryPageFeed({ source: s.src });
  t.after(() => feed.stop());
  const f = structuredClone(frames.find((x) => x.frame.vehicle?.state?.flight)!.frame);
  for (let i = 0; i < TREND_MAX + 50; i++) {
    f.vehicle.state.flight.instruments.speed = i === TREND_MAX ? 9999 : 10;
    s.frame(f, i * 1000 + 1);
    feed.sample(i * 1000 + 1);
  }
  assert.equal(feed.trend.length, TREND_MAX);
  assert.equal(Math.max(...feed.trend.map((t) => t[1] ?? 0)), 9999);
});

// --- other players -------------------------------------------------------------------------------------
const live = (userId: string, username: string) => ({ userId, username, clientId: 'c', snapshot: { vehicle: { state: { class_name: 'DRAK_Cutlass_Black' } } }, capturedAt: new Date().toISOString(), receivedAt: new Date().toISOString() });

test('people: only who the server returns, never yourself, cached; nothing is asked when signed out', async () => {
  const asked: string[] = [];
  let signedIn = true;
  const p = new TelemetryPeople({
    isSignedIn: () => signedIn,
    selfId: () => 'me',
    get: async (path) => {
      asked.push(path);
      if (path === '/overlay/my-orgs') return { status: 200, body: { orgs: [{ tag: 'AAA' }, { tag: 'BBB' }] } };
      if (path.endsWith('/AAA')) return { status: 200, body: { players: [live('me', 'Self'), live('u1', 'PilotOne')] } };
      return { status: 403, body: null };
    },
  });
  const list = await p.list();
  assert.deepEqual(list.map((x) => [x.userId, x.org, x.ship]), [['u1', 'AAA', 'Cutlass Black']]);
  const n = asked.length;
  await p.list();
  assert.equal(asked.length, n, 'cached');
  signedIn = false;
  assert.deepEqual(await p.list(), []);
  assert.equal(asked.length, n);
});

test('people: watching reports why there is nothing to see, and stops when told', async (t) => {
  let res: any = { status: 403, body: null };
  let calls = 0;
  const p = new TelemetryPeople({ isSignedIn: () => true, selfId: () => 'me', get: async () => (calls++, res) });
  const who = { userId: 'u1', username: 'PilotOne', org: 'AAA', ship: '', receivedAt: '' };
  t.after(() => p.unwatch(1));
  const first = () => new Promise<PersonFrame>((r) => p.watch(1, who, r));
  assert.deepEqual([(await first()) as any].map((f) => f.reason), ['no-access']);
  res = null;
  assert.equal(((await first()) as any).reason, 'offline');
  res = { status: 200, body: { players: [] } };
  assert.equal(((await first()) as any).reason, 'not-live');
  res = { status: 200, body: { players: [live('u1', 'PilotOne'), live('u2', 'Other')], timeline: [{ userId: 'u2', id: 'x', type: 't', at: '', summary: '' }] } };
  const ok = (await first()) as any;
  assert.equal(ok.live.userId, 'u1');
  assert.deepEqual(ok.events, [], "someone else's events are not mixed in");
  assert.equal(ok.kit, undefined, 'they share no gear');
  res.body.players[0] = { ...res.body.players[0], gear: { slots: { core: 'cds_combat_medium_core_01_02_01' } } };
  assert.equal(((await first()) as any).kit.slots.core.cls, 'cds_combat_medium_core_01_02_01');
  p.unwatch(1);
  const n = calls;
  await sleep(30);
  assert.equal(calls, n);
});

// --- layout ---------------------------------------------------------------------------------------------
test('built-in layouts: every view at every size has known widgets, fits its columns and leaves no hole', () => {
  for (const v of VIEW_IDS)
    for (const [s, local] of SIZE_ORDER.flatMap((x) => [[x, false], [x, true]] as const)) {
      const items = builtInLayout(v, s, local);
      if (!local) assert.ok(!items.some((i) => ['quantum', 'contract', 'status'].includes(i.id)), 'nothing empty on another player’s page');
      const cells = new Set<string>();
      for (const i of items) {
        assert.ok(Object.values(LEGEND).includes(i.id));
        assert.ok(i.x >= 0 && i.x + i.w <= SIZES[s].cols, `${v}/${s}/${i.id} fits`);
        for (let x = i.x; x < i.x + i.w; x++) for (let y = i.y; y < i.y + i.h; y++) {
          assert.ok(!cells.has(`${x},${y}`), `${v}/${s} overlap at ${x},${y}`);
          cells.add(`${x},${y}`);
        }
      }
      assert.equal(cells.size, SIZES[s].cols * rowCount(items), `${v}/${s} has a hole`);
    }
});
test('parseLayout refuses shapes that are not rectangles and unknown letters', () => {
  assert.throws(() => parseLayout(['AA', 'AB'], { A: 'a', B: 'b' }));
  assert.throws(() => parseLayout(['Z'], { A: 'a' }));
});
test('rows fill the window, and stop shrinking where they would get unreadable', () => {
  assert.equal(rowHeight(10, 1000 + 9 * 8, 8, 25), 100);
  assert.equal(rowHeight(10, 100, 8, 25), 25);
  // short by under a pixel a row: the rows go that much lower, not into a scrollbar
  assert.equal(rowHeight(10, 241 + 9 * 8, 8, 25), 24.1);
  assert.equal(rowHeight(10, 239 + 9 * 8, 8, 25), 25);
  // never more room than the box has, whatever fraction it ends in
  for (const h of [1041.5, 1042.02, 1042.49, 1042.5, 1042.99, 1043]) assert.ok(roomFor(h) <= h - 0.5 && roomFor(h) > h - 1.5, `${h}`);
  assert.equal(roomFor(0), 0);
  assert.deepEqual([420, 700, 1280, 1920, 2560, 3440].map((w) => sizeClass(w)), ['narrow', 'small', 'medium', 'large', 'large', 'ultra']);
  assert.deepEqual([pageScale(1920, 1080), pageScale(2560, 1440), pageScale(3440, 1440), pageScale(2560, 1080), pageScale(3840, 2160)], [1, 1.2, 1.2, 1, 1.6]);
});
test('Ship systems and Power carry no gear: they never stand without Flight', () => {
  for (const view of VIEW_IDS) for (const size of SIZE_ORDER) for (const local of [false, true]) {
    const ids = builtInLayout(view, size, local).map((i) => i.id);
    if (ids.includes('systems') || ids.includes('power')) assert.ok(ids.includes('flight'), `${view}/${size}/${local}`);
  }
});

test('shape decides before width: portrait windows get portrait layouts, all large ones the same picture', () => {
  const at = (w: number, h: number) => { const z = pageScale(w, h); return sizeClass((w - 16) / z, (h - 160) / z); };
  assert.deepEqual([[768, 1366], [900, 1500], [1080, 1920], [1200, 1920], [1440, 2560], [1600, 2560], [2160, 3840]].map(([w, h]) => at(w, h)), ['tall', 'tall', 'tower', 'tower', 'tower', 'tower', 'tower']);
  assert.equal(at(420, 900), 'narrow');
  assert.equal(at(1280, 1200), 'medium', 'nearly square is not portrait');
});
test('an empty widget with rows of its own shrinks and the rest moves up', () => {
  const items = [{ id: 'a', x: 0, y: 0, w: 24, h: 10 }, { id: 't', x: 0, y: 10, w: 24, h: 14 }, { id: 'b', x: 0, y: 24, w: 12, h: 4 }];
  assert.deepEqual(shrinkEmpty(items, new Set(['t', 'b']), 24).map((i) => [i.y, i.h]), [[0, 10], [10, 2], [12, 4]]);
  assert.equal(shrinkEmpty(items, new Set(), 24), items);
});
test('Auto follows the player', () => {
  assert.equal(autoView({ inShip: false, role: '' }), 'foot');
  assert.equal(autoView({ inShip: true, role: 'Pilot' }), 'pilot');
  assert.equal(autoView({ inShip: true, role: 'Gunner' }), 'crew');
});

// --- wording and small maths -------------------------------------------------------------------------------
test('timeline: repeats fold, game constants do not show', () => {
  const ev = (type: string, summary: string, data?: any, i = Math.random()) => eventView({ id: String(i), type, at: new Date().toISOString(), summary, userId: 'me', data });
  const folded = foldEvents([ev('annunciator_warning', 'Warning light: THR'), ev('annunciator_warning', 'Warning light: THR'), ev('landed', 'Landed')]);
  assert.deepEqual(folded.map((f) => f.times), [2, 1]);
  assert.equal(ev('master_mode_changed', 'Master mode NAVIGATION', { to: 'NAVIGATION' }).text, 'Switched to NAV');
  assert.equal(ev('crew_role_changed', 'Crew role PILOT → CREW', { to: 'CREW' }).text, 'Now crew');
  assert.equal(seatName('AEGS_Idris_Seat_Engineer_700000000009', 'AEGS_Idris_P'), 'Engineer');
});
test('timeline: pad hops and an armistice edge fold into one line with the state now', () => {
  const T = Date.parse('2030-01-01T12:00:00Z');
  const ev = (type: string, summary: string, sec: number, user = 'me', data?: any) => eventView({ id: `${type}${sec}${user}`, type, at: new Date(T + sec * 1000).toISOString(), summary, userId: user, username: user, data } as any);
  // newest first: take-off, landing, take-off, landing within 20 s on a pad
  const hops = foldEvents([ev('landed', 'Landed', 20), ev('took_off', 'Took off', 14), ev('landed', 'Landed', 8), ev('took_off', 'Took off', 0)]);
  assert.deepEqual(hops.map((f) => [f.tag, f.text, f.times]), [['Pad', 'Took off and landed · now landed', 4]]);
  assert.equal(hops[0].at, new Date(T + 20_000).toISOString());
  // A real flight: landed two minutes after take-off stays two lines.
  assert.deepEqual(foldEvents([ev('landed', 'Landed', 120), ev('took_off', 'Took off', 0)]).map((f) => f.times), [1, 1]);
  // Another player's hop does not join yours.
  assert.equal(foldEvents([ev('landed', 'Landed', 10), ev('took_off', 'Took off', 5, 'mate')]).length, 2);
  const edge = foldEvents([
    ev('local_armistice', 'Left the armistice zone', 240, 'me', { tag: 'Armistice' }),
    ev('local_armistice', 'Entered an armistice zone', 120, 'me', { tag: 'Armistice' }),
    ev('local_armistice', 'Left the armistice zone', 60, 'me', { tag: 'Armistice' }),
  ]);
  assert.deepEqual(edge.map((f) => [f.tag, f.text, f.times]), [['Armistice', 'In and out of an armistice zone · now outside', 3]]);
  // Each step must be close to the one before: a gap over 5 min starts a new line.
  assert.equal(foldEvents([ev('local_armistice', 'Left the armistice zone', 400, 'me', { tag: 'Armistice' }), ev('local_armistice', 'Entered an armistice zone', 0, 'me', { tag: 'Armistice' })]).length, 2);
});
test('crew role wording is made with the event, for every consumer', () => {
  assert.deepEqual(['PILOT', 'CREW', 'TURRET', 'UNSPECIFIED', 'NONE', 'ACTOR_CREW_ROLE_COPILOT', ''].map(crewRoleText), ['Now the pilot', 'Now crew', 'Now the turret', 'Off duty', 'Off duty', 'Now the copilot', undefined]);
});
test('shield faces and hull: the shape 5.0 telemetry sends (fixtures/shield-faces.ts)', () => {
  const pick = (snap: any) => flatten(snap).filter(([k]) => /^vehicle\.state\.(health|shields\.)/.test(k)).sort();
  // The recorder writes exactly these paths: numbered faces, one overall hull value.
  assert.deepEqual(pick(bubbleShip), bubblePaths.slice().sort());
  assert.deepEqual(pick(quadrantShip), quadrantPaths.slice().sort());
  const row = (snap: any) => buildRow({ userId: 'me', clientId: '', snapshot: snap, capturedAt: '', receivedAt: new Date().toISOString() }, { now: Date.now(), events: [] }).ship!;
  const bubble = row(bubbleShip), quad = row(quadrantShip);
  // faces.length is the face count; faces keep the game's index order.
  assert.deepEqual([bubble.faces, bubble.shields, bubble.hull], [[60], 60, 85]);
  assert.deepEqual([quad.faces, quad.shields, quad.hull], [[90, 60, 30, 40], 55, 70]);
  assert.equal(FACE_LABELS[1].length, 1);
  assert.equal(FACE_LABELS[4].length, 4);
  // The quadrant order is unverified until someone records hits on one side; once known, pin it here.
  if (QUADRANT_ORDER_VERIFIED) assert.deepEqual(FACE_LABELS[4], QUADRANT_ORDER_VERIFIED);
});
test('shield colours step through the fixed warning colours', () => {
  assert.equal(shieldFaceColor(90), 'var(--tl-shield)');
  // and in the Default look that name is today's colour exactly
  assert.match(readFileSync('src/telemetry/theme.css', 'utf8'), /--tl-shield: var\(--th-shield, #8484fc\);/);
  assert.equal(shieldFaceColor(50), 'var(--tl-warn)');
  assert.equal(shieldFaceColor(5), 'var(--tl-bad)');
});
test('ship picture found for ships FleetYards lists as reworked', () => {
  assert.match(topViewUrl('RSI_Constellation_Andromeda') ?? '', /_gs\.webp$/);
  assert.match(topViewUrl('NOPE_Nothing') ?? '', /nope_nothing\.webp$/);
});

test('ground vehicles: no vehicle section, so the seat name tells which one', async () => {
  const { seatVehicle } = await import('../../shared/telemetry/live-model');
  assert.deepEqual(seatVehicle('TMBL_Nova_SCItem_Seat_CoDriver_700000000001'), { name: 'Nova', maker: 'Tumbril Land Systems', className: 'TMBL_Nova' });
  assert.equal(seatVehicle('RSI_Ursa_Rover_SCItem_Seat_Pilot_700000000002')?.name, 'Ursa Rover');
  assert.equal(seatVehicle('RSI_Polaris_CoPilot_SCItem_SeatDashboard_700000000003')?.name, 'Polaris');
  for (const none of ['Chair_Bar_01_700000000004', '', undefined, 'ABCD_Thing_Seat_1']) assert.equal(seatVehicle(none), null, String(none));
  const seated = (seat: string, vehicle?: any) => buildRow({ userId: 'me', clientId: '', snapshot: { actor: { state: { locomotion: 'ACTOR_LOCOMOTION_STATE_SEATED', seat_name: seat } }, ...(vehicle ? { vehicle } : {}) }, capturedAt: '', receivedAt: new Date().toISOString() }, { now: Date.now(), events: [] });
  const r = seated('TMBL_Nova_SCItem_Seat_CoDriver_700000000001');
  assert.deepEqual(r.vehicle, { name: 'Nova', maker: 'Tumbril Land Systems' });
  assert.equal(r.seat, 'Co-driver');
  assert.equal(seatName('ANVL_Pisces_SCItem_Seat_Pilot_700000000005', 'ANVL_Pisces_C8X'), 'Pilot', 'ship seats lose the SCItem code too');
  assert.equal(seated('TMBL_Nova_SCItem_Seat_CoDriver_700000000001', { state: { class_name: 'TMBL_Nova' } }).vehicle, null, 'a real vehicle section wins');
});

test('Org, Party and Cams are never taller than the page: their one line of text stays on screen', () => {
  for (const view of ['org', 'party', 'cams'] as const)
    for (const size of SIZE_ORDER)
      for (const height of [180, 320, 480, 800]) {
        const items = builtInLayout(view, size);
        const rows = rowCount(items);
        const { gap, minRow } = rowRules(items.length, 8, SIZES[size].minRow);
        const row = rowHeight(rows, height, gap, minRow);
        assert.ok(rows * row + (rows - 1) * gap <= height + 0.01, `${view} ${size} ${height}`);
      }
});

test('feed: a page that is behind gets no queue, only one new frame once it has caught up', async (t) => {
  const s = fakeService();
  const feed = new TelemetryPageFeed({ source: s.src, intervalMs: 20 });
  t.after(() => feed.stop());
  const got: TelemetryPageFrame[] = [];
  s.frame(frames.at(-1)!.frame, Date.now());
  feed.subscribe(1, (f) => got.push(f), true, true);
  for (let i = 0; i < 20; i++) s.frame(frames.at(-1)!.frame, Date.now()), await sleep(10);
  assert.equal(got.length, 1, 'nothing more until the page says it has the first');
  feed.seen(1);
  await sleep(100);
  assert.equal(got.length, 2);
});
