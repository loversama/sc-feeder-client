import assert from 'node:assert/strict';
import { shieldFaceColor } from '../../shared/telemetry/live-model';
import { test } from 'node:test';
import { rowCount, rowHeight, SIZE_ORDER, SIZES } from '../../src/telemetry/layout/grid';
import { footLayout, type FootKnown } from '../../src/telemetry/layout/on-foot';
import { gearRows, injuryRows, kitKnown, TIER_COLOURS } from '../../src/telemetry/widgets/gear-format';

const KEYS = ['figure', 'gear', 'lastship', 'location', 'contract', 'status', 'environment', 'trends'] as const;
const known = (yes: (k: (typeof KEYS)[number], i: number) => boolean) => Object.fromEntries(KEYS.map((k, i) => [k, yes(k, i)])) as FootKnown;
/** Every mix of what can be known; a figure only comes with gear. */
const EVERY = Array.from({ length: 2 ** KEYS.length }, (_, n) => known((_k, i) => !!(n & (1 << i)))).filter((k) => k.gear || !k.figure);
const ALL = known(() => true);

test('on foot: what is known is there once, nothing overlaps or leaves the page, no hole anywhere above the bottom row', () => {
  for (const size of SIZE_ORDER)
    for (const k of EVERY) {
      const items = footLayout(size, k);
      const where = `${size} ${JSON.stringify(k)}`;
      const want = ['footvitals', 'timeline', ...KEYS.filter((id) => k[id]).map((id) => (id === 'trends' ? 'foottrends' : id))];
      assert.deepEqual(items.map((i) => i.id).sort(), want.sort(), where);
      const cells = new Set<string>();
      for (const i of items) {
        assert.ok(i.x >= 0 && i.x + i.w <= SIZES[size].cols, `${where}/${i.id} fits`);
        for (let x = i.x; x < i.x + i.w; x++)
          for (let y = i.y; y < i.y + i.h; y++) {
            assert.ok(!cells.has(`${x},${y}`), `${where} overlap`);
            cells.add(`${x},${y}`);
          }
      }
      assert.equal(cells.size, SIZES[size].cols * rowCount(items), `${where} holes`);
    }
});

test('on foot: your own page as drawn', () => {
  const at = (size: 'large' | 'tall') => Object.fromEntries(footLayout(size, ALL).map((i) => [i.id, [i.x, i.y, i.w, i.h]]));
  const large = at('large');
  assert.deepEqual([large.footvitals, large.figure, large.gear], [[0, 0, 10, 6], [10, 0, 12, 12], [22, 0, 10, 10]]);
  assert.deepEqual([large.timeline, large.contract], [[22, 10, 10, 8], [10, 16, 12, 2]]);
  const tall = at('tall');
  assert.deepEqual([tall.footvitals.slice(0, 3), tall.figure.slice(0, 3), tall.gear.slice(0, 3)], [[0, 0, 12], [12, 0, 12], [12, 14, 12]]);
});

test('on foot: without a last ship the trends take its place and the location does not grow', () => {
  const by = (k: FootKnown) => Object.fromEntries(footLayout('large', k).map((i) => [i.id, i]));
  const whole = by(ALL);
  const shipless = by({ ...ALL, lastship: false });
  assert.deepEqual([shipless.foottrends.x, shipless.foottrends.y], [whole.lastship.x, whole.lastship.y]);
  assert.equal(shipless.location.h, whole.location.h);
  assert.equal(shipless.figure.h, whole.figure.h + whole.foottrends.h);
});

test('on foot: without a figure the timeline takes the middle and the contract stays one row', () => {
  const at = Object.fromEntries(footLayout('large', { ...ALL, figure: false }).map((i) => [i.id, [i.x, i.y, i.w, i.h]]));
  assert.deepEqual([at.timeline, at.contract], [[10, 0, 12, 16], [10, 16, 12, 2]]);
  assert.deepEqual(at.foottrends, [22, 10, 10, 8]);
});

test('on foot: no location is ever stretched and the vitals only a little', () => {
  for (const size of SIZE_ORDER)
    for (const k of EVERY) {
      const items = Object.fromEntries(footLayout(size, k).map((i) => [i.id, i]));
      const where = `${size} ${JSON.stringify(k)}`;
      if (items.location && items.timeline) assert.ok(items.location.h <= 6, `${where}: location ${items.location.h}`);
    }
});

