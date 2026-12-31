import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LABEL_GAP, placeLabels } from '../../src/telemetry/figure/labels';

const at = (x: number, y: number, tier = 2) => ({ x, y, tier });
const tops = (l: ReturnType<typeof placeLabels>, left: boolean) => l.filter((p) => p.left === left).map((p) => p.top);
const apart = (t: number[]) => t.every((v, i) => !i || v - t[i - 1] >= LABEL_GAP);

test('two, three and six on one side never lie on each other or past the edges', () => {
  for (const n of [2, 3, 6]) {
    for (const h of [60, 120, 200, 420]) {
      for (const y of [0, h / 2, h - 5]) {
        const placed = placeLabels(Array.from({ length: n }, (_, i) => at(10, y + i)), 300, h);
        const t = tops(placed, true);
        assert.ok(apart(t) && t.every((v) => v >= 14 && v <= h - 14), `${n} at ${y} in ${h}: ${t}`);
        assert.equal(placed.length + placed.reduce((s, p) => s + p.more, 0), n);
      }
    }
  }
});

test('too narrow for two columns: one, so that none meets another', () => {
  const placed = placeLabels([at(30, 50), at(100, 50)], 128, 160);
  assert.ok(placed.every((p) => p.left) && apart(tops(placed, true)));
});

test('where not all fit, the worst stay and the rest are counted', () => {
  const placed = placeLabels([at(10, 10, 3), at(10, 30, 1), at(10, 50, 3), at(290, 20)], 300, 40);
  assert.deepEqual(placed.filter((p) => p.left).map((p) => [p.tier, p.more]), [[1, 2]]);
  assert.deepEqual(placed.filter((p) => !p.left).map((p) => p.more), [0]);
});
