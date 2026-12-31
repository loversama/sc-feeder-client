/**
 * Body cams on the Telemetry page (electron/modules/telemetry/page-bodycams.ts) with a fake server and socket.
 * Made-up players only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BodycamWall, LIST_MS, type CamSocket } from '../../electron/modules/telemetry/page-bodycams';
import type { CamLive, CamWall } from '../../shared/telemetry/bodycam-types';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

function setup(o: { orgs?: string[]; signedIn?: boolean } = {}) {
  let now = 1_000_000;
  const timers: Array<{ fn: () => void; at: number; id: number }> = [];
  let tid = 0;
  const calls: string[] = [];
  /** org tag -> listing (null = 403 for that org) */
  const listings: Record<string, any[] | null> = { WING: [], TEST: [] };
  const frames: Record<string, number> = {};
  let signedIn = o.signedIn ?? true;
  const handlers = new Map<string, Set<(...a: any[]) => void>>();
  const emitted: Array<{ event: string; payload: any }> = [];
  const vitalsAsked: string[][] = [];
  let watchAck: any = { ok: true, fps: 5, width: 480, height: 270 };
  const socket: CamSocket = {
    connected: true,
    emit: (event, payload, ack) => {
      emitted.push({ event, payload });
      if (event === 'bodycam_live_watch') ack?.(watchAck);
      else ack?.({ ok: true });
    },
    on: (e, fn) => void (handlers.get(e) ?? handlers.set(e, new Set()).get(e)!).add(fn),
    off: (e, fn) => void handlers.get(e)?.delete(fn),
  };
  const fire = (e: string, payload?: any) => [...(handlers.get(e) ?? [])].forEach((fn) => fn(payload));
  const wall = new BodycamWall({
    isSignedIn: () => signedIn,
    selfId: () => 'me',
    socket: () => socket,
    vitals: async (tags) => {
      vitalsAsked.push(tags);
      return new Map([['u-ava', { condition: 'ok', conditionAt: null, health: 90, oxygen: 100, heartRate: 72, status: 'In ship', ship: 'Cutlass Black', role: 'Pilot', signal: 'ok' } as const]]);
    },
    selfCam: () => ({ sharing: true, live: false, viewers: 0, stoppedOnWebsite: false }),
    now: () => now,
    setTimer: (fn, ms) => (timers.push({ fn, at: now + ms, id: ++tid }), tid),
    clearTimer: (t) => {
      const i = timers.findIndex((x) => x.id === t);
      if (i >= 0) timers.splice(i, 1);
    },
    get: async (p) => {
      calls.push(p);
      if (p === '/telemetry/bodycam/status') return { status: 200, body: { enabled: true } };
      if (p === '/overlay/my-orgs') return { status: 200, body: { orgs: (o.orgs ?? ['WING', 'TEST']).map((tag) => ({ tag })) } };
      const m = p.match(/^\/telemetry\/bodycam\/org\/([^/]+)$/);
      if (m) {
        const l = listings[m[1]];
        return l === null ? { status: 403, body: null } : { status: 200, body: { tag: m[1], frames: l ?? [] } };
      }
      return { status: 404, body: null };
    },
    getBytes: async (p) => {
      calls.push(p);
      frames[p] = (frames[p] ?? 0) + 1;
      return { status: 200, bytes: JPEG };
    },
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const advance = async (ms: number) => {
    now += ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      due.fn();
      for (let i = 0; i < 10; i++) await flush();
    }
  };
  const walls: CamWall[] = [];
  const lives: Array<CamLive | null> = [];
  const show = async (id = 1) => {
    wall.show(id, (w) => walls.push(w), (l) => lives.push(l));
    for (let i = 0; i < 10; i++) await flush();
  };
  return { vitalsAsked, wall, listings, calls, frames, emitted, fire, advance, show, walls, lives, setSignedIn: (v: boolean) => (signedIn = v), setWatchAck: (a: any) => (watchAck = a), last: () => walls.at(-1)!, timers };
}

const sharer = (userId: string, username: string, x: any = {}) => ({ userId, username, ageMs: 2000, live: true, ...x });

