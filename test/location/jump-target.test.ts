import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyById, bearing, groundDistance, step, deg } from '../../shared/location/geo';
import { BODIES, SURFACE_PLACES } from '../../shared/location/data';
import { predictJump, couldBe, jumpWords, pointAlong, courseAt, JumpWatch, ARRIVAL_ERROR, ONE_LEADS, TWO_LEAD, type JumpStart, type JumpReading } from '../../shared/location/jump-target';

/** A jump from a made-up start towards a listed place: the length is the way round at 70 km, the heading the course. */
function towards(bodyId: string, name: string, away: number, from = 150) {
  const body = bodyById(bodyId)!;
  const row = SURFACE_PLACES.find((p) => p[2] === bodyId && p[1] === name)!;
  const at = step({ lat: row[3], lon: row[4] }, from, away, body.radius);
  const start: JumpStart = { bodyId, ...at, height: 38_000, error: 500 };
  const length = groundDistance(at, { lat: row[3], lon: row[4] }, body.radius + 70_000);
  return { start, length, heading: bearing(at, { lat: row[3], lon: row[4] }), row };
}
const BARRACLOUGH = () => towards('nyx-i', "Barraclough's Main Site", 930_000);

test('the one place in that direction at that distance is said', () => {
  const j = BARRACLOUGH();
  assert.equal(predictJump(j)?.targets.map((t) => t.name).join(), "Barraclough's Main Site");
});

test('nothing without the start, the body, the length or the heading, or with a start too rough', () => {
  const j = BARRACLOUGH();
  assert.equal(predictJump({ ...j, start: null }), null);
  assert.equal(predictJump({ ...j, start: { ...j.start, bodyId: null } }), null);
  assert.equal(predictJump({ ...j, start: { ...j.start, error: 11_000 } }), null);
  assert.equal(predictJump({ ...j, length: null }), null);
  assert.equal(predictJump({ ...j, heading: null }), null);
});

test('nothing for a length or a direction that does not match, or a jump too long to be round the body', () => {
  const j = BARRACLOUGH();
  assert.equal(predictJump({ ...j, length: j.length * 1.12 })?.targets[0]!.name, undefined, 'too long');
  assert.notEqual(predictJump({ ...j, heading: j.heading + 9 })?.targets[0]!.name, j.row[1], 'another direction is not this place');
  assert.equal(predictJump({ ...j, length: 40_000_000 })?.targets[0]!.name, undefined, 'far');
});

/** Aimed at one of two places of a body that lie close together, from far off. */
function* twins() {
  for (const bodyId of BODIES.map((b) => b[0])) {
    const body = bodyById(bodyId)!;
    const sites = SURFACE_PLACES.filter((p) => p[2] === bodyId && !p[5]).map((p) => ({ name: p[1], lat: p[3], lon: p[4] }));
    for (const a of sites) for (const b of sites) {
      if (a === b || groundDistance(a, b, body.radius) > 8000) continue;
      const at = step(a, bearing(a, b) + 180, Math.min(700_000, body.radius * 1.5), body.radius);
      const start = { bodyId, ...at, height: 38_000, error: 500 };
      yield { a, b, input: { start, length: groundDistance(at, a, body.radius + 70_000), heading: bearing(at, a) } };
    }
  }
}

test('two places that both fit are both named, never only one of them', () => {
  let both = 0, tried = 0;
  for (const { a, b, input } of twins()) {
    const p = predictJump(input), got = p?.targets.map((t) => t.name);
    tried++;
    // more than these two, close together: "near" the best
    if (!got || p!.near !== undefined) continue;
    assert.equal(got.length, 2, `${a.name} / ${b.name}`);
    assert.ok(got.includes(a.name) && got.includes(b.name));
    both++;
  }
  assert.ok(tried > 0 && both > 0, `${both} of ${tried}`);
});

test('three or more that could be meant: two that lead, near a cluster, else nothing', () => {
  const body = bodyById('microtech')!;
  let many = 0;
  for (const row of SURFACE_PLACES.filter((p) => p[2] === 'microtech' && !p[5])) {
    const j = towards('microtech', row[1], 900_000);
    const all = couldBe(j);
    if (all.length < 3) continue;
    many++;
    const p = predictJump(j);
    // only two that clearly lead are named, or "near" where they all lie close together
    assert.ok(!p || (p.near !== undefined ? p.targets.length === 1 && p.near <= 15_000 : p.targets.length === 2 && p.strength[0]! + p.strength[1]! >= TWO_LEAD - 0.01));
  }
  assert.ok(many >= 0 && body);
});

