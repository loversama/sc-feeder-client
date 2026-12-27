import test from 'node:test';
import assert from 'node:assert/strict';
import { lastShipFromBoard } from '../../shared/telemetry/last-ship';
import { liveGear } from '../../shared/telemetry/live-gear';
import { counts, gunName, gunsOf, inC, itemOf, shown, sorted, withoutSelf } from '../../src/telemetry/overview/rules';
import { autoSize, noSeats, places, rowCount, settle, storedSize, takenAway, wallOf } from '../../src/telemetry/people/rules';
import type { Tile } from '../../src/telemetry/cams/rules/tiles';

const mate = (name: string, state = 'ok', health: number | null = 100, bpm = 70) => ({ row: { id: name, name, health, status: 'On foot' }, person: { id: name, name, state, bpm } }) as any;
const foot = (name: string, ...a: any[]): Tile => ({ id: name, state: a[0] ?? 'ok', mates: [mate(name, ...(a as []))], ship: null });
const ship = (id: string, ...names: string[]): Tile => ({ id, state: 'ok', mates: names.map((n) => mate(n)), ship: { name: id, landed: false } as any });

test('counts are people; a ship names whose trouble is worst', () => {
  const items = [foot('ann'), ship('Carrack', 'bo', 'cy'), foot('dee', 'down', 0), foot('eli', 'ok', 30), foot('fay')].map((t) => itemOf(t));
  assert.deepEqual(counts(items), { all: 6, ships: 2, foot: 4, help: 2 });
  assert.equal(items[3].tag, 'Health 30%');
  // a ship's header names whose trouble is worst, and counts the rest
  const crew = ship('Gladius', 'gus', 'cy');
  crew.mates = [mate('gus', 'ok', 0), mate('cy', 'ok', 46)];
  assert.equal(itemOf(crew).tag, 'gus Down +1');
  assert.equal(itemOf(crew).help, 2);
});

test('search finds a crew member on their ship; a lost connection is not counted as needing help', () => {
  const items = [ship('Carrack', 'bo', 'cy'), foot('gone', 'lost', 10)].map((t) => itemOf(t));
  assert.deepEqual(shown(items, 'all', 'CY').map((i) => i.id), ['Carrack']);
  assert.deepEqual(shown(items, 'help', ''), []);
});

test('sorted by health: the lowest first, unknown readings last either way', () => {
  const items = [foot('a', 'ok', 90), foot('b', 'ok', null), foot('c', 'ok', 20)].map((t) => itemOf(t));
  assert.deepEqual(sorted(items, 'health', false).map((i) => i.id), ['c', 'a', 'b']);
  assert.deepEqual(sorted(items, 'health', true).map((i) => i.id), ['a', 'c', 'b']);
});

test('guns: the one in the hand first, empty places left out, nothing without shared gear', () => {
  const gear = { slots: { primary1: 'behr_rifle_ballistic_01', sidearm: 'klwe_pistol_energy_01', core: 'x_core_01' }, hand: 'sidearm' };
  assert.deepEqual(gunsOf(gear), [{ cls: 'klwe_pistol_energy_01', inHand: true }, { cls: 'behr_rifle_ballistic_01', inHand: false }]);
  assert.deepEqual(gunsOf({ slots: { core: 'x_core_01' } }), []);
  assert.deepEqual(gunsOf(undefined), []);
});

test('beside a long ship name the fault can go without the person; a damaged hull is a number', () => {
  const crew = ship('Constellation Andromeda', 'gus', 'cy');
  crew.mates = [mate('gus', 'ok', 0), mate('cy', 'ok', 46)];
  assert.equal(itemOf(crew).short, '1 Down +1');
  crew.mates = [mate('gus', 'hurt', 46)];
  assert.equal(itemOf(crew).short, 'Health 46%');
  const worn = ship('Freelancer', 'ann');
  worn.ship = { name: 'Freelancer', hull: 45 } as any;
  assert.equal(itemOf(worn, { now: 'calm', problems: [{ level: 'warn', title: 'Hull damaged' }], faces: [] } as any).tag, 'Hull 45%');
});

test("a last ship is named in words, not with the game's own name", () => {
  assert.equal(lastShipFromBoard({ name: 'DRAK_Cutlass_Black', className: 'DRAK_Cutlass_Black_877609015558' })!.name, 'Cutlass Black');
});

test('a gun picked up from the ground is shared as the one in the hand; a tool is not', () => {
  const kit = (cls: string) => ({ slots: { hand: { cls, lost: false }, core: { cls: 'x_core_01', lost: false } }, handFrom: null, helmetAt: 'head', injuries: {} }) as any;
  assert.deepEqual(gunsOf(liveGear(kit('klwe_pistol_energy_01'))), [{ cls: 'klwe_pistol_energy_01', inHand: true }]);
  assert.deepEqual(gunsOf(liveGear(kit('behr_rifle_ballistic_01'))), [{ cls: 'behr_rifle_ballistic_01', inHand: true }]);
  assert.deepEqual(gunsOf(liveGear(kit('grin_multitool_01'))), []);
});

