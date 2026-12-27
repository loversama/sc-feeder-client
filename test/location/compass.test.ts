import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceText, headingText, place, ticks } from '../../shared/location/compass';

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
  assert.equal(p.name, 'Shubin Mining Facil\u2026');
});

test('words', () => {
  assert.equal(headingText(359.7), '000°');
  assert.equal(headingText(7), '007°');
  assert.deepEqual([distanceText(34), distanceText(999), distanceText(250_400)], ['30 m', '1.0 km', '250 km']);
});