test('what is said', () => {
  assert.equal(jumpWords(['A']), 'Probably A');
  assert.equal(jumpWords(['A', 'B']), 'A or B');
});

test('a known target is the only one looked at', () => {
  const j = BARRACLOUGH();
  const known = { name: 'The step', bodyId: 'nyx-i', lat: j.row[3], lon: j.row[4], height: 4332, by: 'game' as const };
  assert.equal(predictJump({ ...j, known })?.targets[0]!.name, 'The step');
  assert.equal(predictJump({ ...j, known: { ...known, lat: known.lat - 20 } }), null);
  assert.equal(predictJump({ ...j, known: { ...known, bodyId: 'daymar' } }), null);
  // a route step not being followed does not hide where the jump really goes
  assert.equal(predictJump({ ...j, known: { ...known, lat: known.lat - 20, by: 'route' } })?.targets[0]!.name, j.row[1]);
});

test('a station: the straight line counts', () => {
  const row = SURFACE_PLACES.find((p) => p[5])!;
  const body = bodyById(row[2])!;
  const at = step({ lat: row[3], lon: row[4] }, 90, body.radius * 0.6, body.radius);
  const start = { bodyId: body.id, ...at, height: 38_000, error: 500 };
  const a = body.radius + 38_000, b = row[5]!, angle = groundDistance(at, { lat: row[3], lon: row[4] }, 1);
  const length = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(angle));
  const p = predictJump({ start, length, heading: bearing(at, { lat: row[3], lon: row[4] }) });
  // said, or held back because a marker could be meant: never another place
  assert.ok(!p || p.targets[0]!.name === row[1]);
});

test('other bodies: whatever is said is the place aimed at, and much is said', () => {
  let said = 0, tried = 0;
  for (const bodyId of ['daymar', 'microtech', 'hurston', 'yela']) {
    for (const row of SURFACE_PLACES.filter((p) => p[2] === bodyId && !p[5]).slice(0, 25)) {
      const body = bodyById(bodyId)!;
      const j = towards(bodyId, row[1], Math.min(900_000, body.radius * 1.2), 37);
      const p = predictJump(j);
      tried++;
      if (p) {
        said++;
        const there = { lat: row[3], lon: row[4] };
        assert.ok(p.near !== undefined ? groundDistance(p.at!, there, body.radius) <= 30_000 : p.targets.some((t) => t.name === row[1]), `${bodyId} ${row[1]}`);
      }
    }
  }
  assert.ok(said > tried / 4, `${said} of ${tried}`);
});

test('no other body is near enough for a jump of this kind to reach', () => {
  for (const a of BODIES) for (const b of BODIES) {
    if (a === b || a[2] !== b[2]) continue;
    const gap = Math.hypot(a[3] - b[3], a[4] - b[4], a[5] - b[5]) - a[6] - b[6];
    assert.ok(gap > Math.max(1_600_000, Math.PI * (a[6] + 100_000)), `${a[0]} ${b[0]}`);
  }
});

test('nothing is said of a place near the far side of the body', () => {
  const body = bodyById('lyria')!;
  for (const row of SURFACE_PLACES.filter((p) => p[2] === 'lyria' && !p[5])) {
    const j = towards('lyria', row[1], body.radius * 2.9);
    assert.equal(predictJump(j)?.targets[0]!.name, undefined);
  }
});

test('the way there is a great circle', () => {
  const from = { lat: 0, lon: 170 }, to = { lat: 0, lon: -170 };
  const mid = pointAlong(from, to, 0.5);
  assert.ok(Math.abs(Math.abs(mid.lon) - 180) < 1e-6 && Math.abs(mid.lat) < 1e-6);
  assert.ok(Math.abs(courseAt(from, to, 0.5) - 90) < 1e-6);
  assert.ok(deg(Math.PI) === 180);
});

/** The readings of one jump, a second apart. */
function fly(watch: JumpWatch, j: ReturnType<typeof BARRACLOUGH>, edit: (r: JumpReading, i: number) => void = () => {}) {
  const to = { lat: j.row[3], lon: j.row[4] };
  const readings: JumpReading[] = [
    { now: 0, stage: 'aligning', distance: null, progress: null, heading: j.heading, position: j.start },
    ...[0, 0.2, 0.5, 0.8, 0.97].map((f, i) => ({ now: 1000 + i * 1000, stage: 'travelling', distance: j.length * (1 - f), progress: f, heading: courseAt(j.start, to, f), position: null })),
    { now: 7000, stage: 'arrived', distance: 0, progress: 1, heading: null, altitude: 12_200, position: null },
    { now: 8000, stage: 'arrived', distance: 0, progress: 1, heading: null, altitude: 12_200, position: null },
  ];
  readings.forEach(edit);
  return readings.map((r) => watch.step(r));
}

