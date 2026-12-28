import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NO_SEAT, seatedNow, themeNow, type Seat, type ThemeChoice } from '../../shared/themes/choice';
import { endShowing, GONE_MS, inTime, pickedLook, STILL_MS, stillShowing, type Showing } from '../../shared/themes/showing';
import type { ThemeEntry } from '../../shared/themes/list';

const theme = (id: string, ...makers: string[]) => ({ id, name: id, makers, color: {} }) as unknown as ThemeEntry;
const LIST = [theme('default'), theme('drake', 'DRAK'), theme('aopoa', 'XNAA'), theme('rsi', 'RSI')];
const SEATED: Seat = { ship: 'DRAK_Cutter', last: 'DRAK_Cutter', want: 'DRAK_Cutter', since: 0 };
const LEFT: Seat = { ship: '', last: 'DRAK_Cutter', want: '', since: 0 };
/** A click in the card, as theme.ts does it. */
const click = (was: ThemeChoice, patch: Partial<ThemeChoice>, seat: Seat) => pickedLook(patch, { ...was, ...patch }, seat, LIST, true);

test('every pick is seen at once, whichever seat it is for', () => {
  for (const seat of [NO_SEAT, SEATED, LEFT]) {
    assert.equal(click({ ship: 'drake', foot: 'rsi' }, { foot: 'aopoa' }, seat), 'aopoa', 'for on foot, also in a ship');
    assert.equal(click({ ship: 'drake', foot: 'rsi' }, { ship: 'aopoa' }, seat), 'aopoa', 'for a ship, also on foot');
    assert.equal(click({ ship: 'drake', foot: 'rsi' }, { foot: 'default' }, seat), 'default');
    assert.equal(click({ ship: 'aopoa', foot: 'rsi' }, { foot: 'same' }, seat), 'aopoa', 'same as in the ship');
    assert.equal(click({ ship: 'aopoa', foot: 'rsi' }, { ship: 'default' }, seat), 'default');
  }
});

test('Auto shows the ship at once: this one, else the last one, else Default', () => {
  const was = { ship: 'rsi', foot: 'aopoa' };
  assert.equal(click(was, { ship: 'auto' }, SEATED), 'drake');
  assert.equal(click(was, { ship: 'auto' }, LEFT), 'drake');
  assert.equal(click(was, { ship: 'auto' }, NO_SEAT), 'default');
  assert.equal(click({ ship: 'auto', foot: 'rsi' }, { foot: 'same' }, LEFT), 'drake');
});

test('a pick on foot does not forget the last ship', () => {
  const s = seatedNow(SEATED, { at: 9, ship: '', busy: false });
  assert.deepEqual([s.ship, s.last], ['', 'DRAK_Cutter']);
  assert.equal(seatedNow(LEFT, { at: 9, ship: 'RSI_Aurora', busy: false }).last, 'RSI_Aurora');
});

test('it stays while the card is open, and the right look comes back when it closes', () => {
  const choice = { ship: 'drake', foot: 'rsi' };
  let s: Showing | null = { id: 'rsi', by: 7, at: 0 };
  const worn = (at: number) => ((s = inTime(s, at)), s?.id ?? themeNow(choice, SEATED, LIST, true));
  for (let t = 0; t <= 600_000; t += STILL_MS) {
    s = stillShowing(s, 7, t);
    assert.equal(worn(t), 'rsi');
  }
  s = endShowing(s, 8);
  assert.equal(worn(600_001), 'rsi', 'another page cannot end it');
  s = endShowing(s, 7);
  assert.equal(worn(600_002), 'drake');
});

test('without a word from the card it ends by itself, and a late word does not bring it back', () => {
  let s: Showing | null = stillShowing({ id: 'rsi', by: 7, at: 0 }, 8, GONE_MS - 1);
  assert.ok(inTime(s, GONE_MS - 1));
  s = inTime(s, GONE_MS);
  assert.equal(s, null);
  assert.equal(stillShowing(s, 7, GONE_MS + 1), null);
  assert.ok(GONE_MS >= 4 * STILL_MS, 'a slow message is no closed card');
});

test('the card: three choices each, only a click changes the app', () => {
  const card = fs.readFileSync('src/components/settings/AppearanceSettings.vue', 'utf8');
  const radios = [...card.matchAll(/<el-radio (?:v-if="auto" )?value="(\w+)">/g)].map((m) => m[1]);
  assert.deepEqual(radios, ['default', 'auto', 'choose', 'same', 'default', 'choose']);
  assert.match(card, /Follows the ship you sit in\./);
  assert.match(card, /Only you see it, but it shows if you stream or share your screen\./);
  assert.match(card, /@mouseenter="tried = t\.id" @focus="tried = t\.id"/);
  assert.match(card, /onUnmounted\(\(\) => \{[^}]*gone\(\);/);
});
