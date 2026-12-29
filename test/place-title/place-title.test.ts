import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIGHT_MS, PlaceTitleWatch, SAME_AGAIN_MS, SETTLE_MS, START_MS, PlaceTitleDriver, gameIsInFront, keepRight, namedPlace, type Arrival, type Ref, type TitleReading } from '../../shared/place-title';

const STANTON: Ref = { id: 'Stanton', name: 'Stanton' };
const HURSTON: Ref = { id: 'Stanton1', name: 'Hurston' };
const LORVILLE: Ref = { id: 'Stanton1_Lorville', name: 'Lorville' };
const MICRO: Ref = { id: 'Stanton4', name: 'microTech' };
const BABBAGE: Ref = { id: 'Stanton4_NewBabbage', name: 'New Babbage' };
const SPACE = [STANTON];

/** A player being watched: `at(path, more)` is one reading `step` ms after the last. */
function player(path: Ref[] = SPACE) {
  let now = 0;
  const watch = new PlaceTitleWatch(0);
  const shown: Arrival[] = [];
  let here = path;
  const read = (more: Partial<TitleReading> = {}, step = 250) => {
    now += step;
    const out = watch.next({ now, playing: true, down: false, missile: false, path: here, trip: null, ...more });
    if (out) shown.push(out);
  };
  const p = {
    watch,
    shown,
    now: () => now,
    names: () => shown.map((s) => s.name),
    go(next: Ref[]) { here = next; return p; },
    read(more: Partial<TitleReading> = {}) { read(more); return p; },
    /** readings for `ms` */
    stay(ms: number, more: Partial<TitleReading> = {}) { for (let t = 0; t < ms; t += 250) read(more); return p; },
  };
  return p.stay(START_MS + 1000);
}

test('the place you are in when the app starts is not an arrival', () => {
  assert.deepEqual(player([STANTON, HURSTON, LORVILLE]).stay(30_000).names(), []);
});

test('nothing in the first seconds after the start, also for a change', () => {
  const watch = new PlaceTitleWatch(0);
  for (let now = 250; now < START_MS; now += 250) assert.equal(watch.next({ now, playing: true, down: false, missile: false, path: now < 5000 ? SPACE : [STANTON, HURSTON], trip: null }), null);
});

test('a change to a named place shows its name once, with planet and system', () => {
  const p = player().go([STANTON, HURSTON, LORVILLE]).stay(20_000);
  assert.deepEqual(p.shown, [{ id: 'lorville', name: 'Lorville', body: 'Hurston', system: 'Stanton', kind: 'arrive' }]);
});

test('a planet has no body above its name', () => {
  assert.deepEqual(player().go([STANTON, HURSTON]).stay(10_000).shown.map((s) => [s.name, s.body]), [['Hurston', '']]);
});

test('no name in our list, a system, or only "near": nothing', () => {
  assert.equal(namedPlace({ id: 'Stanton1_rock77_nothing', name: 'Zz Unknown' }), null);
  assert.equal(namedPlace(STANTON), null);
  assert.equal(namedPlace({ id: 'Stanton1_unlisted_cave_004' }), null);
  assert.deepEqual(player().go([STANTON, { id: 'zz_thing_001', name: 'Zz Thing' }]).stay(10_000).names(), []);
});

test('the game\'s telemetry name of an outpost gives our name', () => {
  assert.equal(namedPlace({ id: 'Stanton3b_ArcCorp_Area048' })?.name, 'ArcCorp Mining Area 048');
});

test('city inside planet: only the more exact one, in either order', () => {
  assert.deepEqual(player().go([STANTON, HURSTON]).stay(1000).go([STANTON, HURSTON, LORVILLE]).stay(10_000).names(), ['Lorville']);
  const p = player();
  p.go([STANTON, HURSTON, LORVILLE]).read({ trip: { stage: 'arrived', target: HURSTON, since: 1 } }).stay(10_000, { trip: { stage: 'arrived', target: HURSTON, since: 1 } });
  assert.deepEqual(p.names(), ['Lorville']);
});

test('several within a few seconds: only the last', () => {
  assert.deepEqual(player().go([STANTON, HURSTON]).stay(1000).go([STANTON, MICRO]).stay(10_000).names(), ['microTech']);
});

test('leaving a city for its planet is not an arrival', () => {
  const p = player([STANTON, HURSTON, LORVILLE]).go([STANTON, HURSTON]).stay(10_000);
  assert.deepEqual(p.names(), []);
});

test('the same place again only after a minute', () => {
  const p = player().go([STANTON, MICRO, BABBAGE]).stay(5000).go(SPACE).stay(5000).go([STANTON, MICRO, BABBAGE]).stay(5000);
  assert.deepEqual(p.names(), ['New Babbage']);
  p.go(SPACE).stay(SAME_AGAIN_MS).go([STANTON, MICRO, BABBAGE]).stay(5000);
  assert.deepEqual(p.names(), ['New Babbage', 'New Babbage']);
});

test('a jump that ends at a target shows it, once, also when telemetry names it later', () => {
  const p = player([STANTON, HURSTON]);
  p.go(SPACE).stay(8000, { trip: { stage: 'travelling', target: BABBAGE, since: 10 } });
  p.stay(1000, { trip: { stage: 'arrived', target: null, since: 20 } });
  p.stay(1000, { trip: { stage: 'arrived', target: MICRO, since: 20 } });
  p.go([STANTON, MICRO]).stay(5000, { trip: { stage: 'arrived', target: MICRO, since: 20 } });
  p.stay(5000);
  assert.deepEqual(p.shown.map((s) => [s.name, s.kind]), [['microTech', 'jump']]);
});

