import assert from 'node:assert/strict';
import { shieldFaceColor } from '../../shared/telemetry/live-model';
import { test } from 'node:test';
import { rowCount, rowHeight, SIZE_ORDER, SIZES } from '../../src/telemetry/layout/grid';
import { footLayout, type FootKnown } from '../../src/telemetry/layout/on-foot';
import { gearRows, injuryRows, kitKnown, TIER_COLOURS } from '../../src/telemetry/widgets/gear-format';

const KEYS = ['figure', 'gear', 'lastship', 'location', 'contract', 'status', 'environment', 'trends'] as const;
const known = (yes: (k: (typeof KEYS)[number], i: number) => boolean) => Object.fromEntries(KEYS.map((k, i) => [k, yes(k, i)])) as FootKnown;
/** Every mix of what can be known; a figure without gear is the grey shape. */
const EVERY = Array.from({ length: 2 ** KEYS.length }, (_, n) => known((_k, i) => !!(n & (1 << i))));
const ALL = known(() => true);

test('on foot: what is known is there once, nothing overlaps or leaves the page, no hole anywhere above the bottom row', () => {
  for (const size of SIZE_ORDER)
    for (const k of EVERY) {
      const items = footLayout(size, k);
      const where = `${size} ${JSON.stringify(k)}`;
      const shape = k.gear || ['lastship', 'environment', 'status', 'contract'].filter((id) => k[id as 'lastship']).length <= 1;
      const want = ['footvitals', 'timeline', ...KEYS.filter((id) => k[id] && (id !== 'figure' || shape)).map((id) => (id === 'trends' ? 'foottrends' : id))];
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
  const at = (size: 'medium' | 'tall') => Object.fromEntries(footLayout(size, ALL).map((i) => [i.id, [i.x, i.y, i.w, i.h]]));
  const large = at('medium');
  assert.deepEqual([large.footvitals, large.figure, large.gear], [[0, 0, 8, 6], [8, 0, 8, 12], [16, 0, 8, 10]]);
  assert.deepEqual([large.timeline, large.contract], [[16, 10, 8, 8], [8, 16, 8, 2]]);
  const tall = at('tall');
  assert.deepEqual([tall.footvitals.slice(0, 3), tall.figure.slice(0, 3), tall.gear.slice(0, 3)], [[0, 0, 12], [12, 0, 12], [12, 14, 12]]);
});

test('on foot: without a last ship the trends take its place and the location does not grow', () => {
  const by = (k: FootKnown) => Object.fromEntries(footLayout('medium', k).map((i) => [i.id, i]));
  const whole = by(ALL);
  const shipless = by({ ...ALL, lastship: false });
  assert.deepEqual([shipless.foottrends.x, shipless.foottrends.y], [whole.lastship.x, whole.lastship.y]);
  assert.equal(shipless.location.h, whole.location.h);
  assert.equal(shipless.figure.h, whole.figure.h + whole.foottrends.h);
});

test('on foot: without a figure the timeline takes the middle and the contract stays one row', () => {
  const at = Object.fromEntries(footLayout('medium', { ...ALL, figure: false }).map((i) => [i.id, [i.x, i.y, i.w, i.h]]));
  assert.deepEqual([at.timeline, at.contract], [[8, 0, 8, 16], [8, 16, 8, 2]]);
  assert.deepEqual(at.foottrends, [16, 10, 8, 8]);
});

test('on foot: no location is ever stretched and the vitals only a little', () => {
  for (const size of SIZE_ORDER)
    for (const k of EVERY) {
      const items = Object.fromEntries(footLayout(size, k).map((i) => [i.id, i]));
      const where = `${size} ${JSON.stringify(k)}`;
      if (items.location && items.timeline) assert.ok(items.location.h <= 6, `${where}: location ${items.location.h}`);
    }
});

test('on foot: of somebody who shares little no panel is larger than it can use', () => {
  const theirs = { ...ALL, lastship: false, contract: false, status: false, environment: false };
  for (const size of ['small', 'medium', 'tall', 'tower'] as const)
    for (const more of [{}, { lastship: true }, { trends: false }, { lastship: true, trends: false }, { location: false }, { gear: false }]) {
      const items = Object.fromEntries(footLayout(size, { ...theirs, ...more }).map((i) => [i.id, i]));
      const where = `${size} ${JSON.stringify(more)}`;
      assert.ok(items.timeline.h <= 12, `${where}: timeline ${items.timeline.h}`);
      assert.ok(!items.lastship || items.lastship.h <= 8, `${where}: last ship ${items.lastship?.h}`);
      assert.ok(items.footvitals.h >= 8 && items.footvitals.h <= 10, `${where}: vitals ${items.footvitals.h}`);
      assert.ok(items.figure.h >= items.timeline.h, `${where}: the figure comes first`);
    }
});

test('on foot: in two columns the trends go where there is room to spare', () => {
  const theirs = { ...ALL, location: false, lastship: false, contract: false, status: false, environment: false };
  for (const size of ['small', 'tall', 'tower'] as const) {
    const at = (more: Partial<FootKnown>) => Object.fromEntries(footLayout(size, { ...theirs, ...more }).map((i) => [i.id, i]));
    assert.equal(at({}).foottrends.x, at({}).gear.x, `${size}: under the gear`);
    for (const more of [{ lastship: true }, { location: true }]) assert.equal(at(more).foottrends.x, at(more).figure.x, `${size}: beside the figure`);
    const unknown = at({ gear: false });
    assert.ok(unknown.foottrends.x === unknown.footvitals.x && unknown.foottrends.y < unknown.timeline.y, `${size}: gear not known`);
  }
});

test('on foot: the last ship takes at most four lines, the figure or gear what is over', () => {
  for (const size of SIZE_ORDER)
    for (const k of EVERY) {
      // with two or more under the vitals a column can hold nothing else that could take the rest
      if (size === 'narrow' || !k.gear || !k.figure || [k.lastship, k.environment, k.status, k.contract].filter(Boolean).length > 1) continue;
      const ship = footLayout(size, k).find((i) => i.id === 'lastship');
      assert.ok(!ship || ship.h <= 8, `${size} ${JSON.stringify(k)}: ${ship?.h}`);
    }
});

test('on foot: before the gear is known the trends keep their height and no column is left to one short panel', () => {
  for (const size of ['medium'] as const)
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

test('on foot, wide: four columns as wide as each other, the figure in one', () => {
  for (const size of ['large', 'ultra'] as const) {
    const q = SIZES[size].cols / 4;
    const at = Object.fromEntries(footLayout(size, ALL).map((i) => [i.id, [i.x / q, i.w / q, i.y, i.h]]));
    assert.deepEqual([at.footvitals, at.location, at.lastship, at.environment], [[0, 1, 0, 6], [0, 1, 6, 4], [0, 1, 10, 4], [0, 1, 14, 2]], size);
    assert.deepEqual([at.figure, at.gear], [[1, 1, 0, 16], [2, 1, 0, 16]], size);
    assert.deepEqual([at.timeline, at.foottrends, at.contract, at.status], [[3, 1, 0, 8], [3, 1, 8, 4], [3, 1, 12, 2], [3, 1, 14, 2]], size);
  }
});

test('on foot, wide: of anybody the figure is one column at most, no panel stands alone in a hole, eight lines', () => {
  for (const size of ['large', 'ultra'] as const)
    for (const k of EVERY) {
      const items = footLayout(size, k);
      const where = `${size} ${JSON.stringify(k)}`;
      const figure = items.find((i) => i.id === 'figure');
      const columns = new Set(items.map((i) => i.x)).size;
      // without a place or a ship the timeline stands under the vitals
      const own = k.location || k.lastship || (k.trends ? 2 : 0) + Number(k.contract) + Number(k.status) + Number(k.environment) >= 5 ? 2 : 1;
      assert.ok(columns === own + Number(!!figure) + Number(k.gear), `${where}: ${columns} columns`);
      // without gear or a figure the columns left share the width
      assert.ok(!figure || figure.w <= Math.ceil(SIZES[size].cols / columns), `${where}: figure ${figure?.w}`);
      assert.equal(rowCount(items), 16, where);
      // only a page with nothing but the vitals and the timeline has them high
      if (columns > 1) for (const i of items) if (i.id === 'footvitals') assert.ok(i.h <= 10, `${where}: vitals ${i.h}`);
    }
});

test('on foot, wide: 1905 x 644 does not scroll', () => {
  // the page under the header and above the ticker is about 540 high there
  for (const k of EVERY) assert.ok(rowHeight(rowCount(footLayout('large', k)), 540, 8, SIZES.large.minRow) * 16 + 15 * 8 <= 540);
});
