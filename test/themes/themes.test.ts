import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DEFAULT_THEME, GARISH_THEME, THEMES, themeById } from '../../shared/themes';
import { themeCss, themeVars } from '../../shared/themes/build';
import { checkTheme, contrast, distance, rgb } from '../../shared/themes/check';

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
  // Default is what the stylesheets already draw: variables only, no rules of its own
  assert.ok(themeCss(DEFAULT_THEME).endsWith(';\n}\n'));
});

test('the pages fall back to exactly the Default theme', () => {
  const vars = themeVars(DEFAULT_THEME);
  const flat = (v: string) => (/^(#|rgb)/.test(v) ? rgb(v.replace(/^rgb\((.*)\)$/, 'rgba($1, 1)'), rgb(DEFAULT_THEME.color.panel)).map(Math.round).join() : v);
  let seen = 0;
  for (const file of ['src/telemetry/theme.css', 'src/components/settings/settings-theme.css']) {
    for (const [, name, fallback] of fs.readFileSync(file, 'utf8').matchAll(/var\((--th-[a-z0-9-]+), ([^;]+)\);/g)) {
      // a hook for a shape, not a value of a theme
      if (name === '--th-bar-mask') continue;
      assert.ok(name in vars, `${file}: ${name} is not a theme name`);
      // a face left to the parent: the parent's is the running text's, so Default must name that same one
      if (fallback === 'inherit') {
        assert.equal(vars[name], vars['--th-face-text'], `${file}: ${name}`);
        continue;
      }
      assert.equal(flat(fallback), flat(vars[name]), `${file}: ${name}`);
      seen++;
    }
  }
  assert.ok(seen >= 30);
});

test('a shield side at zero still draws its arc, shot down or switched off, in every theme', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'themes-css-'));
  execFileSync(process.execPath, ['scripts/theme-trial/build.mjs', out]);
  const files = fs.readdirSync(out).filter((f) => f.endsWith('.css'));
  assert.equal(files.length, 18);
  for (const f of files) {
    const css = fs.readFileSync(path.join(out, f), 'utf8');
    // Kruger's four cases stand round every side whatever its level
    if (f === 'kruger.css') { assert.match(css, /\.scope:has\(\.labels\.four\)[^}]*[\s\S]*?svg:last-of-type \{ background: url/); continue; }
    for (const side of [0, 1, 2, 3]) {
      assert.match(css, new RegExp(`\\.at${side}\\.down\\) \\{ --[sl]${side}: url`), `${f}: side ${side} down`);
      assert.match(css, new RegExp(`\\.at${side}\\.zero(:not\\(\\.down\\))?\\) \\{ --[sl]${side}: url`), `${f}: side ${side} off`);
    }
  }
  fs.rmSync(out, { recursive: true });
});
