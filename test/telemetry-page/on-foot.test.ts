import assert from 'node:assert/strict';
import { shieldFaceColor } from '../../shared/telemetry/live-model';
import { test } from 'node:test';
import { rowCount, rowHeight, SIZES, type SizeClass } from '../../src/telemetry/layout/grid';
import { fitsRoom, footFit, footLayout, LARGE, USES, type FootKnown } from '../../src/telemetry/layout/on-foot';
import { gearFit, gearHeight, gearRows, injuryRows, kitKnown, TIER_COLOURS } from '../../src/telemetry/widgets/gear-format';

const KEYS = ['figure', 'gear', 'lastship', 'location', 'contract', 'status', 'environment', 'trends'] as const;
const known = (yes: (k: (typeof KEYS)[number], i: number) => boolean) => Object.fromEntries(KEYS.map((k, i) => [k, yes(k, i)])) as FootKnown;
/** Every mix of what can be known; a figure without gear is the grey shape. */
const EVERY = Array.from({ length: 2 ** KEYS.length }, (_, n) => known((_k, i) => !!(n & (1 << i))));
const ALL = known(() => true);
/** The classes that still have line layouts: every wider window is fitted. */
const LINES: SizeClass[] = ['narrow', 'small', 'tall', 'tower'];

test('on foot: what is known is there once, nothing overlaps or leaves the page, no hole anywhere above the bottom row', () => {
  for (const size of LINES)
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

test('on foot: no location is ever stretched and the vitals only a little', () => {
  for (const size of LINES)
    for (const k of EVERY) {
      const items = Object.fromEntries(footLayout(size, k).map((i) => [i.id, i]));
      const where = `${size} ${JSON.stringify(k)}`;
      if (items.location && items.timeline) assert.ok(items.location.h <= 6, `${where}: location ${items.location.h}`);
    }
});

test('on foot: of somebody who shares little no panel is larger than it can use', () => {
  const theirs = { ...ALL, lastship: false, contract: false, status: false, environment: false };
  for (const size of ['small', 'tall', 'tower'] as const)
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
  for (const size of LINES)
    for (const k of EVERY) {
      // with two or more under the vitals a column can hold nothing else that could take the rest
      if (size === 'narrow' || !k.gear || !k.figure || [k.lastship, k.environment, k.status, k.contract].filter(Boolean).length > 1) continue;
      const ship = footLayout(size, k).find((i) => i.id === 'lastship');
      assert.ok(!ship || ship.h <= 8, `${size} ${JSON.stringify(k)}: ${ship?.h}`);
    }
});

/**
 * What Surroundings and Status need at the least: header, borders and one line of cells (label beside value in the
 * lowest rows). Every size class at its lowest rows, and the four window sizes (height of the grid).
 */
test('on foot: every panel is at least as high as it needs, with and without gear and surroundings', () => {
  const NEEDS: Record<string, number> = { footvitals: 90, environment: 52, status: 52, location: 52, contract: 52, lastship: 52, timeline: 52, foottrends: 52, gear: 52, figure: 52 };
  const windows = [['small', 485], ['small', 1065]] as const;
  for (const [size, height] of [...LINES.map((s) => [s, 0] as const), ...windows])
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
  assert.deepEqual([where.primary1, where.sidearm, where.gadget, where.legs], ['Lost', 'Hip', '', '']);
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

test('gear list: the largest form that fits, and nothing needs a scrollbar', () => {
  const shape = { weapons: ['plain', 'long', 'long', 'short', 'plain'] as Array<'long' | 'short' | 'plain'>, worn: 6, injuries: 0 };
  assert.equal(gearFit(shape, 0, 400).form, 1);
  assert.equal(gearFit(shape, 800, 400).form, 1);
  assert.equal(gearFit(shape, 300, 400).form, 2);
  assert.equal(gearFit(shape, 160, 400).form, 3);
  for (const injuries of [0, 2])
    for (const width of [260, 320, 460])
      for (let h = 30; h <= 700; h += 5) {
        const { form, weapons } = gearFit({ ...shape, injuries }, h, width);
        const height = weapons === shape.weapons.length ? gearHeight({ ...shape, injuries }, form, width) : gearHeight({ ...shape, injuries, weapons: shape.weapons.slice(0, weapons) }, 3, width) + 23;
        assert.ok(height <= h || weapons === 0, `${injuries} ${width}x${h}: form ${form}, ${weapons} weapons, ${height}`);
      }
  // back to a larger form only with 12 px to spare
  const two = gearHeight(shape, 1, 400);
  assert.deepEqual([gearFit(shape, two + 5, 400, 2).form, gearFit(shape, two + 12, 400, 2).form, gearFit(shape, two, 400, 1).form], [2, 1, 1]);
});

/** What each panel is whole with at the least, px. */
const LEAST: Record<string, number> = { footvitals: 156, location: 100, lastship: 150, environment: 80, status: 80, foottrends: 100, contract: 80, timeline: 140, gear: 0, figure: 0 };
const boxes = (w: number, h: number, k: FootKnown) => footFit({ w, h }, k);
const byId = (w: number, h: number, k: FootKnown) => Object.fromEntries(boxes(w, h, k).items.map((i) => [i.id, i]));

test('on foot, fitted: which windows never scroll', () => {
  assert.ok(fitsRoom('large', { w: 1825, h: 540 }) && fitsRoom('small', { w: 990, h: 1065 }) && fitsRoom('small', { w: 800, h: 500 }));
  assert.ok(!fitsRoom('small', { w: 800, h: 700 }) && !fitsRoom('tall', { w: 1000, h: 1300 }) && !fitsRoom('narrow', { w: 500, h: 300 }));
});

test('on foot, fitted: every column is filled to the last pixel, the figure whole and one column wide', () => {
  for (const width of [640, 960, 1100, 1276, 1480, 1700, 1825, 2600])
    for (let height = 240; height <= 1400; height += 20)
      for (const k of EVERY) {
        if (width >= LARGE.w && height >= LARGE.h) continue;
        const { items, cols } = boxes(width, height, k);
        const where = `${width}x${height} ${JSON.stringify(k)}`;
        assert.equal(new Set(items.map((i) => i.id)).size, items.length, `${where}: once each`);
        assert.ok(cols <= (width >= 1480 ? 4 : 3), `${where}: ${cols} columns`);
        for (let x = 0; x < cols; x++) {
          let y = 0;
          for (const i of items.filter((i) => i.x === x)) {
            assert.equal(i.y, y, `${where}/${i.id}: no hole, no overlap`);
            assert.equal(i.w, 1);
            assert.ok(i.h >= LEAST[i.id], `${where}/${i.id}: ${i.h} px`);
            y += i.h + 8;
          }
          assert.equal(y - 8, height, `${where}: column ${x} ends with the page`);
        }
        const figure = items.find((i) => i.id === 'figure');
        assert.equal(!!figure, k.figure, where);
        if (figure) assert.ok(figure.y === 0 && figure.h === height, `${where}: the figure has its column to itself`);
        assert.equal(items.some((i) => i.id === 'gear'), k.gear, where);
      }
});

test('on foot, fitted: the steps of a wide window', () => {
  const ids = (h: number, k: FootKnown = ALL) => boxes(1825, h, k).items.map((i) => `${i.x}:${i.id}`);
  assert.deepEqual(ids(440), ['0:footvitals', '0:location', '1:figure', '2:gear', '3:timeline']);
  // Nathan's window: an empty contract and the status are not there
  assert.deepEqual(ids(567, { ...ALL, contractEmpty: true }), ['0:footvitals', '0:location', '0:lastship', '0:environment', '1:figure', '2:gear', '3:timeline', '3:foottrends']);
  assert.deepEqual(ids(800, { ...ALL, contractEmpty: true }), ['0:footvitals', '0:location', '0:lastship', '0:environment', '0:status', '1:figure', '2:gear', '3:timeline', '3:foottrends', '3:contract']);
  const at = byId(1825, 567, { ...ALL, contractEmpty: true });
  // design-lead's measures for it
  assert.deepEqual([at.footvitals.h, at.location.h, at.lastship.h, at.environment.h, at.timeline.h, at.foottrends.h], [200, 100, 163, 80, 459, 100]);
});

test('on foot, fitted: three columns take back what fits, in order of importance', () => {
  const at = (h: number) => boxes(1100, h, ALL).items.map((i) => `${i.x}:${i.id}`);
  assert.deepEqual(at(400), ['0:footvitals', '0:location', '1:figure', '2:gear']);
  assert.deepEqual(at(500), ['0:footvitals', '0:location', '0:lastship', '1:figure', '2:gear']);
  assert.deepEqual(at(560), ['0:footvitals', '0:location', '0:lastship', '0:environment', '1:figure', '2:gear', '2:timeline']);
  assert.deepEqual(at(1100), ['0:footvitals', '0:location', '0:lastship', '0:environment', '0:foottrends', '1:figure', '2:gear', '2:timeline', '2:contract', '2:status']);
});

test('on foot, fitted: a higher window never takes a panel away', () => {
  for (const width of [960, 1276, 1480, 1825])
    for (const k of EVERY) {
      let before: string[] = [];
      for (let height = 300; height <= 1200; height += 4) {
        const now = boxes(width, height, k).items.map((i) => i.id);
        // the one exception: with neither place nor ship the list moves under the vitals
        for (const id of before) assert.ok(now.includes(id), `${width}x${height} ${JSON.stringify(k)}: ${id} left`);
        before = now;
      }
    }
});

test('on foot, fitted: without a place or a ship no column stands half empty', () => {
  const theirs = { ...ALL, location: false, lastship: false, contract: false, status: false, environment: false };
  const { items, cols } = boxes(1825, 800, theirs);
  assert.equal(cols, 3);
  assert.deepEqual(items.filter((i) => i.x === 0).map((i) => i.id), ['footvitals', 'timeline', 'foottrends']);
  assert.equal(boxes(1825, 800, { ...theirs, gear: false, figure: false }).cols, 1);
});

/** Sizes of the large page: the switch itself, the user's window, 1.2 times zoomed monitors, ultrawide. */
const ROOMS = [[1480, 860], [1700, 960], [1910, 1226], [2040, 1050], [2400, 1000], [2776, 1050], [2000, 1600]] as const;

test('on foot, large: from this width and height on, columns of their own widths', () => {
  assert.equal(boxes(LARGE.w - 1, 1200, ALL).widths, undefined);
  assert.equal(boxes(1900, LARGE.h - 1, ALL).widths, undefined);
  assert.equal(boxes(LARGE.w, LARGE.h, ALL).widths?.length, 3);
});

test('on foot, large: a window keeps its arrangement without a signal and with somebody down', () => {
  // the same window: the events line gone, or the Down banner there as well
  for (const [taken, more] of [[0, 36], [36, 0], [88, -52]]) {
    assert.equal(boxes(1600, LARGE.h + more, { ...ALL, taken }).widths?.length, 3, `${taken}`);
    assert.equal(boxes(1600, LARGE.h + more - 1, { ...ALL, taken }).widths, undefined, `${taken}`);
  }
});

test('on foot, large: no panel above what it can use, figure, gear and timeline take the rest, no column half empty', () => {
  for (const [w, h] of ROOMS)
    for (const k of EVERY) {
      const { items, cols, widths } = boxes(w, h, k);
      const where = `${w}x${h} ${JSON.stringify(k)}`;
      assert.equal(widths!.length, cols, where);
      assert.equal(widths!.reduce((a, b) => a + b, 0) + 8 * (cols - 1), w, `${where}: widths`);
      assert.equal(new Set(items.map((i) => i.id)).size, items.length, `${where}: once each`);
      const want = ['footvitals', 'timeline', ...KEYS.filter((id) => k[id]).map((id) => (id === 'trends' ? 'foottrends' : id))];
      assert.deepEqual(items.map((i) => i.id).sort(), want.sort(), `${where}: every panel`);
      for (let x = 0; x < cols; x++) {
        const column = items.filter((i) => i.x === x);
        let y = 0;
        for (const i of column) {
          assert.equal(i.y, y, `${where}/${i.id}: no hole`);
          assert.ok(i.h >= LEAST[i.id], `${where}/${i.id}: ${i.h} px`);
          assert.ok(i.h <= (USES[i.id] ?? Infinity), `${where}/${i.id}: ${i.h} px is more than it can use`);
          y += i.h + 8;
        }
        const filled = column.some((i) => ['figure', 'gear', 'timeline'].includes(i.id));
        if (filled) assert.equal(y - 8, h, `${where}: column ${x} ends with the page`);
        // your own page before any gear was ever named has nothing beside the small panels
        else assert.ok(y - 8 <= h && (!k.figure || y - 8 >= h / 2), `${where}: column ${x} ${y - 8}`);
      }
    }
});

test('on foot, large: small panels and timeline, the figure, gear with trends and contract', () => {
  const ids = (w: number, h: number, k: FootKnown) => boxes(w, h, k).items.map((i) => `${i.x}:${i.id}`);
  assert.deepEqual(ids(1910, 1226, ALL), ['0:footvitals', '0:location', '0:lastship', '0:environment', '0:status', '0:timeline', '1:figure', '2:gear', '2:foottrends', '2:contract']);
  // no signal: no surroundings and no ship, everything else where it was
  assert.deepEqual(ids(1910, 1226, { ...ALL, lastship: false, environment: false, contractEmpty: true }), ['0:footvitals', '0:location', '0:status', '0:timeline', '1:figure', '2:gear', '2:foottrends', '2:contract']);
  // somebody who shares next to nothing
  const little = { ...ALL, location: false, lastship: false, contract: false, status: false, environment: false };
  assert.deepEqual(ids(1910, 1226, little), ['0:footvitals', '0:timeline', '1:figure', '2:gear', '2:foottrends']);
  assert.deepEqual(ids(1910, 1226, { ...little, gear: false }), ['0:footvitals', '0:timeline', '0:foottrends', '1:figure']);
  assert.deepEqual(ids(2776, 1050, ALL), ['0:footvitals', '0:location', '0:lastship', '0:environment', '0:status', '0:foottrends', '1:figure', '2:gear', '3:timeline', '3:contract']);
});

test('on foot, large: the figure has a column little wider than itself, text columns stay readable', () => {
  for (const [w, h] of ROOMS) {
    const [left, figure, ...rest] = boxes(w, h, ALL).widths!;
    // about the figure's own width: at most a fifth of the column is air beside it (as far as the head allows)
    const drawn = Math.min(h - 31, 1100) * 0.432;
    assert.ok(figure >= 430 && figure <= Math.max(430, drawn + 61), `${w}x${h}: figure ${figure}`);
    assert.ok(left >= 380 && left <= 600, `${w}x${h}: left ${left}`);
    assert.ok(rest[0] >= 480, `${w}x${h}: gear ${rest[0]}`);
  }
});

test('on foot, large: the figure stops growing, and under a very high page the trends take what is left', () => {
  const at = (h: number, zoom?: number) => footFit({ w: 2000, h }, { ...ALL, zoom });
  assert.deepEqual([at(1000).figure, at(1600).figure, at(1100, 1.2).figure], [969, 1100, 917]);
  const column = (h: number) => at(h).items.filter((i) => i.x === 1).map((i) => i.id);
  assert.deepEqual([column(1200), column(1400)], [['figure'], ['figure', 'foottrends']]);
  // the column is the same whatever is worn or held, and no wider on a very wide window
  assert.equal(at(1200).widths![1], footFit({ w: 3400, h: 1200 }, ALL).widths![1]);
});

test('gear list, large: big rows when the page is large and the box holds them', () => {
  const shape = { weapons: ['plain', 'long', 'long', 'short', 'plain'] as Array<'long' | 'short' | 'plain'>, worn: 6, injuries: 0 };
  assert.equal(gearFit(shape, 900, 780, 1, true).form, 0);
  assert.equal(gearFit(shape, 900, 780).form, 1);
  assert.equal(gearFit(shape, 400, 780, 1, true).form, 1);
  assert.equal(gearFit(shape, 900, 400, 1, true).form, 1);
  // the lowest large page: a gear box of about 600 by 530
  assert.equal(gearFit({ ...shape, injuries: 2 }, 600, 529, 1, true).form, 0);
});

test('gear list: what the hand holds reads "Nothing" before the log says anything', () => {
  const rows = gearRows({ slots: {}, helmetAt: 'head', handFrom: null, lost: false, fullAt: null });
  assert.deepEqual([rows[0].name, rows[0].state, rows[1].name], ['Nothing', 'unknown', '—']);
});