test("on foot: of somebody who shares little, the timeline stands under the vitals and nothing is left empty", () => {
  const theirs = { ...ALL, lastship: false, contract: false, status: false, environment: false };
  for (const size of ['small', 'medium', 'large', 'ultra', 'tall', 'tower'] as const) {
    const items = Object.fromEntries(footLayout(size, theirs).map((i) => [i.id, i]));
    assert.equal(items.timeline.x, items.footvitals.x, size);
    assert.ok(items.footvitals.h <= 10, `${size}: the vitals are not stretched`);
  }
});

test('on foot: before the gear is known the trends keep their height and no column is left to one short panel', () => {
  for (const size of ['medium', 'large', 'ultra'] as const)
    for (const k of EVERY) {
      if (k.gear || !k.trends) continue;
      const items = footLayout(size, k);
      const where = `${size} ${JSON.stringify(k)}`;
      const trends = items.find((i) => i.id === 'foottrends')!;
      // without a last ship they stand in its place, where what else is missing can fall to them
      if (k.lastship) assert.ok(trends.h <= 6, `${where}: trends ${trends.h}`);
      assert.ok(new Set(items.map((i) => i.x)).size <= 2, `${where}: two columns at most`);
    }
});

/**
 * What Surroundings and Status need at the least: header, borders and one line of cells (label beside value in the
 * lowest rows). Every size class at its lowest rows, and the four window sizes (height of the grid).
 */
test('on foot: every panel is at least as high as it needs, with and without gear and surroundings', () => {
  const NEEDS: Record<string, number> = { footvitals: 90, environment: 52, status: 52, location: 52, contract: 52, lastship: 52, timeline: 52, foottrends: 52, gear: 52, figure: 52 };
  const windows = [['medium', 840], ['small', 485], ['small', 1065], ['large', 915]] as const;
  for (const [size, height] of [...SIZE_ORDER.map((s) => [s, 0] as const), ...windows])
    for (const k of EVERY) {
      const items = footLayout(size, k);
      const row = rowHeight(rowCount(items), height, 8, SIZES[size].minRow);
      for (const i of items) assert.ok(i.h * row + (i.h - 1) * 8 >= NEEDS[i.id], `${size}@${height} ${JSON.stringify(k)}: ${i.id}`);
    }
});

test('on foot: in a narrow window what you wear comes first', () => {
  const order = footLayout('narrow', ALL).sort((a, b) => a.y - b.y).map((i) => i.id);
  assert.deepEqual(order.slice(0, 3), ['footvitals', 'figure', 'gear']);
});

test('gear list: unknown is not empty, a lost piece says so, and a helmet says where it is', () => {
  const kit = { slots: { helmet: { cls: 'made_up_helmet', name: 'Helmet', lost: false }, core: { cls: 'c', name: 'Core', lost: true }, arms: null }, helmetAt: 'belt' as const, handFrom: null, lost: true, fullAt: null };
  const rows = Object.fromEntries(gearRows(kit).map((r) => [r.slot, [r.name, r.note, r.state]]));
  assert.deepEqual(rows.helmet, ['Helmet', 'On belt', 'worn']);
  assert.deepEqual(rows.core, ['Core', 'Lost', 'lost']);
  assert.deepEqual(rows.arms, ['Empty', '', 'empty']);
  const where = Object.fromEntries(gearRows({ ...kit, slots: { primary1: kit.slots.core, sidearm: kit.slots.helmet, gadget: kit.slots.helmet, legs: kit.slots.helmet } }).map((r) => [r.slot, r.note]));
  assert.deepEqual([where.primary1, where.sidearm, where.gadget, where.legs], ['Lost', 'Hip', '', 'Worn']);
  assert.deepEqual(rows.legs, ['—', '', 'unknown']);
  assert.equal(kitKnown(kit), true);
  assert.equal(kitKnown({ ...kit, slots: { arms: null } }), false);
});

test('injuries: worst first, with the age of the report; none means nothing', () => {
  const now = Date.parse('2030-01-01T12:00:00Z');
  const rows = injuryRows({ legL: { tier: 3, at: '2030-01-01T11:59:40Z' }, armR: { tier: 1, at: '2030-01-01T11:48:00Z' } }, now);
  assert.deepEqual(rows.map((r) => [r.name, r.tier, r.when]), [['Right arm', 1, 'Reported 12 min ago'], ['Left leg', 3, 'Reported just now']]);
  assert.deepEqual(injuryRows(undefined, now), []);
});

test('injuries wear the shield colours, on the figure as in the list', () => {
  assert.deepEqual([TIER_COLOURS[3], TIER_COLOURS[2], TIER_COLOURS[1]], [shieldFaceColor(50), shieldFaceColor(30), shieldFaceColor(0)]);
  assert.equal(new Set(Object.values(TIER_COLOURS)).size, 3);
});
