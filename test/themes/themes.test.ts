import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_THEME, GARISH_THEME, THEMES, themeById } from '../../shared/themes';
import { themeCss, themeVars } from '../../shared/themes/build';
import { checkTheme, contrast, distance } from '../../shared/themes/check';

test('every theme but the garish one passes the colour check', () => {
  for (const theme of THEMES) {
    if (theme === GARISH_THEME) continue;
    assert.deepEqual(checkTheme(theme), [], theme.id);
  }
});

test('the check catches what it is there for', () => {
  const bad = (color: Partial<typeof DEFAULT_THEME.color>) => checkTheme({ ...DEFAULT_THEME, color: { ...DEFAULT_THEME.color, ...color } }).join('\n');
  assert.match(bad({ faint: '#44444c' }), /faint on panel/);
  assert.match(bad({ shield: '#fbbf24' }), /shield looks like a warning/);
  assert.match(bad({ heart: '#f87171' }), /heart looks like damage/);
  assert.match(bad({ acc: '#f56d6d' }), /acc looks like the alarm/);
  assert.match(bad({ alarm: '#8484fc' }), /not a bright red/);
  assert.match(bad({ panel: 'url(x.png)' }), /not a plain colour/);
});

test('contrast and distance', () => {
  assert.equal(contrast('#ffffff', '#000000').toFixed(1), '21.0');
  assert.equal(distance('#8484fc', '#8484fc'), 0);
});

test('the garish theme has no violet', () => {
  for (const [key, value] of Object.entries(GARISH_THEME.color)) assert.ok(distance(value, '#8484fc') > 0.15, `${key} ${value}`);
});

test('ids are unique and an unknown one is Default', () => {
  assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length);
  assert.equal(themeById('nothing'), DEFAULT_THEME);
  assert.equal(themeById(undefined), DEFAULT_THEME);
});

test('themes become variables', () => {
  assert.equal(themeVars(DEFAULT_THEME)['--th-line-soft'], 'rgba(255, 255, 255, 0.06)');
  assert.equal(themeVars(DEFAULT_THEME)['--th-acc2'], '#8484fc');
  assert.match(themeCss(DEFAULT_THEME), /^:root \{\n {2}--th-bg: #0b0b0e;/);
});