test('only people the server lists as sharing appear; someone who does not share never does', async () => {
  const t = setup();
  t.listings.WING = [sharer('u-ava', 'Test_Ava'), sharer('me', 'Myself')];
  t.listings.TEST = [sharer('u-ava', 'Test_Ava'), sharer('u-bo', 'Test_Bo', { live: false })];
  await t.show();
  const w = t.last();
  assert.equal(w.status, 'ready');
  assert.deepEqual(w.people.map((p) => [p.username, p.org, p.ship, p.canLive, !!p.image, p.vitals?.heartRate ?? null]), [
    ['Test_Ava', 'WING', 'Cutlass Black', true, true, 72],
    ['Test_Bo', 'TEST', '', false, true, null], // shares the cam, not telemetry: vitals not shared
  ]);
  assert.deepEqual(t.vitalsAsked.at(-1)?.sort(), ['TEST', 'WING'], 'vitals only from the orgs the listed cams come from');
  // u-cy is on the ship list (shares telemetry) but not on any body-cam listing: never shown
  assert.ok(!w.people.some((p) => p.userId === 'u-cy' || p.userId === 'me'), 'not sharing / yourself: not listed');
  // a still older than a minute is not shown
  t.listings.TEST = [sharer('u-bo', 'Test_Bo', { ageMs: 90_000 })];
  await t.advance(LIST_MS);
  assert.deepEqual(t.last().people.map((p) => p.username), ['Test_Ava']);
});

test('a still is downloaded only when it changed', async () => {
  const t = setup({ orgs: ['WING'] });
  t.listings.WING = [sharer('u-ava', 'Test_Ava', { ageMs: 0 })];
  await t.show();
  const path = '/telemetry/bodycam/org/WING/u-ava/frame';
  assert.equal(t.frames[path], 1);
  t.listings.WING = [sharer('u-ava', 'Test_Ava', { ageMs: LIST_MS })]; // same picture, older
  await t.advance(LIST_MS);
  assert.equal(t.frames[path], 1);
  t.listings.WING = [sharer('u-ava', 'Test_Ava', { ageMs: 1000 })]; // a new one
  await t.advance(LIST_MS);
  assert.equal(t.frames[path], 2);
});

test('leaving the org (403 from then on) ends both the still and the live view', async () => {
  const t = setup({ orgs: ['WING'] });
  t.listings.WING = [sharer('u-ava', 'Test_Ava')];
  await t.show();
  t.wall.watch(1, 'u-ava');
  t.fire('bodycamLiveFrame', { userId: 'u-ava', frame: JPEG });
  assert.equal(t.lives.at(-1)!.status, 'live');
  assert.ok(t.lives.at(-1)!.image?.startsWith('data:image/jpeg;base64,'));
  t.listings.WING = null; // the server now refuses: not a member any more
  await t.advance(LIST_MS);
  assert.deepEqual(t.last().people, []);
  assert.equal(t.lives.at(-1)!.status, 'ended');
  assert.ok(t.emitted.some((e) => e.event === 'bodycam_live_unwatch' && e.payload.userId === 'u-ava'), 'the server is told to stop');
  // frames that still arrive are not shown
  t.fire('bodycamLiveFrame', { userId: 'u-ava', frame: JPEG });
  assert.equal(t.lives.at(-1)!.status, 'ended');
});

test('the sharer stopping (dropped from the listing) or the server removing the viewer ends live', async () => {
  const t = setup({ orgs: ['WING'] });
  t.listings.WING = [sharer('u-ava', 'Test_Ava')];
  await t.show();
  t.wall.watch(1, 'u-ava');
  t.fire('bodycamLiveEnded', { userId: 'u-ava', reason: 'removed' });
  assert.deepEqual([t.lives.at(-1)!.status, t.lives.at(-1)!.message], ['ended', 'You are no longer allowed to watch this.']);
  t.wall.watch(1, 'u-ava');
  t.listings.WING = [];
  await t.advance(LIST_MS);
  assert.equal(t.lives.at(-1)!.status, 'ended');
  assert.deepEqual(t.last().people, []);
});

test('hidden: no requests at all, and a running live view is stopped on the server', async () => {
  const t = setup({ orgs: ['WING'] });
  t.listings.WING = [sharer('u-ava', 'Test_Ava')];
  await t.show();
  t.wall.watch(1, 'u-ava');
  t.wall.hide(1);
  assert.ok(t.emitted.some((e) => e.event === 'bodycam_live_unwatch'));
  const n = t.calls.length;
  await t.advance(LIST_MS * 10);
  assert.equal(t.calls.length, n, 'nothing asked while hidden');
  assert.equal(t.timers.length, 0, 'no timers left');
  await t.show();
  assert.ok(t.calls.length > n, 'shown again: polling resumes');
});

test('two windows on one person: the server is told to stop when the last one stops', async () => {
  const t = setup({ orgs: ['WING'] });
  t.listings.WING = [sharer('u-ava', 'Test_Ava')];
  await t.show();
  t.wall.show(2, () => {}, () => {});
  t.wall.watch(1, 'u-ava');
  t.wall.watch(2, 'u-ava');
  const stops = () => t.emitted.filter((e) => e.event === 'bodycam_live_unwatch').length;
  t.wall.hide(1);
  assert.equal(stops(), 0, 'the other window still looks');
  t.wall.hide(2);
  assert.equal(stops(), 1);
});