test('guns: the kind of weapon at the end is a part of its own, so a long name can leave it out', () => {
  assert.deepEqual(gunName('P6-LR "Rime" Sniper Rifle'), { name: 'P6-LR "Rime"', kind: 'Sniper Rifle' });
  assert.deepEqual(gunName('Devastator Twin Shotgun'), { name: 'Devastator', kind: 'Twin Shotgun' });
  assert.deepEqual(gunName('Arclight Pistol'), { name: 'Arclight', kind: 'Pistol' });
  assert.deepEqual(gunName('Something Else'), { name: 'Something Else', kind: '' });
});

// ---- the Org and Party wall ----

/** People on foot `f0`…, and ships of the crews given. */
const page = (feet: number, ...crews: number[]) => [
  ...crews.map((n, i) => ship(`ship:${i}`, ...Array.from({ length: n }, (_, j) => `s${i}-${j}`))),
  ...Array.from({ length: feet }, (_, i) => foot(`f${i}`)),
];
/** The room for panels in the five windows the pages are accepted at. */
const ROOM = { usual: [1190, 640], wide: [1820, 800], large: [1906, 1146], upright: [1062, 960], edge: [2468, 516] } as const;
const at = (tiles: Tile[], size: keyof typeof ROOM) => wallOf(tiles, ...ROOM[size]);

test('wall: one person alone is opened, on foot their full view, in a ship that ship', () => {
  for (const size of Object.keys(ROOM) as Array<keyof typeof ROOM>) {
    assert.equal(at(page(1), size).mode, 'foot');
    assert.equal(at(page(0, 1), size).mode, 'ship');
  }
  // left over by a filter, not alone: a panel like any other
  assert.equal(wallOf(page(1), 1190, 640, false).mode, 'rows');
});

test('wall: one or two panels with a crewed ship fill the page, one above the other when it is upright', () => {
  for (const tiles of [page(0, 4), page(0, 3, 3), page(1, 2)]) {
    for (const size of ['usual', 'wide', 'large', 'edge'] as const) {
      const w = at(tiles, size);
      assert.deepEqual([w.mode, w.rows, w.sideways, w.rowH], ['big', 1, false, ROOM[size][1]]);
    }
  }
  assert.deepEqual([at(page(0, 3, 3), 'usual').columns, at(page(1, 2), 'usual').columns], [4, 3]);
  const stacked = wallOf(page(0, 3, 3), ...ROOM.upright, false, true);
  assert.deepEqual([stacked.columns, stacked.rows, stacked.rowH], [1, 2, 476]);
  assert.equal(wallOf(page(0, 3), ...ROOM.upright, true, true).rows, 1);
});

test('wall: long panels, page high while they fit, else down, on a low wide screen sideways', () => {
  for (const n of [2, 3, 5]) {
    const w = at(page(n), 'usual');
    assert.deepEqual([w.columns, w.rows, w.rowH, w.sideways], [n, 1, 640, false]);
  }
  assert.deepEqual([at(page(8), 'usual').columns, at(page(8), 'usual').rows, at(page(8), 'usual').rowH], [4, 2, 596]);
  assert.deepEqual([at(page(5), 'wide').rows, at(page(5), 'wide').rowH], [1, 800]);
  const large = at(page(8), 'large');
  assert.deepEqual([large.columns, large.rows, large.rowH], [4, 2, 569]);
  assert.ok(at(page(8), 'upright').rows > 1);
  const edge = at(page(8), 'edge');
  assert.deepEqual([edge.rows, edge.sideways, edge.unitW, edge.rowH], [1, true, 460, 516]);
  // five stretch over it
  const five = at(page(5), 'edge');
  assert.deepEqual([five.sideways, five.unitW > 460], [false, true]);
});

test('wall: from 1 to 30 people and mixed ships, no panel is narrower than 228 and no row is squeezed', () => {
  for (let n = 1; n <= 30; n++) {
    for (const tiles of [page(n), page(n % 3, ...Array(Math.floor(n / 3)).fill(3))]) {
      if (!tiles.length) continue;
      for (const [size, [width, height]] of Object.entries(ROOM)) {
        const w = at(tiles, size as keyof typeof ROOM);
        const what = `${n} at ${size}`;
        if (w.mode === 'foot' || w.mode === 'ship') continue;
        assert.ok(w.unitW >= 228, `${what}: ${w.unitW} wide`);
        if (w.mode === 'big') continue;
        assert.ok(w.columns <= (width >= 2300 ? 6 : 5) || height < 560, what);
        assert.equal(w.sideways, height < 560 && width > 1900 && w.unitW === 460 && w.columns * 468 - 8 > width, what);
        if (!w.sideways && height >= 560) assert.ok(w.rowH >= 540, `${what}: rows of ${w.rowH}`);
        if (w.rows > 1) assert.ok(w.rows * (w.rowH + 8) - 8 <= height || w.rowH >= height - 44, what);
      }
    }
  }
});