test('nothing while flying through, and nothing for an interrupted jump', () => {
  const p = player().go([STANTON, HURSTON]).stay(8000, { trip: { stage: 'travelling', target: MICRO, since: 1 } });
  assert.deepEqual(p.names(), []);
  p.go(SPACE).stay(8000, { trip: { stage: 'interrupted', target: MICRO, since: 2 } });
  assert.deepEqual(p.names(), []);
});

test('nothing with a missile warning or in a fight, and it is not shown later', () => {
  const p = player().go([STANTON, HURSTON]).read({ missile: true }).stay(FIGHT_MS + 10_000);
  assert.deepEqual(p.names(), []);
  const q = player();
  q.watch.danger(q.now());
  q.go([STANTON, HURSTON]).stay(FIGHT_MS + 10_000);
  assert.deepEqual(q.names(), []);
  q.go([STANTON, MICRO]).stay(5000);
  assert.deepEqual(q.names(), ['microTech']);
});

test('nothing while down or dead, in a menu or loading; where you wake up is not an arrival', () => {
  for (const off of [{ down: true }, { playing: false }]) {
    const p = player([STANTON, HURSTON]);
    p.go([STANTON, MICRO]).stay(10_000, off);
    p.go([STANTON, MICRO, BABBAGE]).stay(20_000);
    assert.deepEqual(p.names(), []);
    p.go([STANTON, HURSTON, LORVILLE]).stay(5000);
    assert.deepEqual(p.names(), ['Lorville']);
  }
});

test('it waits a moment before showing', () => {
  const p = player().go([STANTON, HURSTON]).stay(SETTLE_MS - 250);
  assert.deepEqual(p.names(), []);
  p.stay(1000);
  assert.deepEqual(p.names(), ['Hurston']);
});

test('only with the game in front: not behind another window, not minimised', () => {
  assert.equal(gameIsInFront(false, true), true);
  assert.equal(gameIsInFront(false, false), false);
  assert.equal(gameIsInFront(true, true), false);
  assert.equal(gameIsInFront(false, null), true);
});

test('the film caption keeps clear of a party list that reaches low', () => {
  const picture = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.equal(keepRight(picture, { x: 1600, y: 100, width: 320, height: 800 }), 320);
  assert.equal(keepRight(picture, { x: 1600, y: 100, width: 320, height: 300 }), 0);
  assert.equal(keepRight(picture, { x: 2000, y: 100, width: 320, height: 900 }), 0);
  assert.equal(keepRight(picture, null), 0);
});

test('out of a jump the name is there at once, and its planet gets no second one', () => {
  const p = player([STANTON, HURSTON]);
  p.go(SPACE).stay(5000, { trip: { stage: 'travelling', target: BABBAGE, since: 1 } });
  p.read({ trip: { stage: 'arrived', target: BABBAGE, since: 2 } });
  assert.deepEqual(p.shown.map((s) => [s.name, s.kind]), [['New Babbage', 'jump']]);
  p.go([STANTON, MICRO]).stay(5000).go([STANTON, MICRO, BABBAGE]).stay(5000);
  assert.deepEqual(p.names(), ['New Babbage']);
});

test('a city right after the jump to its planet waits its turn out: no second title within 10 s', () => {
  const p = player([STANTON]);
  p.go(SPACE).stay(5000, { trip: { stage: 'travelling', target: MICRO, since: 1 } });
  p.read({ trip: { stage: 'arrived', target: MICRO, since: 2 } });
  p.go([STANTON, MICRO, BABBAGE]).stay(5000);
  assert.deepEqual(p.names(), ['microTech']);
  p.go(SPACE).stay(10_000).go([STANTON, MICRO, BABBAGE]).stay(3000);
  assert.deepEqual(p.names(), ['microTech', 'New Babbage']);
});

test('a missile or a hit takes the name down in the very frame or event that says so', () => {
  let cancelled = 0;
  const driver = new PlaceTitleDriver(0, { show: () => {}, cancel: () => cancelled++ });
  const read = () => ({ playing: true, down: false, path: SPACE, trip: null });
  driver.frame(1000, false, '', read);
  assert.equal(cancelled, 0);
  driver.frame(1010, true, '', read); // within the pause between two readings
  assert.equal(cancelled, 1);
  for (const type of ['shields_down', 'vehicle_damaged', 'countermeasure_used', 'low_health', 'player_downed', 'player_dead']) driver.event(type, 2000);
  assert.equal(cancelled, 7);
  driver.event('vehicle_entered', 2000);
  assert.equal(cancelled, 7);
});

test('every style Settings offers is a look, the movie one too', async () => {
  const { readFileSync } = await import('node:fs');
  const looks = [...readFileSync('src/place-title/looks.ts', 'utf8').matchAll(/^\s*look\('([a-z-]+)'/gm)].map((m) => m[1]);
  const offered = [...readFileSync('src/components/TelemetrySettings.vue', 'utf8').split('Style of the place names')[1].split('</el-select>')[0].matchAll(/value="([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(offered, looks);
  // the first is the default
  assert.equal(looks[0], 'movie');
});
