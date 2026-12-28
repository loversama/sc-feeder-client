/** The drawn person's colours per theme (shared/themes/figure.ts). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figureColours, isWarm, lch } from '../../shared/themes/figure';
import { THEME_LIST } from '../../shared/themes/list';

const hex = (c: number[]) => '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');

test('Default is drawn in the colours it always had', () => {
  const c = figureColours('');
  assert.deepEqual([c.armour, c.under, c.carried, c.standin, c.head, c.face].map(hex), ['#aeaaf8', '#6f6ca6', '#d5d3f2', '#4b4970', '#5d5b80', '#c4c0ff']);
  assert.deepEqual([c.spec, c.glass, c.lit], [[0.8, 0.8, 1], [0.07, 0.07, 0.115], [0.52, 0.52, 0.99]]);
  assert.equal(figureColours('no-such-theme'), c);
});

test('every theme keeps about Default\'s lightness part by part', () => {
  const base = figureColours('');
  for (const theme of THEME_LIST) {
    if (theme.id === 'default') continue;
    for (const hurt of [false, true]) {
      const c = figureColours(theme.id, hurt);
      for (const part of ['armour', 'under', 'carried', 'head'] as const) assert.ok(Math.abs(lch(c[part])[0] - lch(base[part])[0]) < 0.1, `${theme.id} ${part}`);
    }
  }
});

test('a warm theme has its colour while healthy and is nearly grey while a part is hurt', () => {
  let warm = 0;
  for (const theme of THEME_LIST) {
    if (theme.id === 'default') continue;
    const [healthy, hurt] = [figureColours(theme.id), figureColours(theme.id, true)];
    if (!isWarm(theme.color.acc)) {
      assert.deepEqual(hurt.armour, healthy.armour, theme.id);
      continue;
    }
    warm++;
    assert.ok(lch(hurt.armour)[1] < 0.04, `${theme.id} is not neutral when hurt`);
    assert.ok(lch(healthy.armour)[1] > lch(hurt.armour)[1] * 1.5 || lch(healthy.armour)[1] > 0.03, `${theme.id} shows no colour`);
  }
  assert.ok(warm >= 5);
});