test('wall: a crewed ship takes two columns and never splits', () => {
  assert.equal(rowCount([2, 1, 1, 2], 3), 2);
  assert.equal(rowCount([1, 2, 2], 3), 2);
  assert.equal(rowCount([2, 2], 3), 2);
  assert.equal(rowCount([2], 1), 1);
  const w = at(page(2, 2, 2), 'usual');
  assert.equal(w.rows, 2);
});

const crewed = (id: string, ...names: string[]): Tile => ship(`ship:${id}`, ...names);
const names = (tiles: Tile[]) => tiles.map((t) => `${t.ship ? '+' : ''}${t.mates.map((m) => m.row.id).join(',')}`);

test('boarding and leaving: panels join and split only after three seconds', () => {
  const apart = [crewed('a', 'ann'), foot('bo')];
  const together = [crewed('a', 'ann', 'bo')];
  let s = settle(noSeats(), apart, 0);
  s = settle(s.seats, together, 1000);
  assert.deepEqual([names(s.tiles), s.next], [['+ann', 'bo'], 4000]);
  s = settle(s.seats, together, 3999);
  assert.deepEqual(names(s.tiles), ['+ann', 'bo']);
  s = settle(s.seats, together, 4000);
  assert.deepEqual([names(s.tiles), s.next], [['+ann,bo'], null]);
  // out again: held in the ship, with what they share now
  s = settle(s.seats, apart, 5000);
  assert.deepEqual(names(s.tiles), ['+ann,bo']);
  assert.equal(s.tiles[0].mates[1], apart[1].mates[0]);
  // back in before the three seconds are over: nothing ever moved
  s = settle(s.seats, together, 6000);
  assert.deepEqual([names(s.tiles), s.seats.waiting.size], [['+ann,bo'], 0]);
});

test('whoever stops sharing is gone at once, and no ship is kept that nobody aboard reports', () => {
  let s = settle(noSeats(), [crewed('a', 'ann', 'bo'), foot('cy')], 0);
  assert.deepEqual(names(settle(s.seats, [crewed('a', 'ann')], 100).tiles), ['+ann']);
  // alone in a ship and it is no longer shared: on foot at once, the old ship is not carried over
  s = settle(noSeats(), [crewed('a', 'ann')], 0);
  assert.deepEqual(names(settle(s.seats, [foot('ann')], 100).tiles), ['ann']);
  // the dead leave the ship at once
  s = settle(noSeats(), [crewed('a', 'ann', 'bo')], 0);
  assert.deepEqual(names(settle(s.seats, [crewed('a', 'ann'), foot('bo', 'dead', 0)], 100).tiles), ['+ann', 'bo']);
});

test('nobody vanishes while two people change places', () => {
  const ids = (tiles: Tile[]) => tiles.flatMap((t) => t.mates.map((m) => m.row.id)).sort();
  // every step of every change among three people and two ships shows each of them exactly once
  const all: Tile[][] = [];
  for (const where of [...Array(27)].map((_, i) => [i % 3, Math.floor(i / 3) % 3, Math.floor(i / 9)])) {
    const people = ['ann', 'bo', 'cy'];
    const crews = ['a', 'b'].map((id, i) => [id, people.filter((_, p) => where[p] === i)] as const);
    all.push([...crews.filter(([, c]) => c.length).map(([id, c]) => crewed(id, ...c)), ...people.filter((_, p) => where[p] === 2).map((p) => foot(p))]);
  }
  for (const first of all) for (const then of all) for (const third of all) {
    let s = settle(noSeats(), first, 0);
    s = settle(s.seats, then, 100);
    assert.deepEqual(ids(s.tiles), ['ann', 'bo', 'cy'], JSON.stringify([names(first), names(then)]));
    assert.deepEqual(ids(settle(s.seats, third, 200).tiles), ['ann', 'bo', 'cy'], JSON.stringify([names(first), names(then), names(third)]));
  }
  // two pilots swap ships, or one gets out as another gets in: nobody stays on either, so nobody is held there
  const s = settle(noSeats(), [crewed('a', 'ann'), crewed('b', 'bo')], 0);
  assert.deepEqual(names(settle(s.seats, [crewed('a', 'bo'), crewed('b', 'ann')], 1000).tiles), ['+bo', '+ann']);
  const t = settle(noSeats(), [crewed('x', 'ann'), foot('cy')], 0);
  // ann is on foot at once; cy stays where they were for three seconds
  assert.deepEqual(names(settle(t.seats, [crewed('x', 'cy'), foot('ann')], 1000).tiles).sort(), ['ann', 'cy']);
});