test('signed out: nothing is asked and the widget says so', async () => {
  const t = setup({ signedIn: false });
  await t.show();
  assert.equal(t.last().status, 'signed-out');
  assert.equal(t.calls.length, 0);
});

test('live refused by the server: the reason is shown, nothing keeps running', async () => {
  const t = setup({ orgs: ['WING'] });
  t.listings.WING = [sharer('u-ava', 'Test_Ava'), sharer('u-bo', 'Test_Bo', { live: false })];
  await t.show();
  t.setWatchAck({ ok: false, error: 'too many viewers' });
  t.wall.watch(1, 'u-ava');
  assert.deepEqual([t.lives.at(-1)!.status, t.lives.at(-1)!.message], ['error', 'This stream already has the most viewers allowed.']);
  t.wall.watch(1, 'u-bo');
  assert.equal(t.lives.at(-1)!.status, 'error', 'a player who does not allow live view cannot be watched');
  assert.equal(t.emitted.filter((e) => e.event === 'bodycam_live_watch').length, 1);
});

test('connection lost while watching: live ends, the frozen picture is not kept', async () => {
  const t = setup({ orgs: ['WING'] });
  t.listings.WING = [sharer('u-ava', 'Test_Ava')];
  await t.show();
  t.wall.watch(1, 'u-ava');
  t.fire('bodycamLiveFrame', { userId: 'u-ava', frame: JPEG });
  t.fire('disconnect');
  assert.deepEqual([t.lives.at(-1)!.status, t.lives.at(-1)!.image], ['ended', null]);
});

test('layout: tiles fill the space (large 16:9 tiles for a few cams, more per row when wide or many)', async () => {
  const { fitTiles, liveSplit } = await import('../../shared/telemetry/bodycam-types');
  // 1600x900 page, widget about 1490x790: four cams become a 2x2 of big tiles, not a row of tiny ones
  assert.deepEqual(fitTiles(4, 1490, 790).cols, 2);
  assert.ok(fitTiles(4, 1490, 790).tileW > 650);
  assert.equal(fitTiles(1, 1490, 790).tileW, Math.floor(790 * 16 / 9));
  assert.equal(fitTiles(3, 2400, 600).cols, 3, 'wide: one row of large tiles');
  assert.ok(fitTiles(12, 1490, 790).cols >= 4, 'many: more per row');
  // portrait 680x1180: a column, no big empty area below
  const p = fitTiles(4, 680, 1180);
  assert.ok(p.tileW >= 500 && p.cols === 1, JSON.stringify(p));
  // live open at 1600x900: live stays big, the others become a strip
  const s = liveSplit(4, 1490, 790);
  assert.ok(s.liveH > 500, `live height ${s.liveH}`);
  assert.equal(s.grid.cols, 4);
  // live open in portrait: live across the width, the others fill what is left below
  const q = liveSplit(4, 680, 1180);
  assert.equal(q.liveH, Math.floor(680 * 9 / 16));
  assert.ok(q.grid.tileW >= 300);
});

test('vitals map from a board row; nobody listed = no board asked', async () => {
  const { camVitals } = await import('../../shared/telemetry/bodycam-types');
  const row: any = { condition: 'dead', conditionAt: '2026-12-20T01:00:00Z', health: 0, oxygen: 40, heartRate: 0, status: 'On foot', ship: null, vehicle: null, role: '', signal: 'ok' };
  assert.deepEqual(camVitals(row), { condition: 'dead', conditionAt: '2026-12-20T01:00:00Z', health: 0, oxygen: 40, heartRate: null, status: 'On foot', ship: '', role: '', signal: 'ok' });
  const t = setup({ orgs: ['WING'] });
  await t.show();
  assert.equal(t.vitalsAsked.length, 0);
});

test('card layout: auto-size for many cams, more columns in a portrait window, the size slider wins', async () => {
  const { fitCards } = await import('../../shared/telemetry/bodycam-types');
  const one = fitCards(1, 1490, 790, 96);
  assert.ok(one.cardW >= 600, JSON.stringify(one));
  const ten = fitCards(10, 1490, 790, 96);
  assert.ok(ten.cols >= 4 && ten.cardW >= 200, JSON.stringify(ten));
  const tenPortrait = fitCards(10, 680, 1180, 96);
  assert.ok(tenPortrait.cols >= 2, JSON.stringify(tenPortrait));
  assert.deepEqual(fitCards(10, 1490, 790, 96, 8, 300), { cols: 4, cardW: 300 });
});
