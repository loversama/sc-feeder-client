import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { nextTick, reactive } from 'vue';
import { bounds, shapeOf, stillOf, useStill, withoutHeads } from '../../src/telemetry/figure/still';
import type { GearSource } from '../../src/telemetry/figure/weapon-shot';
import type { GearSet } from '../../shared/telemetry/gear-set';
import { arrived, stillBare } from '../../src/telemetry/figure/built';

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

test('still figure on a card: shown with the gear, taken away when the gear goes, none without models', async () => {
  const s = source([]);
  const card = reactive({ gear: null as unknown });
  const said: boolean[] = [];
  const drawn: unknown[] = [];
  const settled = async () => (await nextTick(), await new Promise((done) => setImmediate(done)));
  const src = useStill(() => [card.gear, 'm', false], s.from, (yes) => said.push(yes), async (gear) => (drawn.push(gear), 'data:made-up'));
  await settled();
  assert.deepEqual([src.value, said], [null, [false]]);
  card.gear = { slots: { core: 'made_up_core' } };
  await settled();
  assert.deepEqual([src.value, said], ['data:made-up', [false, true]]);
  // the same board again asks nothing
  card.gear = { slots: { core: 'made_up_core' } };
  await settled();
  assert.equal(drawn.length, 1);
  card.gear = undefined;
  await settled();
  assert.deepEqual([src.value, said], [null, [false, true, false]]);
  // the real drawing, with a source that has no model of it
  const none = useStill(() => [{ slots: { core: 'made_up_core' } }, 'm', false], s.from, (yes) => said.push(yes));
  await settled();
  await settled();
  assert.deepEqual([none.value, said.at(-1)], [null, false]);
});

test('still figure on a card: a slow picture of gear that is gone never appears', async () => {
  const s = source([]);
  const card = reactive({ gear: { slots: { core: 'made_up_core' } } as unknown });
  let finish!: (v: string) => void;
  const src = useStill(() => [card.gear, 'm', false], s.from, () => {}, () => new Promise((done) => (finish = done)));
  card.gear = null;
  await nextTick();
  finish('data:late');
  await new Promise((done) => setImmediate(done));
  assert.equal(src.value, null);
});

test('grey shape: without the body model there is none, and it asks for no gear', async () => {
  const asked: string[][] = [];
  const from = { set: async (classes: string[]) => (asked.push(classes), { items: {}, bodies: {} }), file: async () => null } as GearSource;
  assert.equal(await shapeOf(from, 'f'), null);
  assert.deepEqual(asked, [['body', 'body_head', 'cds_undersuit_01_02_02']]);
});

test('grey shape: a real head in the answer is not drawn, the plain body and its head stay', () => {
  const set: GearSet = { items: {}, bodies: { m: { file: 'body' } }, heads: { m: { file: 'face' } } };
  assert.deepEqual(withoutHeads(set), { items: {}, bodies: { m: { file: 'body' } } });
});

test('the made-up suit is gone from the app', () => {
  const found = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(vue|ts)$/.test(f) && readFileSync(`src/${f}`, 'utf8').includes('suit.webp'));
  assert.deepEqual(found, []);
  assert.equal(existsSync('src/telemetry/cams/suit.webp'), false);
});

test('a still is cut to what is drawn, so that the helmet is at the top of it', () => {
  const rgba = new Uint8Array(6 * 8 * 4);
  for (const [x, y] of [[2, 3], [4, 3], [3, 6]]) rgba[(y * 6 + x) * 4 + 3] = 255;
  rgba[3] = 4; // next to nothing is nothing
  assert.deepEqual(bounds(rgba, 6, 8), [2, 3, 3, 4]);
  assert.equal(bounds(new Uint8Array(16), 2, 2), null);
});

test('still figure on a card: drawn again when a model arrives, the old picture kept if that fails', async () => {
  const s = source([]);
  const settled = async () => (await nextTick(), await new Promise((done) => setImmediate(done)));
  const pictures = ['data:half', 'data:whole', null];
  const src = useStill(() => [{ slots: { core: 'made_up_core' } }, 'm', false], s.from, () => {}, async () => pictures.shift() ?? null);
  await settled();
  assert.equal(src.value, 'data:half');
  arrived(['made_up_core']);
  await settled();
  assert.equal(src.value, 'data:whole');
  arrived(['made_up_arms']);
  await settled();
  assert.equal(src.value, 'data:whole');
});

test('kept pictures are forgotten when a model arrives, and rows without a model get another try', async () => {
  const s = source(['made_up_rifle']);
  const gear = { slots: { core: 'made_up_core_2', primary1: 'made_up_rifle' } };
  const first = stillOf(gear, s.from, 'm', false);
  assert.equal(stillOf(gear, s.from, 'm', false), first);
  arrived(['made_up_core_2']);
  assert.notEqual(stillOf(gear, s.from, 'm', false), first);
  assert.deepEqual([...stillBare(new Set(['Made_Up_Gun', 'other']), ['made_up_gun'])], ['other']);
});
