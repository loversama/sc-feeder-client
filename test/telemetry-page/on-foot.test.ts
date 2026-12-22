import assert from 'node:assert/strict';
import { shieldFaceColor } from '../../shared/telemetry/live-model';
import { test } from 'node:test';
import { rowCount, SIZE_ORDER, SIZES } from '../../src/telemetry/layout/grid';
import { footLayout, type FootKnown } from '../../src/telemetry/layout/on-foot';
import { gearRows, injuryRows, kitKnown, TIER_COLOURS } from '../../src/telemetry/widgets/gear-format';

const BOOLS = [true, false];
const EVERY: FootKnown[] = BOOLS.flatMap((vitals) =>
  BOOLS.flatMap((location) => BOOLS.flatMap((contract) => BOOLS.flatMap((events) => BOOLS.map((figure) => ({ vitals, location, contract, events, figure }))))),
);

test('on foot: what is known is there once, nothing overlaps or leaves the page, no row is empty', () => {
  for (const size of SIZE_ORDER)
    for (const known of EVERY) {
      const items = footLayout(size, known);
      const want = ['gear', ...Object.entries(known).filter(([id, yes]) => yes && id !== 'events').map(([id]) => (id === 'vitals' ? 'footvitals' : id))];
      if (!known.contract && known.events) want.push('timeline');
      assert.deepEqual(items.map((i) => i.id).sort(), want.sort(), `${size} ${JSON.stringify(known)}`);
      const cells = new Set<string>();
      for (const i of items) {
        assert.ok(i.x >= 0 && i.x + i.w <= SIZES[size].cols, `${size}/${i.id} fits`);
        for (let x = i.x; x < i.x + i.w; x++)
          for (let y = i.y; y < i.y + i.h; y++) {
            assert.ok(!cells.has(`${x},${y}`), `${size} overlap`);
            cells.add(`${x},${y}`);
          }
      }
      for (let y = 0; y < rowCount(items); y++) assert.ok(items.some((i) => y >= i.y && y < i.y + i.h), `${size} empty row ${y}`);
    }
});

test('on foot: an unknown place and contract end the column after the vitals, without stretching them', () => {
  const at = (known: Partial<FootKnown>) => footLayout('medium', { vitals: true, location: true, contract: true, events: false, figure: true, ...known });
  const vitals = (items: ReturnType<typeof at>) => items.find((i) => i.id === 'footvitals')!;
  assert.equal(vitals(at({})).h, vitals(at({ location: false, contract: false })).h);
});

test('on foot: without telemetry the figure takes the free room; without models the list takes the figure’s', () => {
  const none = footLayout('medium', { vitals: false, location: false, contract: false, events: false, figure: true });
  assert.equal(none.find((i) => i.id === 'figure')!.x, 0);
  // no models: the list is not spread over the page, the panels beside it take the room
  const bare = footLayout('medium', { vitals: false, location: false, contract: false, events: false, figure: false })[0];
  assert.ok(bare.w <= SIZES.medium.cols / 2 && bare.x > 0, `${bare.x} ${bare.w}`);
  const some = footLayout('medium', { vitals: true, location: true, contract: true, events: true, figure: false });
  assert.ok(some.find((i) => i.id === 'gear')!.w <= SIZES.medium.cols / 2);
  const vitals = some.find((i) => i.id === 'footvitals')!;
  assert.equal(vitals.x + vitals.w, some.find((i) => i.id === 'gear')!.x);
});

test('on foot, narrow: figure first, then vitals, then the list, then where you are', () => {
  const order = footLayout('narrow', { vitals: true, location: true, contract: true, events: true, figure: true }).sort((a, b) => a.y - b.y).map((i) => i.id);
  assert.deepEqual(order, ['figure', 'footvitals', 'gear', 'location', 'contract']);
});

test('gear list: unknown is not empty, a lost piece says so, and a helmet says where it is', () => {
  const kit = { slots: { helmet: { cls: 'made_up_helmet', name: 'Helmet', lost: false }, core: { cls: 'c', name: 'Core', lost: true }, arms: null }, helmetAt: 'belt' as const, handFrom: null, lost: true, fullAt: null };
  const rows = Object.fromEntries(gearRows(kit).map((r) => [r.slot, [r.name, r.note, r.state]]));
  assert.deepEqual(rows.helmet, ['Helmet', 'On belt', 'worn']);
  assert.deepEqual(rows.core, ['Core', 'Lost', 'lost']);
  assert.deepEqual(rows.arms, ['Empty', '', 'empty']);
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

test('on foot: the ship you left stands under the location, only when there is one', () => {
  const known = { vitals: true, location: true, contract: true, events: true, figure: true };
  for (const size of ['narrow', 'small', 'medium', 'large', 'ultra', 'tall', 'tower'] as const) {
    assert.equal(footLayout(size, known).some((i) => i.id === 'lastship'), false, size);
    const items = footLayout(size, { ...known, lastship: true });
    const ship = items.find((i) => i.id === 'lastship')!;
    assert.ok(ship, size);
    // nothing lies on top of anything else
    for (const a of items) for (const b of items) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${size}: ${a.id} over ${b.id}`);
  }
});

test('on foot: no hole above a panel when the place is not known', () => {
  const known = { vitals: true, location: false, contract: false, events: true, figure: true, lastship: true };
  for (const size of ['small', 'medium', 'large', 'ultra'] as const) {
    const items = footLayout(size, known);
    const vitals = items.find((i) => i.id === 'footvitals')!;
    assert.equal(vitals.y + vitals.h, items.find((i) => i.id === 'lastship')!.y, size);
  }
  for (const size of ['tall', 'tower'] as const) {
    const items = footLayout(size, known);
    const vitals = items.find((i) => i.id === 'footvitals')!;
    const timeline = items.find((i) => i.id === 'timeline')!;
    assert.deepEqual([timeline.y, timeline.h], [vitals.y, vitals.h], `${size}: level with the vitals`);
    const alone = footLayout(size, { ...known, events: false }).find((i) => i.id === 'footvitals')!;
    assert.equal(alone.w, SIZES[size].cols, `${size}: nothing beside them`);
  }
});

test('injuries wear the shield colours, on the figure as in the list', () => {
  assert.deepEqual([TIER_COLOURS[3], TIER_COLOURS[2], TIER_COLOURS[1]], [shieldFaceColor(50), shieldFaceColor(30), shieldFaceColor(0)]);
  assert.equal(new Set(Object.values(TIER_COLOURS)).size, 3);
});