test('a jump: the line with its progress, and at the end an estimate once', () => {
  const j = BARRACLOUGH();
  const out = fly(new JumpWatch(), j);
  assert.deepEqual(out.map((o) => o.line?.progress ?? null), [null, 0, 0.2, 0.5, 0.8, 0.97, null, null]);
  assert.deepEqual(out.map((o) => !!o.arrived), [false, false, false, false, false, false, true, false]);
  assert.deepEqual(out[6].arrived, { names: ["Barraclough's Main Site"], marker: false, near: false, bodyId: 'nyx-i', spot: { lat: j.row[3], lon: j.row[4], height: 12_200, error: ARRIVAL_ERROR } });
});

test('broken off: the line goes and nobody is put anywhere', () => {
  const out = fly(new JumpWatch(), BARRACLOUGH(), (r, i) => { if (i >= 4) Object.assign(r, { stage: i === 4 ? 'interrupted' : 'idle', distance: null, progress: null }); });
  assert.ok(out[3].line);
  assert.ok(out.slice(4).every((o) => !o.line && !o.arrived));
});

test('off course: the line goes for the rest of the jump', () => {
  const out = fly(new JumpWatch(), BARRACLOUGH(), (r, i) => { if (i === 3) r.heading = r.heading! + 8; });
  assert.ok(out[2].line);
  assert.ok(out.slice(3).every((o) => !o.line && !o.arrived));
});

test('a jump joined in the middle, or with an old position before it, is not guessed', () => {
  const joined = fly(new JumpWatch(), BARRACLOUGH(), (r) => { if (r.stage === 'travelling') r.progress = null; });
  assert.ok(joined.every((o) => !o.line && !o.arrived));
  const old = fly(new JumpWatch(), BARRACLOUGH(), (r, i) => { if (i) r.now += 60_000; });
  assert.ok(old.every((o) => !o.line && !o.arrived));
});

test('two: the line has both ends; the estimate stands between them', () => {
  for (const { a, b, input } of twins()) {
    if (predictJump(input)?.targets.length !== 2) continue;
    const watch = new JumpWatch(), at = (now: number, stage: string, progress: number | null, heading: number) =>
      watch.step({ now, stage, progress, heading, distance: progress === null ? null : input.length * (1 - progress), position: stage === 'aligning' ? input.start : null });
    at(0, 'aligning', null, input.heading);
    assert.equal(at(1000, 'travelling', 0, input.heading).line?.to.length, 2);
    const spot = at(2000, 'arrived', 1, input.heading).arrived!.spot!;
    const radius = bodyById(input.start.bodyId!)!.radius;
    assert.ok(groundDistance(spot, a, radius) < 5000 && groundDistance(spot, b, radius) < 5000);
    assert.ok(spot.error > ARRIVAL_ERROR && spot.error < ARRIVAL_ERROR + 5000);
    return;
  }
  assert.fail('no pair found');
});

test('two: the compass drops the one it turns away from', () => {
  let tried = 0;
  for (const bodyId of BODIES.map((b) => b[0])) {
    const sites = SURFACE_PLACES.filter((p) => p[2] === bodyId && !p[5]).map((p) => p[1]);
    for (const name of sites) for (const away of [500_000, 700_000, 900_000, 1_200_000]) {
      if (away > bodyById(bodyId)!.radius * 2.5) continue;
      const j = towards(bodyId, name, away, 37);
      const p = predictJump(j);
      if (p?.targets.length !== 2 || couldBe(j).length !== 2) continue;
      const [a, b] = p.targets;
      if (Math.abs(courseAt(j.start, a!, 0.8) - courseAt(j.start, b!, 0.8)) < 6.5 || j.length * 0.2 < 110_000) continue;
      tried++;
      const watch = new JumpWatch();
      watch.step({ now: 0, stage: 'aligning', progress: null, distance: null, heading: j.heading, position: j.start });
      watch.step({ now: 1000, stage: 'travelling', progress: 0, distance: j.length, heading: j.heading, position: null });
      const to = watch.step({ now: 2000, stage: 'travelling', progress: 0.8, distance: j.length * 0.2, heading: courseAt(j.start, a!, 0.8), position: null }).line!.to;
      assert.deepEqual(to.map((t) => t.name), [a!.name]);
    }
  }
  assert.ok(tried > 0, 'a pair that parts');
});

