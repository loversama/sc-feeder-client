import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { nextTick, reactive } from 'vue';
import { bounds, stillOf, useStill, withoutHeads } from '../../src/telemetry/figure/still';
import type { GearSource } from '../../src/telemetry/figure/weapon-shot';
import type { GearSet } from '../../shared/telemetry/gear-set';
import { arrived, gearPending, holdsBack, stillBare } from '../../src/telemetry/figure/built';
import { Figure, fromKit, outfit } from '../../src/telemetry/figure/figure.js';
import { kitFromGear } from '../../shared/telemetry/live-gear';
import * as THREE from 'three';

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

test('a real head in the answer is left out, the plain body and its head stay', () => {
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

const KIT = { slots: { core: 'made_up_core', legs: 'made_up_legs', backpack: 'made_up_pack', primary1: 'made_up_rifle', sidearm: 'made_up_pistol', gadget: 'made_up_tool' } };
const pending = (...classes: string[]) => (gearPending.value = new Set(classes.map((c) => `${c}.m`)));

test('a carried thing that is not built never turns the figure flat', () => {
  const kit = kitFromGear(KIT, () => '')!;
  for (const cls of ['made_up_pack', 'made_up_rifle', 'made_up_pistol', 'made_up_tool']) {
    pending(cls);
    assert.equal(holdsBack(kit, 'm'), false, cls);
  }
  // a helmet on the belt is carried
  pending('made_up_helmet');
  const belt = kitFromGear({ slots: { ...KIT.slots, helmet: 'made_up_helmet' }, helmetAt: 'belt' }, () => '')!;
  assert.equal(belt.helmetAt, 'belt');
  assert.equal(holdsBack(belt, 'm'), false);
  pending();
});

test('something worn that is not built keeps the drawn person, on the cards too', async () => {
  for (const [slot, cls] of [['core', 'made_up_core'], ['legs', 'made_up_legs'], ['helmet', 'made_up_helmet'], ['undersuit', 'made_up_suit']]) {
    pending(cls);
    const gear = { slots: { ...KIT.slots, [slot]: cls } };
    assert.equal(holdsBack(kitFromGear(gear, () => '')!, 'm'), true, slot);
    const s = source(['made_up_core', 'made_up_legs', 'made_up_helmet', 'made_up_suit']);
    assert.equal(await stillOf({ ...gear }, s.from, 'm', false), null);
    assert.equal(s.files(), 0);
  }
  pending();
});

test('a carried thing that arrives is added: the figure is never taken down and keeps its angle', async () => {
  const man = { items: {} as Record<string, unknown>, bodies: { m: { file: 'body' } } };
  const item = (slot: string) => ({ slot, m: {} });
  man.items.made_up_core = item('core');
  let letGo = () => {};
  let wait = Promise.resolve();
  const drawn: number[] = [];
  const fake = {
    man,
    shown: new Map(),
    up: new THREE.Group(),
    yaw: 2.5,
    file: async () => ({ poses: { stand: { bones: { RightArm: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] }, ports: {} } } }),
    pick: () => ({}),
    load: async () => (await wait, { h: {}, parts: [{ kind: 'solid', g: new THREE.BufferGeometry() }] }),
    place: () => new THREE.Matrix4(),
    draw: () => drawn.push(fake.up.children.length),
  };
  const show = async () => {
    const { list, pose } = outfit(fromKit(kitFromGear({ slots: { core: 'made_up_core', primary1: 'made_up_rifle' } }, () => '')!), man, (cls: string) => !!man.items[cls] && cls);
    await Figure.prototype.show.call(fake, list, 'm', pose);
  };
  await show();
  const before = fake.up.children.length;
  assert.ok(!fake.shown.has('gun2'));
  man.items.made_up_rifle = item('gun');
  wait = new Promise<void>((done) => (letGo = done));
  const next = show();
  await new Promise((done) => setImmediate(done));
  assert.equal(fake.up.children.length, before, 'the old figure stays while the gun is read');
  letGo();
  await next;
  assert.ok(fake.shown.has('gun2'));
  assert.deepEqual([drawn, fake.yaw], [[before, before + 1], 2.5]);
});

test('a long gun hangs on the back itself until the backpack is built, then on the backpack', async () => {
  const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z).toArray();
  const PACK = 'backpack_attach_1_override',
    GUN = 'wep_stocked_attach_2_override';
  const built = new Set(['made_up_rifle']);
  let broken = false;
  const ports: Record<string, number[]> = { [PACK]: at(0, -0.13, 1.44), [GUN]: at(-0.12, -0.13, 1.47) };
  const drawer = Object.assign(Object.create(Figure.prototype), {
    man: {
      bodies: { m: { file: 'body' } },
      items: { made_up_rifle: { files: { s: 'rifle' } }, made_up_pack: { files: { s: 'pack' } } },
    },
    shown: new Map(),
    up: new THREE.Group(),
    none: null,
    zones: null,
    real: null,
    draw() {},
    pick: (id: string) => (built.has(id) ? { file: id } : undefined),
    file: async () => ({ poses: { stand: { bones: { RightArm: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] }, ports } } }),
    load: async (entry: { file: string }) => {
      if (broken && entry.file === 'made_up_pack') throw new Error('made up');
      return { h: entry.file === 'made_up_pack' ? { loc: { [GUN]: at(0, -0.2, 0.05) } } : {}, parts: [] };
    },
  });
  const carried = [
    { key: 'gun2', id: 'made_up_rifle', port: GUN, loc: [] },
    { key: 'backpack', id: 'made_up_pack', port: PACK, loc: [] },
  ];
  const gun = async () => {
    await drawer.show(carried);
    const g = drawer.shown.get('gun2');
    return g && new THREE.Vector3().setFromMatrixPosition(g.matrix).toArray().map((v) => Math.round(v * 100) / 100);
  };
  assert.deepEqual(await gun(), [-0.12, -0.13, 1.47]);
  built.add('made_up_pack');
  assert.deepEqual(await gun(), [0, -0.33, 1.49]);
  // the pack's file cannot be had: back on the body's own point
  broken = true;
  assert.deepEqual(await gun(), [-0.12, -0.13, 1.47]);
  // no point for it anywhere: left out, not drawn at the feet
  delete ports[GUN];
  assert.equal(await gun(), undefined);
});
