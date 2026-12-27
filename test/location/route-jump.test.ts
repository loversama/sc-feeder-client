/** A route across a quantum jump: the step and the words, with no new reading. Made-up places. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AWAY, LOST_MS, RouteRun, SAY_WHY_MS, type Route, type RouteInput, type RouteSpot } from '../../shared/location/route';
import { bodyById, pointOf } from '../../shared/location/geo';
import { boxState } from '../../shared/location/route-words';

const T = Date.UTC(2026, 11, 27, 18);
const moon = bodyById('daymar')!;
const body: RouteSpot = { name: 'Test Moon', system: 'stanton', place: 'daymar', space: moon.centre };
const site: RouteSpot = { name: "Tester's Main Site", system: 'stanton', body: 'daymar', lat: 10, lon: 20 };
const route: Route = {
  v: 1, id: 'test-route-jump', rev: 1, target: { ...site, kind: 'place' },
  steps: [{ kind: 'quantum', say: 'Quantum to Test Moon', to: body, match: ['Test Moon'] }, { kind: 'ground', say: "Head to Tester's Main Site", to: site }],
};
const FAR = 776_000;
const before: NonNullable<RouteInput['me']> = {
  system: 'stanton', bodyId: null, lat: 0, lon: 0, height: 0, point: { x: moon.centre.x + FAR, y: moon.centre.y, z: moon.centre.z }, error: 30, estimate: false, fixAt: T - 60_000,
};
const input = (now: number, o: Partial<RouteInput> = {}): RouteInput => ({
  now: T + now, telemetry: true, system: 'stanton', path: [], jump: { phase: 'idle', distance: null, eta: null, spool: 0 }, me: null, speed: 0, auto: '', why: '', ...o,
});
type Jump = RouteInput['jump'];
const flying = (distance: number | null): Jump => ({ phase: 'travelling', distance, eta: 20 });
const ended = (stage: string, target: string | null = 'Test Moon'): Jump => ({ phase: 'idle', distance: 0, eta: null, trip: { stage, target: target ? { id: '', name: target } : null } });
const words = (run: RouteRun, i: RouteInput) => boxState(run.view(i), null, 'Insert');

/** Aimed with a position, jumped (the position ends), arrived. */
function jumped(end: Jump, start: number | null = FAR) {
  const run = new RouteRun(route, T);
  const step = (i: RouteInput) => (run.advance(i), words(run, i));
  step(input(0, { me: before }));
  step(input(100, { jump: flying(start) }));
  step(input(200, { jump: flying(start === null ? null : start / 2) }));
  const after = step(input(1000, { jump: end }));
  return { run, step, after };
}

test('the jump arrives at the step\'s target: step 2 at once, no reading needed, no old distance', () => {
  const { run, after } = jumped(ended('arrived'));
  assert.equal(run.index, 1);
  assert.deepEqual([after.stepLine, after.title, after.detail, after.big, after.small, after.busy], ['STEP 2 OF 2', "Fly to Tester's Main Site", '', '', '', true]);
});

test('broken off, or another destination: the step stays', () => {
  for (const end of [ended('interrupted'), ended('arrived', 'Somewhere Else')]) {
    const { run, after } = jumped(end);
    assert.equal(run.index, 0);
    assert.equal(after.stepLine, 'STEP 1 OF 2');
    assert.equal(after.big, '', 'the distance from before the jump is gone');
    assert.deepEqual([after.title, after.busy], ['Quantum to Test Moon', undefined], 'nothing has arrived');
    assert.deepEqual([after.detail, after.key], ['Set it as your quantum target', '']);
  }
});

test('no destination said: a jump as long as the way was counts, another length does not', () => {
  assert.equal(jumped(ended('arrived', null)).run.index, 1);
  const other = jumped(ended('arrived', null), FAR * 3);
  assert.equal(other.run.index, 0);
  assert.deepEqual([other.after.title, other.after.busy, other.after.big], ['Arrived', true, '']);
  assert.equal(jumped(ended('arrived', null), null).run.index, 0);
});

test('after 20 s without a reading: what is in the way, in plain words', () => {
  const { step } = jumped(ended('arrived'));
  assert.equal(step(input(1000 + SAY_WHY_MS - 100, { why: 'keys in use' })).detail, '');
  const late = step(input(1000 + SAY_WHY_MS, { why: 'keys in use' }));
  assert.deepEqual([late.title, late.detail, late.busy], ["Fly to Tester's Main Site", 'Let go of the keys for a moment', true]);
  assert.match(step(input(40_000, { why: 'the clipboard holds something that could not be put back' })).detail, /^Copy some text/);
  assert.equal(step(input(41_000)).detail, 'Type /showlocation');
});

test('with another window in front the box keeps what it showed and never says so', () => {
  const { step, after } = jumped(ended('arrived'));
  assert.deepEqual(step(input(60_000, { why: AWAY, auto: 'the game is not the window in front' })), { ...after });
  step(input(61_000, { why: 'chat probably open' }));
  assert.equal(step(input(62_000, { why: AWAY })).detail, "Close the game's chat");
});

test('nothing will type it: said at once', () => {
  const { step } = jumped(ended('arrived'));
  const v = step(input(2000, { auto: undefined }));
  assert.deepEqual([v.title, v.detail, v.busy], ["Fly to Tester's Main Site", 'Type /showlocation', false]);
});

test('the reading comes: distance and heading, "Go" on foot', () => {
  const { step } = jumped(ended('arrived'));
  const me = { ...before, bodyId: 'daymar', lat: 10, lon: 19, point: pointOf(moon, { lat: 10, lon: 19, height: 0 }, T), fixAt: T + 5000 };
  const v = step(input(5000, { me }));
  assert.match(v.title, /^Fly heading \d{3}°$/);
  assert.ok(v.big.endsWith('km'));
  assert.equal(v.detail, "Tester's Main Site");
  assert.match(step(input(5100, { me, foot: true })).title, /^Go heading \d{3}°$/);
  // and lost again later, on the same ground: the last distance, said to be old
  step(input(5200));
  const gone = step(input(5200 + LOST_MS));
  assert.deepEqual([gone.big, gone.small], [v.big, 'last known']);
});

test('a reading on the body counts for a jump to it, also without the game\'s word', () => {
  const { run, step } = jumped({ phase: 'idle', distance: null, eta: null });
  assert.equal(run.index, 0);
  step(input(3000, { me: { ...before, bodyId: 'daymar', lat: 0, lon: 0, point: pointOf(moon, { lat: 0, lon: 0, height: 100_000 }, T), fixAt: T + 2000 } }));
  assert.equal(run.index, 1);
});