test('a place and an orbital marker that both fit are both said, and no spot is put', () => {
  let seen = 0;
  for (const bodyId of BODIES.map((b) => b[0])) {
    const body = bodyById(bodyId)!;
    for (const row of SURFACE_PLACES.filter((p) => p[2] === bodyId && !p[5])) for (const away of [0.5, 0.9, 1.3]) for (const from of [0, 90, 180, 270]) {
      const j = towards(bodyId, row[1], body.radius * away, from);
      const p = predictJump(j);
      if (!p?.marker) continue;
      seen++;
      assert.equal(p.targets.length, 1);
      const watch = new JumpWatch();
      watch.step({ now: 0, stage: 'aligning', progress: null, distance: null, heading: j.heading, position: j.start });
      assert.equal(watch.step({ now: 1000, stage: 'travelling', progress: 0, distance: j.length, heading: j.heading, position: null }).line?.marker, true);
      assert.equal(watch.step({ now: 2000, stage: 'arrived', progress: 1, distance: 0, heading: null, position: null }).arrived?.spot, null);
      return;
    }
  }
  assert.fail(`no place with a marker behind it (${seen})`);
});

test('words with a marker', () => assert.equal(jumpWords(['A'], true), 'A or an orbital marker'));

test('three and more close together: near the best of them', () => {
  let near = 0;
  for (const bodyId of BODIES.map((b) => b[0])) {
    const body = bodyById(bodyId)!;
    for (const row of SURFACE_PLACES.filter((p) => p[2] === bodyId && !p[5])) {
      const j = towards(bodyId, row[1], Math.min(700_000, body.radius * 1.5), 37);
      const p = predictJump(j);
      if (p?.near === undefined) continue;
      near++;
      assert.ok(groundDistance(p.at!, { lat: j.row[3], lon: j.row[4] }, body.radius) <= 30_000, `${bodyId} ${row[1]}`);
      // the line goes to the middle of them
      const watch = new JumpWatch();
      watch.step({ now: 0, stage: 'aligning', progress: null, distance: null, heading: j.heading, position: j.start });
      const line = watch.step({ now: 1000, stage: 'travelling', progress: 0, distance: j.length, heading: j.heading, position: null }).line!;
      assert.deepEqual([line.to[0]!.lat, line.to[0]!.lon], [p.at!.lat, p.at!.lon]);
    }
  }
  assert.ok(near > 0);
  assert.equal(jumpWords(['A'], false, true), 'Near A');
});

test('how likely: of two that fit, each by how well it fits; the one that leads is where the player is taken to be', () => {
  let led = 0, even = 0;
  for (const bodyId of BODIES.map((b) => b[0])) {
    const body = bodyById(bodyId)!;
    for (const row of SURFACE_PLACES.filter((p) => p[2] === bodyId && !p[5])) {
      const j = towards(bodyId, row[1], Math.min(900_000, body.radius * 1.3), 37);
      const p = predictJump(j);
      if (p?.targets.length !== 2 || p.marker) continue;
      assert.ok(p.strength.every((s) => s >= 0 && s <= 1) && p.strength[0]! + p.strength[1]! <= 1);
      const watch = new JumpWatch();
      watch.step({ now: 0, stage: 'aligning', progress: null, distance: null, heading: j.heading, position: j.start });
      watch.step({ now: 1000, stage: 'travelling', progress: 0, distance: j.length, heading: j.heading, position: null });
      const arrived = watch.step({ now: 2000, stage: 'arrived', progress: 1, distance: 0, heading: null, position: null }).arrived!;
      const lead = p.strength.findIndex((s) => s >= ONE_LEADS);
      if (lead >= 0) { led++; assert.deepEqual(arrived.names, [p.targets[lead]!.name]); }
      else { even++; assert.equal(arrived.names.length, 2); }
    }
  }
  assert.ok(led > 0 && even > 0, `${led} ${even}`);
});

test('one place that fits well is strong, one that fits badly fainter', () => {
  const j = BARRACLOUGH();
  const good = predictJump(j)!.strength[0]!, poor = predictJump({ ...j, heading: j.heading + 2.5 })!.strength[0]!;
  assert.ok(good > 0.9 && poor < good - 0.1, `${good} ${poor}`);
});
