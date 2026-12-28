import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { contrast } from '../../shared/themes/check';
import { THEME_LIST } from '../../shared/themes/list';
import { grey, siteColours } from '../../shared/themes/site';

const makers = THEME_LIST.filter((t) => t.id !== 'default');
const value = (css: string, name: string) => new RegExp(`--${name}: ([^;]+);`).exec(css)![1];
const hex = (v: string) => `#${v.match(/\d+/g)!.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;

test("the website's pages get colours only: no name, address, letter or shape", () => {
  for (const t of makers) {
    const css = siteColours(t.color);
    for (const line of css.split(/[{};]/).map((l) => l.trim()).filter((l) => l.includes(':') && !l.startsWith(':root'))) assert.match(line, /^--(vl|vtd|color|settings)-[a-z0-9-]+: (rgba?\([\d., ]+\)|\d+ \d+ \d+|linear-gradient\(180deg, [^a-z]*rgb[^;]*\))$/, `${t.id}: ${line}`);
    assert.doesNotMatch(css, /url\(|font|NaN|undefined/, t.id);
    assert.ok(![t.id, t.name.toLowerCase(), ...t.makers.map((m) => m.toLowerCase())].some((w) => new RegExp(`\\b${w}\\b`).test(css.toLowerCase())), t.id);
  }
});
test('warnings, dangers, OK and ranks stay as the website has them', () => {
  for (const t of makers) assert.doesNotMatch(siteColours(t.color), /--[a-z-]*(danger|warn|bad|ok|success|error|info|gold|silver|bronze)[a-z-]*:/, t.id);
});
test('words can be read on every ground of the website, in every theme', () => {
  const low: string[] = [];
  for (const t of makers) {
    const css = siteColours(t.color), c = (n: string) => hex(value(css, n));
    const need = (a: string, b: string, min: number, what: string) => { const k = contrast(a, b); if (k < min) low.push(`${t.id} ${what} ${k.toFixed(2)} < ${min}`); };
    for (const ground of ['vl-bg', 'vl-surface', 'vl-surface-2']) {
      need(c('vl-text'), c(ground), 7, `text on ${ground}`); need(c('vl-text-2'), c(ground), 4.5, `second text on ${ground}`); need(c('vl-text-3'), c(ground), ground === 'vl-surface-2' ? 4 : 4.5, `labels on ${ground}`); need(c('vl-acc-ink'), c(ground), 4.5, `links on ${ground}`);
      for (const [n, v] of [['danger', '#f87171'], ['warning', '#fbbf24'], ['ok', '#4ade80']]) need(v, c(ground), 4.5, `${n} on ${ground}`);
    }
    need('#0b0b0e', c('vtd-acc'), 4.5, 'dark words on a filled key');
    need(c('vl-text-on-acc'), c('vl-acc'), 4.5, 'words on the accent');
    need(c('settings-text-secondary'), c('settings-bg-surface'), 4.5, 'settings');
  }
  assert.deepEqual(low, []);
});
test('greys keep their order from dark to light', () => {
  for (const t of makers) { const light = [0, 10, 21, 38, 66, 115, 139, 167, 236, 255].map((v) => grey(t.color, v).reduce((a, b, i) => a + b * [0.21, 0.72, 0.07][i], 0)); assert.deepEqual([...light].sort((a, b) => a - b), light, t.id); }
});
test('every look has a tile: the picture of its panel, or its colours until there is one', () => {
  const card = fs.readFileSync('src/components/settings/AppearanceSettings.vue', 'utf8');
  assert.match(card, /<img v-if="lookOf\(t\.id\)"[^>]*>\s*<i v-else [^>]*t\.color\.bg/);
  const have = fs.readdirSync('src/components/settings/looks').map((f) => f.replace('.webp', ''));
  for (const id of have) { assert.ok(THEME_LIST.some((t) => t.id === id), `${id}: a picture without a look`); assert.ok(fs.statSync(`src/components/settings/looks/${id}.webp`).size > 300, id); }
  for (const t of THEME_LIST) for (const c of [t.color.bg, t.color.panel, t.color.acc, t.color.data]) assert.match(c, /^#[0-9a-f]{6}$/, t.id);
});
test('every maker shows a ship of its own, one the game has', () => {
  const src = fs.readFileSync('src/components/settings/preview-ship.ts', 'utf8');
  const seats = fs.readFileSync('shared/telemetry/ship-seats.json', 'utf8');
  for (const t of makers) {
    const ship = new RegExp(`\\b${t.id}: \\['([A-Za-z0-9_]+)'`).exec(src)?.[1];
    if (!ship) continue; // the page's own ship stands in
    assert.ok(seats.includes(`"${ship}"`), `${t.id}: ${ship}`);
    assert.ok(t.makers.includes(ship.split('_')[0]), `${t.id}: ${ship}`);
  }
  assert.match(src, /greys: \['GLSN_/);
});
