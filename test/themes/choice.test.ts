import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { followsSeat, NO_SEAT, readChoice, START_CHOICE, stepSeat, themeNow, themeOfShip, type Reading, type Seat } from '../../shared/themes/choice';
import type { ThemeEntry } from '../../shared/themes/list';

const theme = (id: string, ...makers: string[]) => ({ id, name: id, makers, color: {} }) as unknown as ThemeEntry;
const LIST = [theme('default'), theme('drake', 'DRAK'), theme('aopoa', 'XIAN', 'XNAA'), theme('gatac', 'GAMA'), theme('rsi', 'RSI')];
/** One reading a second, from second `from` up to `to`. */
const run = (s: Seat, from: number, to: number, ship: string, busy = false): Seat => {
  for (let t = from; t <= to; t++) s = stepSeat(s, { at: t * 1000, ship, busy } satisfies Reading);
  return s;
};

test('everybody starts with Auto in a ship and Default on foot', () => {
  assert.deepEqual(readChoice(undefined), { ship: 'auto', foot: 'default' });
  assert.equal(themeNow(START_CHOICE, NO_SEAT, LIST, true), 'default');
  const seated = run(NO_SEAT, 0, 10, 'DRAK_Cutter');
  assert.equal(themeNow(START_CHOICE, seated, LIST, true), 'drake');
  assert.equal(themeNow(START_CHOICE, run(seated, 11, 60, ''), LIST, true), 'default');
});

test('a stored choice is read, nonsense is not', () => {
  assert.deepEqual(readChoice({ ship: 'drake', foot: 'rsi' }), { ship: 'drake', foot: 'rsi' });
  assert.deepEqual(readChoice({ ship: '../x', foot: 7 }), START_CHOICE);
  assert.deepEqual(readChoice({ ship: 'same', foot: 'auto' }), START_CHOICE);
});

test('a name this version does not know is kept and worn as Default', () => {
  const c = readChoice({ ship: 'greys', foot: 'same' });
  assert.equal(c.ship, 'greys');
  assert.equal(themeNow(c, NO_SEAT, LIST, true), 'default');
});

test('ships find their maker', () => {
  assert.equal(themeOfShip('DRAK_Cutlass_Black', LIST), 'drake');
  assert.equal(themeOfShip('XNAA_SanTokYai', LIST), 'aopoa');
  assert.equal(themeOfShip('GAMA_Syulen', LIST), 'gatac');
  for (const other of ['GLSN_Shiv', 'ZZZZ_Thing', '', 'drak_x']) assert.equal(themeOfShip(other, LIST), 'default', other);
});

test('boarding counts after five seconds, leaving after thirty', () => {
  let s = run(NO_SEAT, 0, 4, 'DRAK_Cutter');
  assert.equal(s.ship, '');
  s = run(s, 5, 5, 'DRAK_Cutter');
  assert.equal(s.ship, 'DRAK_Cutter');
  s = run(s, 6, 34, '');
  assert.equal(s.ship, 'DRAK_Cutter', 'up from the seat for a moment');
  s = run(s, 35, 35, 'DRAK_Cutter');
  s = run(s, 36, 65, '');
  assert.equal(s.ship, 'DRAK_Cutter', 'the thirty seconds begin again');
  s = run(s, 66, 66, '');
  assert.equal(s.ship, '');
  assert.equal(s.last, 'DRAK_Cutter');
});

test('from one ship straight into another', () => {
  const s = run(run(NO_SEAT, 0, 10, 'DRAK_Cutter'), 11, 16, 'RSI_Aurora');
  assert.equal(s.ship, 'RSI_Aurora');
});

test('nothing changes in a fight or a jump, and it catches up afterwards', () => {
  let s = run(run(NO_SEAT, 0, 10, 'DRAK_Cutter'), 11, 100, '', true);
  assert.equal(s.ship, 'DRAK_Cutter');
  s = run(s, 101, 101, '');
  assert.equal(s.ship, '');
});

test('on foot: the last ship stays, or the own choice', () => {
  const inShip = run(NO_SEAT, 0, 10, 'DRAK_Cutter');
  const left = run(inShip, 11, 50, '');
  const auto = { ship: 'auto', foot: 'same' };
  assert.equal(themeNow(auto, NO_SEAT, LIST, true), 'default', 'before the first ship');
  assert.equal(themeNow(auto, inShip, LIST, true), 'drake');
  assert.equal(themeNow(auto, left, LIST, true), 'drake');
  assert.equal(themeNow({ ship: 'auto', foot: 'default' }, left, LIST, true), 'default');
  assert.equal(themeNow({ ship: 'aopoa', foot: 'rsi' }, inShip, LIST, true), 'aopoa');
  assert.equal(themeNow({ ship: 'aopoa', foot: 'rsi' }, left, LIST, true), 'rsi');
});

test('a chosen theme does not care which ship it is', () => {
  for (const ship of ['DRAK_Cutter', 'RSI_Aurora']) assert.equal(themeNow({ ship: 'gatac', foot: 'same' }, run(NO_SEAT, 0, 10, ship), LIST, true), 'gatac');
});

test('while Auto is held back a stored one is Default and nobody looks at the seat', () => {
  const auto = { ship: 'auto', foot: 'same' };
  assert.equal(themeNow(auto, run(NO_SEAT, 0, 10, 'DRAK_Cutter'), LIST, false), 'default');
  assert.equal(followsSeat(auto, false), false);
  assert.equal(followsSeat(auto, true), true);
  assert.equal(followsSeat(START_CHOICE, true), true);
  assert.equal(followsSeat({ ship: 'default', foot: 'same' }, true), false);
  assert.equal(followsSeat({ ship: 'drake', foot: 'default' }, false), true);
});

test('the look stays on this PC: one reader, no log, no request, no name for the website', () => {
  const read = (f: string) => fs.readFileSync(f, 'utf8');
  for (const f of ['electron/modules/theme.ts', 'electron/modules/theme-seat.ts', 'electron/modules/theme-ground.ts', 'electron/theme-dress.ts', 'shared/themes/choice.ts', 'shared/themes/showing.ts'])
    assert.doesNotMatch(read(f), /logger|console\.|fetch\(|sendTelemetry|net\.request|server-connection/, f);
  const users = fs.readdirSync('electron', { recursive: true }).map(String).filter((f) => f.endsWith('.ts') && /getThemeChoice|setThemeChoice/.test(read(`electron/${f}`)));
  assert.deepEqual(users.map((f) => f.replaceAll('\\', '/')).sort(), ['modules/config-manager.ts', 'modules/theme.ts']);
  // the website's pages: colours, under a word that is the same for every theme, and no mark or event on the page
  assert.match(read('electron/modules/theme.ts'), /\{ id: SITE_DRESS, css: siteColours\(theme\.color\), base: 'about:blank' \}/);
  assert.match(read('electron/theme-dress.ts'), /worn === DEFAULT \|\| worn === SITE_DRESS\) root\.removeAttribute\('data-theme'\)/);
  assert.match(read('electron/theme-dress.ts'), /if \(worn === SITE_DRESS\) return;/);
});
