/** Reading the game's position text from drawn sample pictures (scripts/hud-glyphs.py): made-up numbers. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import fixture from './hud-pictures.json';
import { parseHud, readHud, type Picture } from '../../shared/location/hud-read';
import { fill } from '../../shared/location/hud-fill';
import { HudCheck } from '../../shared/location/hud-check';
import { ALL_BODIES, pointOf } from '../../shared/location/geo';

const body = ALL_BODIES[0];
const picture = (name: string): Picture => {
  const p = fixture.pictures.find((x) => x.name === name)!;
  return { width: p.width, height: p.height, data: new Uint8Array(inflateSync(Buffer.from(p.gray, 'base64'))) };
};
const metres = (line: string) => [...line.matchAll(/(-?\d+\.\d+)km/g)].map((m) => Number(m[1]) * 1000);
const [lx, ly, lz] = metres(fixture.lines[2]), [rx, ry, rz] = metres(fixture.lines[4]);
const LOCAL = { x: lx, y: ly, z: lz }, ROOT = { x: rx, y: ry, z: rz };
const close = (a: { x: number; y: number; z: number } | null | undefined, b: { x: number; y: number; z: number }, what: string) =>
  assert.ok(a && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.5, `${what}: ${JSON.stringify(a)}`);

for (const name of ['game', 'clutter', 'dark', 'dusk', 'large']) {
  test(`the system's row, the planet's row and the camera's direction are read: ${name}`, () => {
    const hud = readHud(picture(name));
    close(hud.root, ROOT, `${name} ${hud.lines.join(' | ')}`);
    close(hud.zones.find((z) => Math.abs(z.z - LOCAL.z) < 1), LOCAL, `${name} ${hud.lines.join(' | ')}`);
    // on the noisy background the direction may be lost, but never read wrong
    if (name !== 'dusk' || hud.camDir) assert.deepEqual(hud.camDir, [-117, 38, 104], `${name} ${hud.lines.join(' | ')}`);
    // the size found is used again without measuring
    close(readHud(picture(name), hud.cells).root, ROOT, `${name} again`);
  });
}

test('rows are told apart by name, with O for 0 put right; a ship\'s own row is never the system\'s', () => {
  const hud = parseHud(['Zone: TEST_Ship Pos: -O.O0m 7.15m O.40m', 'Zone: So1arSy5tem_1?Pos:?1.5000km -2.0000km O.5000km', 'CamCir: -1O2 4 9 FOV: 75']);
  const { loose, ...read } = hud;
  assert.ok(loose?.root);
  assert.deepEqual(read, { root: { x: 1500, y: -2000, z: 500 }, sure: false, zones: [{ x: -0, y: 7.15, z: 0.4 }], camDir: [-102, 4, 9] });
});

const rows = (a: string, b: string) => parseHud([`Zone: SolarSystem_1 Pos: ${a}`, `Zone: Root Pos: ${b}`]);
const THREE = '6469497.4474km -3795160.3107km -665.1533km';
const AT = { x: 6469497447.4, y: -3795160310.7, z: -665153.3 };

test('the system\'s two rows: sure when both are whole and the same, one fills what the other lost, never a guess', () => {
  const both = rows(THREE, THREE);
  assert.ok(both.sure);
  close(both.root, AT, 'both');
  const filled = rows(THREE.replace('4474', '44?4'), THREE.replace('-3795', '-37?5'));
  assert.ok(filled.sure, 'a character or two from one row alone');
  close(filled.root, AT, 'filled from each other');
  const holes = rows(THREE.replace('6469497', '6?6?4?7'), THREE);
  assert.ok(!holes.sure, 'most of it from one row alone');
  close(holes.root, AT, 'still read');
  assert.equal(rows(THREE, THREE.replace('4474', '4874')).root, null, 'they differ: neither');
  const odd = rows(THREE, THREE.replace('4474', '48?4'));
  assert.ok(!odd.sure, 'one whole, the other reads otherwise in a place: the planet\'s row has to bear it out');
  close(odd.root, AT, 'the whole one');
  assert.equal(rows(THREE.replace('4474', '44?4'), THREE.replace('4474', '4?74')).root?.x, AT.x, 'each has what the other lost');
  assert.equal(rows(THREE.replace('4474', '44?4'), THREE.replace('4474', '44?4')).root, null, 'lost in both');
});

test('a lost sign or digit leaves no number', () => {
  for (const [what, text] of [
    ['the first digit', ' 469497.4474km -3795160.3107km -665.1533km'],
    ['a minus sign', '6469497.4474km  3795160.3107km -665.1533km'],
    ['a decimal', '6469497.447km -3795160.3107km -665.1533km'],
    ['the k of the last', '6469497.4474km -3795160.3107km -665.15?3km'],
    ['a digit of the last for a letter', '6469497.4474km -3795160.3107km -665.15m3km'],
  ] as const) assert.equal(parseHud([`Zone: Root Pos: ${text}`]).root, null, what);
});

test('text lost in glare gives nothing rather than a wrong number; an empty picture gives nothing', () => {
  const hud = readHud(picture('glare'));
  if (hud.root) close(hud.root, ROOT, 'glare');
  assert.equal(readHud({ width: 300, height: 100, data: new Uint8Array(30_000) }).root, null);
});

test('one reading costs little', () => {
  const pic = picture('game'), cells = readHud(pic).cells;
  const start = process.cpuUsage();
  for (let i = 0; i < 100; i++) {
    // the sky behind changes from reading to reading, so no row is taken over from the one before
    const data = pic.data.map((v, at) => (v < 200 && (at + i) % 7 === 0 ? v + 1 : v));
    assert.ok(readHud({ ...pic, data }, cells).root);
  }
  const ms = process.cpuUsage(start).user / 1000 / 100;
  console.log(`# ${pic.width}x${pic.height}: ${ms.toFixed(1)} ms of processor a reading`);
  assert.ok(ms < 90, `${ms} ms`);
});

test('a few unreadable characters are completed from where one was, never guessed', () => {
  const was = { x: 6469497000, y: -3795160000, z: -665000 };
  const text = ' 6469497.4474km -3795160.3107km -665.1533km';
  close(fill(text, was, 700)!.p, AT, 'whole');
  close(fill(text.replace('4474', '44??'), was, 700)!.p, { x: 469497445.5 + 6000000000, y: AT.y, z: AT.z }, 'the last two digits, a metre or two');
  close(fill(text.replace('6469', '6?69').replace('-665', '-??5'), was, 700)!.p, AT, 'high digits, by what can be reached');
  assert.equal(fill(text.replace('497.4474', '497.?474'), was, 700), null, 'a digit with more than one value in reach');
  assert.equal(fill(text, { ...was, x: was.x + 5000 }, 700), null, 'read digits that cannot be reached');
  assert.equal(fill(text.replace('4474', '4?74').replace('3795160.3107', '??????????.??07'), was, 700), null, 'too little read');
});

test('after minutes without one, a single whole reading counts when the game\'s height agrees', () => {
  /** The system's and the planet's row of a place `dx` on, `s` seconds later; the planet has turned under them. */
  const rowsAt = (s: number, dx: number) => {
    const p = { x: dx, y: body.radius, z: 1000 };
    const spot = { lat: (Math.asin(p.z / Math.hypot(p.x, p.y, p.z)) * 180) / Math.PI, lon: (Math.atan2(p.y, p.x) * 180) / Math.PI, height: Math.hypot(p.x, p.y, p.z) - body.radius };
    return { root: pointOf(body, spot, s * 1000), local: p, height: spot.height };
  };
  const later = 780;
  const after = (change: Partial<{ altitude: number | null; fastest: number; local: { x: number; y: number; z: number }; sure: boolean; dx: number }> = {}) => {
    const c = new HudCheck();
    const look = (s: number, dx: number, over: typeof change = {}) => {
      const r = rowsAt(s, dx);
      return c.accept({ root: r.root, sure: over.sure ?? true, zones: [over.local ?? r.local] }, s * 1000, 100, body.system,
        { altitude: over.altitude === undefined ? r.height + 20 : over.altitude, climb: 0, fastest: over.fastest ?? 100 });
    };
    look(0, 0);
    assert.ok(look(1, 100));
    return look(later, change.dx ?? 40_000, change);
  };
  assert.ok(after());
  assert.equal(after({ altitude: null }), null, 'no height from the game: two are needed, as before');
  assert.equal(after({ altitude: 9000 }), null, 'another height');
  assert.equal(after({ dx: 150_000 }), null, 'further than could have been flown');
  assert.ok(after({ dx: 150_000, fastest: 250 }), 'flown faster in between');
  assert.equal(after({ sure: false }), null, 'not read whole');
  // a digit of the planet's row that changes neither its distance from the centre nor its height
  const r = rowsAt(later, 40_000);
  assert.equal(after({ local: { ...r.local, x: r.local.x - 1000, y: Math.sqrt(r.local.x ** 2 + r.local.y ** 2 - (r.local.x - 1000) ** 2) } }), null, 'turned round the planet');
});
