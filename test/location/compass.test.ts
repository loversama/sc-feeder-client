import { positionsOf } from '../../electron/modules/location/compass-state';
import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceText, headingText, place, shortName, ticks } from '../../shared/location/compass';

test('the strip is centred on the heading and runs over north', () => {
  const t = ticks(350);
  assert.equal(t.find((x) => x.deg === 350)!.x, 0.5);
  const north = t.find((x) => x.label === 'N')!;
  assert.ok(Math.abs(north.x - (0.5 + 10 / 120)) < 1e-9);
  assert.ok(t.every((x) => x.x >= 0 && x.x <= 1));
  assert.equal(t.length, 25);
});

test('markers stand at their bearing, or wait at the nearer edge', () => {
  const m = (bearing: number) => ({ key: 'k', label: 'Test_Ava', bearing, distance: 1234, kind: 'party' as const });
  const [ahead, left, right] = place(10, [m(10), m(300), m(120)]);
  assert.deepEqual([ahead.x, ahead.off, ahead.text], [0.5, 0, '1.2 km']);
  assert.deepEqual([left.x, left.off], [0, -1]);
  assert.deepEqual([right.x, right.off], [1, 1]);
});

test('words never lie over each other; people come first', () => {
  const m = (key: string, bearing: number, distance: number, kind: 'party' | 'place') => ({ key, label: kind === 'place' ? 'Shubin Mining Facility SCD-1' : `Test_${key}`, bearing, distance, kind });
  const [p, a, b] = place(90, [m('p', 90, 10, 'place'), m('Ava', 90, 500, 'party'), m('Bo', 91, 900, 'party')]);
  assert.deepEqual([a.row, b.row, p.row], [0, 1, -1]);
  assert.equal(p.name, 'Shubin Mining');
});

test('names are whole where there is room, never cut inside a word, and at most five', () => {
  const m = (i: number, label: string, bearing: number) => ({ key: `${i}`, label, bearing, distance: 100 * i, kind: 'party' as const });
  assert.equal(place(90, [m(1, 'Shubin Mining Facility SCD-1', 90)])[0].name, 'Shubin Mining Facility SCD-1');
  assert.equal(shortName('Shubin Mining Facility SCD-1'), 'Shubin Mining');
  const many = place(90, [31, 50, 70, 90, 110, 130, 149].map((b, i) => m(i + 1, `T${i}`, b)));
  assert.equal(many.filter((x) => x.row >= 0).length, 5);
});

test('words', () => {
  assert.equal(headingText(359.7), '000°');
  assert.equal(headingText(7), '007°');
  assert.deepEqual([distanceText(34), distanceText(999), distanceText(250_400)], ['30 m', '1.0 km', '250 km']);
});

test('party positions: only others, at a body, and young enough by the server’s clock', () => {
  const at = (ms: number) => new Date(ms).toISOString();
  const member = (userId: string, age: number, body: string | undefined = 'daymar') => ({ userId, name: userId, status: 'alive' as never, health: null, o2: null, shipKey: null, position: { at: at(100_000 - age), body, lat: 1, lon: 2, alt: 3 } });
  const roster = { scope: 'party' as const, id: 'p', generatedAt: at(100_000), ships: [], members: [member('Test_Ava', 1000), member('Test_Bo', 29_000), member('me', 0), member('far', 0, '')] };
  assert.deepEqual(positionsOf(roster, 'me', 5000, 5000).map((o) => o.key), ['Test_Ava', 'Test_Bo']);
  assert.deepEqual(positionsOf(roster, 'me', 5000, 8000).map((o) => o.key), ['Test_Ava']);
});
