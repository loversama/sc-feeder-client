import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawChart, GAUGES, H, W, type Chart } from '../../shared/themes/charts';
import { THEMES } from '../../shared/themes';

const flight = Array.from({ length: 180 }, (_, i) => (i > 60 && i < 75 ? null : i === 101 ? 512 : 120 + 80 * Math.sin(i / 7)));
/** Highest drawn point (smallest y) and all x of a path made of M, L, H, V. */
const walk = (d: string) => {
  const pts: Array<[number, number]> = []; let X = 0, Y = 0;
  for (const [, c, body] of d.matchAll(/([MLHV])([^MLHVZ]*)/g)) {
    const n = body.trim().split(/[ ,]+/).map(Number);
    if (c === 'H') X = n[0]; else if (c === 'V') Y = n[0]; else [X, Y] = n;
    pts.push([X, Y]);
  }
  return pts;
};
const draws = Object.entries(GAUGES).filter(([, g]) => g.chart) as Array<[string, { chart: Chart }]>;
const Y = (v: number, max: number, min = 0) => H - 1.5 - ((v - min) / (max - min)) * (H - 4);

test('every drawing belongs to a theme there is', () => {
  for (const id of Object.keys(GAUGES)) assert.ok(THEMES.some((t) => t.id === id), id);
});
for (const [id, { chart }] of draws) {
  test(`${id}: a peak of one second is as high as it was, wherever the clock stands`, () => {
    for (let at = 1000; at < 1012; at++) {
      const d = drawChart(chart, { points: flight, min: 0, max: 600, keep: 'high', at })!;
      const top = Math.min(...walk(d.line || d.area).map((p) => p[1]));
      assert.ok(Math.abs(top - Y(512, 600)) < 0.11, `${top}`);
    }
  });
  test(`${id}: nothing drawn where there was no reading, nothing outside`, () => {
    const d = drawChart(chart, { points: flight, min: 0, max: 600, keep: 'high', at: 1003 })!;
    assert.ok(!/NaN|undefined|Infinity/.test(d.line + d.area + d.floor));
    const w = chart.mark === 'now' ? W - 2.5 : W, a = (61.6 / 179) * w, b = (73.4 / 179) * w;
    for (const [x, y] of walk(d.line + d.area + d.floor)) { assert.ok(x >= 0 && x <= W && y >= 0 && y <= H); assert.ok(chart.shape === 'steps' || chart.shape === 'blocks' || x <= a || x >= b, `${x}`); }
  });
  test(`${id}: the lowest shield is kept where the lowest matters`, () => {
    const dip = Array.from({ length: 60 }, (_, i) => (i === 31 ? 5 : 90));
    const d = drawChart(chart, { points: dip, min: 0, max: 100, keep: 'low', at: 77 })!;
    const low = d.line ? Math.max(...walk(d.line).map((p) => p[1])) : Math.max(...walk(d.area).map((p) => p[1]).filter((y) => y < H));
    assert.ok(Math.abs(low - Y(5, 100)) < 0.11, `${low}`);
  });
}
test('too few readings: no drawing', () => assert.equal(drawChart(GAUGES.aegis.chart!, { points: [null, 4, null], min: 0, keep: 'high', at: 3 }), null));
test('the second line of Aegis never lies above the first', () => {
  const p = flight.map((v) => v ?? 100);
  const d = drawChart(GAUGES.aegis.chart!, { points: p, min: 0, max: 600, keep: 'high', at: 1000 })!;
  const at = (x: number) => Y(p[Math.round((x / W) * 179)], 600);
  for (const [x, y] of walk(d.floor)) assert.ok(y >= at(x) - 6, `${x} ${y} ${at(x)}`);
});
