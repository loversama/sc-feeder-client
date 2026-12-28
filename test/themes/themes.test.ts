import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DEFAULT_THEME, GARISH_THEME, THEMES, themeById } from '../../shared/themes';
import { THEME_LIST, themeForMaker } from '../../shared/themes/list';
import { themeCss, themeVars } from '../../shared/themes/build';
import { dialOf } from '../../shared/themes/dials';
import { panelLines } from '../../shared/themes/panel-lines';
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
    // the settings' own names; their single rules keep today's shades, a little beside the theme's
    const css = fs.readFileSync(file, 'utf8').split('\n').filter((l) => !file.includes('settings') || (/^ *--s-/.test(l) && !l.includes('--s-field-line'))).join('\n');
    for (const [, name, fallback] of css.matchAll(/var\((--th-[a-z0-9-]+), ([^;]+)\);/g)) {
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

test('the list a player chooses from: Default first, then the makers by name, no test theme', () => {
  // ids are kept in players' settings
  assert.deepEqual(THEME_LIST.map((t) => t.id), ['default', 'aegis', 'anvil', 'aopoa', 'argo', 'banu', 'co', 'crusader', 'drake', 'esperia', 'gatac', 'greys', 'greycat', 'kruger', 'mirai', 'misc', 'origin', 'rsi', 'tumbril', 'vanduul']);
  const names = THEME_LIST.slice(1).map((t) => t.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
  assert.ok(THEME_LIST.every((t) => !t.id.startsWith('test')));
});

test('every maker in the ship list has a theme, one each; the others get Default', () => {
  const codes = THEME_LIST.flatMap((t) => t.makers);
  assert.equal(new Set(codes).size, codes.length);
  for (const code of codes) assert.equal(THEME_LIST.find((t) => t.id === themeForMaker(code))?.makers.includes(code), true, code);
  const seats = Object.keys(JSON.parse(fs.readFileSync('shared/telemetry/ship-seats.json', 'utf8')).ships ?? JSON.parse(fs.readFileSync('shared/telemetry/ship-seats.json', 'utf8')));
  const missing = new Set(seats.map((s) => /^([A-Z]{3,5})_/.exec(s)?.[1]).filter((c): c is string => !!c && themeForMaker(c) === 'default'));
  assert.deepEqual([...missing], []);
  assert.equal(themeForMaker('GLSN'), 'greys');
  assert.equal(themeForMaker(''), 'default');
});

test('a finished theme file is complete, small, and asks for nothing but its own fonts', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'themes-files-'));
  execFileSync(process.execPath, ['scripts/themes/build.mjs', out]);
  const files = fs.readdirSync(out).filter((f) => f.endsWith('.css'));
  assert.deepEqual(files.map((f) => f.slice(0, -4)).sort(), THEME_LIST.slice(1).map((t) => t.id).sort());
  const fonts = new Set<string>();
  for (const f of files) {
    const id = f.slice(0, -4);
    const css = fs.readFileSync(path.join(out, f), 'utf8');
    assert.ok(css.length < 60_000, `${id}: ${css.length} characters`);
    for (const [, url] of css.matchAll(/url\(([^)]*)\)/g)) {
      const font = /^fonts\/([a-z0-9-]+\.woff2)$/.exec(url);
      if (font) fonts.add(font[1]);
      else assert.match(url, /^"data:image\/svg\+xml,/, `${id}: ${url.slice(0, 80)}`);
    }
    assert.doesNotMatch(css, /@import|https?:(?!\/\/www\.w3\.org\/2000\/svg)/i, id);
    // a drawing word left over, or a colour that was not filled in
    assert.doesNotMatch(css, /svg\(`|@id|\$[a-z]/i, id);
    // every face it names is in it
    const shipped = new Set([...css.matchAll(/@font-face \{ font-family: ('[^']+')/g)].map((m) => m[1]));
    for (const [, stack] of css.matchAll(/--th-face-[a-z]+: ([^;]+);/g)) assert.ok(stack.startsWith('Inter') || shipped.has(stack.split(',')[0]), `${id}: ${stack}`);
    // everything hangs on its own id: put into any page, it does nothing there until that page asks for it
    const outer = css.replace(/"[^"]*"/g, '""').replace(/@font-face \{[^}]*\}/g, '');
    let depth = 0;
    let head = '';
    for (const c of outer) {
      if (c === '{') {
        // inside @container and @media the rules start again
        if (depth === 0 && !/^\s*@/.test(head) && head) assert.ok(head.includes(`:root[data-theme='${id}']`), `${id}: ${head.trim().slice(0, 80)}`);
        if (!/^\s*@/.test(head) || depth) depth++;
        head = '';
      } else if (c === '}') { depth = Math.max(0, depth - 1); head = ''; } else head += c;
    }
    assert.equal(depth, 0, id);
  }
  assert.deepEqual([...fonts].sort(), fs.readdirSync(path.join(out, 'fonts')).sort());
  assert.deepEqual([...fonts].sort(), fs.readdirSync('shared/themes/fonts').filter((f) => f.endsWith('.woff2')).sort());
  fs.rmSync(out, { recursive: true });
});

test("every text colour can be read on the lightest of Aopoa's facets behind words", () => {
  const source = fs.readFileSync('scripts/themes/build.mjs', 'utf8');
  const calm = [.../calm: \[([^\]]+)\]/.exec(source)![1].matchAll(/#[0-9a-f]{6}/g)].map((m) => m[0]);
  assert.equal(calm.length, 6);
  const { color } = themeById('aopoa');
  for (const facet of calm) for (const key of ['strong', 'text', 'dim', 'faint', 'title', 'accHi', 'alarm', 'alarmInk'] as const) assert.ok(contrast(color[key], facet) >= 4.5, `${key} on ${facet}: ${contrast(color[key], facet).toFixed(2)}`);
});

test('a shield side at zero still draws its arc, shot down or switched off, in every theme', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'themes-css-'));
  execFileSync(process.execPath, ['scripts/themes/build.mjs', out]);
  const files = fs.readdirSync(out).filter((f) => f.endsWith('.css'));
  assert.equal(files.length, 19);
  for (const f of files) {
    const css = fs.readFileSync(path.join(out, f), 'utf8');
    // a dial of its own draws its empty sides in the page (next test)
    if (dialOf(f.slice(0, -4))) continue;
    for (const side of [0, 1, 2, 3]) {
      assert.match(css, new RegExp(`\\.at${side}\\.down\\) \\{ --[sl]${side}: url`), `${f}: side ${side} down`);
      assert.match(css, new RegExp(`\\.at${side}\\.zero(:not\\(\\.down\\))?\\) \\{ --[sl]${side}: url`), `${f}: side ${side} off`);
    }
  }
  fs.rmSync(out, { recursive: true });
});

test('a dial of its own shows every side at every strength, also without colour', () => {
  const own = THEME_LIST.flatMap(({ id }) => { const dial = dialOf(id); return dial ? [{ id, dial }] : []; });
  assert.ok(own.length >= 3);
  for (const { id, dial } of own) for (const n of [1, 2, 4, 6]) for (let i = 0; i < n; i++) {
    const drawn = [0, 18, 41, 82, 100].map((level) => {
      const lines = dial.side(i, n, level);
      assert.ok(lines.some((l) => l.d && l.ink === 'side'), `${id}: side ${i} of ${n} at ${level} is drawn`);
      for (const l of lines) assert.doesNotMatch(l.d, /NaN|undefined|Infinity/, `${id}: side ${i} of ${n} at ${level}`);
      return JSON.stringify(lines);
    });
    assert.equal(new Set(drawn).size, drawn.length, `${id}: side ${i} of ${n} looks different at each strength`);
    const p = dial.at(i, n);
    const far = Math.hypot(p.x - 100, p.y - 100);
    assert.ok(far < 110, `${id}: the number of side ${i} stands on the picture`);
    // the compass letters turn: a number may share no circle with them
    assert.ok(Math.abs(far - (dial.letters ?? 107)) > 9, `${id}: no compass letter runs over the number of side ${i}`);
  }
});

test('the long lines of a panel reach its edges and keep off the title and the figures', () => {
  const boxes = {
    'beside, 1930': { w: 684, h: 538, head: 28, dial: { x: 252, y: 283, size: 476 }, info: { left: 500, top: 140, bottom: 428 } },
    'beside, close and high': { w: 484, h: 350, head: 28, dial: { x: 161, y: 190, size: 293 }, info: { left: 320, top: 68, bottom: 312 } },
    'beside, small': { w: 395, h: 200, head: 28, dial: { x: 145, y: 114, size: 146 }, info: { left: 286, top: 66, bottom: 168 } },
    'beside, no room at all': { w: 484, h: 350, head: 28, dial: { x: 161, y: 190, size: 293 }, info: { left: 308, top: 34, bottom: 346 } },
    'under the dial': { w: 388, h: 364, head: 28, dial: { x: 194, y: 131, size: 182 }, info: { left: 12, top: 230, bottom: 350 } },
    'no ship': { w: 388, h: 364, head: 28, dial: { x: 194, y: 190, size: 300 }, info: null },
  };
  for (const [name, box] of Object.entries(boxes)) {
    const { line, hatch, pitch } = panelLines(box);
    assert.doesNotMatch(line + hatch + pitch, /NaN|undefined|Infinity/, name);
    assert.equal(line.match(/M0 /g)?.length ?? 0, name === 'beside, no room at all' ? 1 : 2, `${name}: both lines start at the left edge`);
    const ends = name === 'beside, no room at all' ? /L0 [\d.]+$/ : name.startsWith('beside') ? new RegExp(`H${box.w}M0.* ${box.h}M`) : new RegExp(`H${box.w}M0.*H${box.w}M`);
    assert.match(line, ends, `${name}: and end in an edge`);
    for (const [, y] of line.matchAll(/(?:M0|H)[ ]?([\d.]+)/g)) if (Number(y) !== box.w) assert.ok(Number(y) > box.head, `${name}: under the title`);
  }
});
