import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyById, bearing, groundDistance, step, deg } from '../../shared/location/geo';
import { BODIES, SURFACE_PLACES } from '../../shared/location/data';
import { predictJump, pointAlong, courseAt, JumpWatch, ARRIVAL_ERROR, type JumpStart, type JumpReading } from '../../shared/location/jump-target';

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
  assert.equal(predictJump(j)?.target.name, "Barraclough's Main Site");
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
  assert.equal(predictJump({ ...j, length: j.length * 1.12 })?.target.name, undefined, 'too long');
  assert.notEqual(predictJump({ ...j, heading: j.heading + 9 })?.target.name, j.row[1], 'another direction is not this place');
  assert.equal(predictJump({ ...j, length: 40_000_000 })?.target.name, undefined, 'far');
});

test('two places that both fit: nothing is claimed', () => {
  // two places of any one body that lie close together, aimed at from far off
  let said = 0, pairs = 0;
  for (const bodyId of BODIES.map((b) => b[0])) {
    const body = bodyById(bodyId)!;
    const sites = SURFACE_PLACES.filter((p) => p[2] === bodyId && !p[5]).map((p) => ({ lat: p[3], lon: p[4] }));
    for (const a of sites) for (const b of sites) {
      const d = groundDistance(a, b, body.radius);
      if (a === b || d > 8000 || pairs > 200) continue;
      pairs++;
      const at = step(a, bearing(a, b) + 180, Math.min(700_000, body.radius * 1.5), body.radius);
      const start = { bodyId, ...at, height: 38_000, error: 500 };
      if (predictJump({ start, length: groundDistance(at, a, body.radius + 70_000), heading: bearing(at, a) })) said++;
    }
  }
  assert.ok(pairs > 0, 'the data has places close together');
  assert.equal(said, 0);
});

test('a known target is the only one looked at', () => {
  const j = BARRACLOUGH();
  const known = { name: 'The step', bodyId: 'nyx-i', lat: j.row[3], lon: j.row[4], height: 4332 };
  assert.equal(predictJump({ ...j, known })?.target.name, 'The step');
  assert.equal(predictJump({ ...j, known: { ...known, lat: known.lat - 20 } }), null);
  assert.equal(predictJump({ ...j, known: { ...known, bodyId: 'daymar' } }), null);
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
  assert.ok(!p || p.target.name === row[1]);
});

test('other bodies: whatever is said is the place aimed at, and much is said', () => {
  let said = 0, tried = 0;
  for (const bodyId of ['daymar', 'microtech', 'hurston', 'yela']) {
    for (const row of SURFACE_PLACES.filter((p) => p[2] === bodyId && !p[5]).slice(0, 25)) {
      const body = bodyById(bodyId)!;
      const j = towards(bodyId, row[1], Math.min(900_000, body.radius * 1.2), 37);
      const p = predictJump(j);
      tried++;
      if (p) { said++; assert.equal(p.target.name, row[1], bodyId); }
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
    assert.equal(predictJump(j)?.target.name, undefined);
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
  assert.deepEqual(out[6].arrived, { name: "Barraclough's Main Site", bodyId: 'nyx-i', lat: j.row[3], lon: j.row[4], height: 12_200, error: ARRIVAL_ERROR });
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
