import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stillOf } from '../../src/telemetry/figure/still';
import type { GearSource } from '../../src/telemetry/figure/weapon-shot';
import type { GearSet } from '../../shared/telemetry/gear-set';

/** A source that knows these classes, and notes what was asked of it. */
const source = (known: string[]) => {
  const asked: string[][] = [];
  let files = 0;
  const item = { slot: 'core', files: {} } as unknown as GearSet['items'][string];
  const from: GearSource = {
    set: async (classes) => {
      asked.push(classes);
      return { items: Object.fromEntries(classes.filter((c) => known.includes(c)).map((c) => [c, item])), bodies: { m: { file: 'body' } } } as unknown as GearSet;
    },
    file: async () => (files++, null),
  };
  return { from, asked, files: () => files };
};

test('still figure: nothing is drawn for somebody who shares no gear', async () => {
  const s = source(['made_up_core']);
  for (const gear of [undefined, null, 'x', {}, { slots: {} }, { slots: { core: '../x' } }]) assert.equal(await stillOf(gear, s.from, 'm', false), null);
  assert.equal(s.asked.length, 0);
});

test('still figure: never a stand-in suit: without a model of anything they wear there is no picture', async () => {
  // only the rifle is known: a figure would be the stand-in suit holding it
  const s = source(['made_up_rifle']);
  assert.equal(await stillOf({ slots: { core: 'made_up_core', primary1: 'made_up_rifle' } }, s.from, 'm', false), null);
  assert.equal(s.files(), 0);
});

test('still figure: the same gear is asked for once at a time, and again after there was nothing', async () => {
  const s = source([]);
  const gear = { slots: { core: 'made_up_legs' } };
  const [a, b] = [stillOf(gear, s.from, 'm', false), stillOf(gear, s.from, 'm', false)];
  assert.equal(a, b);
  await a;
  assert.equal(s.asked.length, 1);
  await stillOf(gear, s.from, 'm', false);
  assert.equal(s.asked.length, 2);
});