test('after every step each person of the reading is in exactly one panel', () => {
  let seed = 1;
  const roll = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const people = ['ann', 'bo', 'cy', 'dee', 'eli', 'fay'];
  // 0..2 a ship, 3 on foot, 4 dead, 5 not sharing
  const where = people.map(() => 3);
  let seats = noSeats();
  for (let step = 0, now = 0; step < 2000; step++, now += roll(1500)) {
    for (let i = 1 + roll(3); i > 0; i--) where[roll(people.length)] = roll(6);
    const tiles = [
      ...['a', 'b', 'c'].map((id, i) => [id, people.filter((_, p) => where[p] === i)] as const).filter(([, c]) => c.length).map(([id, c]) => crewed(id, ...c)),
      ...people.filter((_, p) => where[p] === 3 || where[p] === 4).map((p) => foot(p, where[people.indexOf(p)] === 4 ? 'dead' : 'ok')),
    ];
    const s = settle(seats, tiles, now);
    seats = s.seats;
    assert.deepEqual(s.tiles.flatMap((t) => t.mates.map((m) => m.row.id)).sort(), people.filter((_, p) => where[p] !== 5), `step ${step}: ${names(tiles).join(' ')} -> ${names(s.tiles).join(' ')}`);
    assert.equal(new Set(s.tiles.map((t) => t.id)).size, s.tiles.length, `step ${step}: a panel twice`);
  }
});

test('places: ships first, by name, newcomers at the end; one person keeps theirs getting in and out', () => {
  const first = [foot('cy'), foot('bo'), crewed('a', 'zed')];
  const order = places([], [], first);
  assert.deepEqual(order, ['ship:a', 'bo', 'cy']);
  assert.deepEqual(places(order, first, [...first, foot('ann')]), ['ship:a', 'bo', 'cy', 'ann']);
  // trouble moves nothing
  assert.deepEqual(places(order, first, [foot('cy', 'down', 0), foot('bo'), crewed('a', 'zed')]), order);
  const aboard = [foot('cy'), crewed('b', 'bo'), crewed('a', 'zed')];
  const moved = places(order, first, aboard);
  assert.deepEqual(moved, ['ship:a', 'ship:b', 'cy']);
  assert.deepEqual(places(moved, aboard, first), order);
});

test('size: what was chosen before, and without a choice small above twelve panels, large again at eight', () => {
  assert.deepEqual(['cards', 'table', 'small', 'large', null, 'x'].map(storedSize), ['large', 'table', 'small', 'large', null, null]);
  assert.deepEqual([autoSize(13, null), autoSize(12, null), autoSize(12, 'small'), autoSize(9, 'small'), autoSize(8, 'small')], ['small', 'large', 'small', 'small', 'large']);
});

test('drawing may wait a second, but not when somebody or something they shared is gone', () => {
  const who = (name: string, health: number | null, gear?: object) => ({ mate: { ...mate(name, 'ok', health), extra: gear ? { gear } : {} } });
  assert.equal(takenAway([who('a', 90)], [who('a', 0), who('b', 1)]), false);
  assert.equal(takenAway([who('a', 90), who('b', 1)], [who('a', 90)]), true);
  assert.equal(takenAway([who('a', 90)], [who('a', null)]), true);
  assert.equal(takenAway([who('a', 90, {})], [who('a', 90)]), true);
  assert.equal(takenAway([{ ...who('a', 90), place: 'Daymar' }], [who('a', 90)]), true);
});

test('in a jump the table says the jump speed in c, and nothing until it is known', () => {
  const trip = (speed: number | null) => ({ stage: 'travelling' as const, to: 'Hurston', eta: 60, progress: 0.5, speed });
  assert.equal(inC(trip(209_854_720)), '0.70 c');
  assert.equal(inC(trip(null)), '');
  assert.equal(inC(null), '');
});

test('Hide me: your own panel goes, a ship you share with others stays with you in it', () => {
  const tile = (id: string, ...who: string[]) => ({ id, mates: who.map((w) => ({ row: { id: w } })) }) as unknown as Tile;
  const tiles = [tile('alone', 'me'), tile('crew', 'me', 'you'), tile('other', 'you2')];
  assert.deepEqual(withoutSelf(tiles, 'me').map((t) => t.id), ['crew', 'other']);
  assert.equal(withoutSelf(tiles, 'me')[0].mates.length, 2);
  assert.equal(withoutSelf(tiles, null).length, 3);
});
