import test from 'node:test';
import assert from 'node:assert/strict';
import { lastShipFromBoard } from '../../shared/telemetry/last-ship';
import { liveGear } from '../../shared/telemetry/live-gear';
import { cardColumns, cardRows, listLines, readLines, counts, flightCell, gunName, gunsOf, inC, itemOf, ordered, shown, sorted } from '../../src/telemetry/overview/rules';
import type { Need } from '../../src/telemetry/overview/rules';
import type { Tile } from '../../src/telemetry/cams/rules/tiles';

const mate = (name: string, state = 'ok', health: number | null = 100, bpm = 70) => ({ row: { id: name, name, health, status: 'On foot' }, person: { id: name, name, state, bpm } }) as any;
const foot = (name: string, ...a: any[]): Tile => ({ id: name, state: a[0] ?? 'ok', mates: [mate(name, ...(a as []))], ship: null });
const ship = (id: string, ...names: string[]): Tile => ({ id, state: 'ok', mates: names.map((n) => mate(n)), ship: { name: id, landed: false } as any });

test('counts are people; trouble comes first, then ships, then on foot, each keeping its place', () => {
  const items = [foot('ann'), ship('Carrack', 'bo', 'cy'), foot('dee', 'down', 0), foot('eli', 'ok', 30), foot('fay')].map((t) => itemOf(t));
  assert.deepEqual(counts(items), { all: 6, ships: 2, foot: 4, help: 2 });
  assert.deepEqual(ordered(items, ['fay', 'ann']).map((i) => i.id), ['dee', 'eli', 'Carrack', 'fay', 'ann']);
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

test('cards: the fewest empty places that need no more rows', () => {
  assert.deepEqual([1, 2, 4, 5, 6, 7, 8, 9].map((n) => cardColumns(n, 1850)), [1, 2, 2, 3, 3, 4, 4, 3]);
  assert.equal(cardColumns(10, 1850), 4);
  assert.equal(cardColumns(6, 1000), 2);
  assert.equal(cardColumns(6, 400), 1);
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

const need = (more: Partial<Need> = {}): Need => ({ ship: false, aboard: 1, guns: 0, camera: false, lastShip: false, contract: false, reads: 3, ...more });

test('card list lines: crew, guns two to a line beside a camera, two for a last ship, one for a contract', () => {
  assert.equal(listLines(need({ ship: true, aboard: 6 }), 4), 4);
  assert.equal(listLines(need({ ship: true, aboard: 6, contract: true }), 8), 7);
  assert.equal(listLines(need({ guns: 3, lastShip: true }), 4), 5);
  assert.equal(listLines(need({ guns: 3, camera: true, lastShip: true }), 4), 4);
});

test('a row of cards shares its lines; it grows with them, and never past 620', () => {
  const low = cardRows([need({ ship: true, aboard: 1 }), need({ guns: 3, lastShip: true }), need(), need()], 2, 400);
  assert.deepEqual(low.map((r) => [r.lines, r.height, r.tall]), [[5, 366, false], [0, 340, false]]);
  const high = cardRows([need({ ship: true, aboard: 8 }), need()], 2, 1100);
  assert.deepEqual(high, [{ height: 620, lines: 8, reads: 3, tall: true }]);
  // no room for all eight and the picture: four are listed
  const middle = cardRows([need({ ship: true, aboard: 8 }), need()], 2, 560);
  assert.deepEqual(middle, [{ height: 560, lines: 4, reads: 3, tall: true }]);
  // a high row is no higher than a picture over the whole width needs: the rest stays under the cards
  assert.equal(cardRows([need(), need()], 2, 900, 708)[0].height, 31 + 182 + 20 + 94 + 1 + 46);
  // the rows share the height of the view
  assert.deepEqual(cardRows([need(), need()], 1, 900).map((r) => r.height), [446, 446]);
  // short by a pixel: the lowest rows give it up instead of scrolling; short by more, they keep their size
  assert.deepEqual(cardRows([need(), need()], 1, 687).map((r) => r.height), [339, 339]);
  assert.deepEqual(cardRows([need(), need()], 1, 600).map((r) => r.height), [340, 340]);
});

test('a person\'s readings under a picture: two to a line, exactly three in one', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(readLines), [0, 1, 1, 1, 2, 3]);
});

test('in a jump the Flight cell says the jump speed in c, never 0 m/s, and is not there until it is known', () => {
  const ship = { landed: false, readouts: [{ label: 'Speed', value: '0', unit: 'm/s' }] };
  const trip = (speed: number | null) => ({ stage: 'travelling' as const, to: 'Hurston', eta: 60, progress: 0.5, speed });
  assert.equal(flightCell(ship, trip(209_854_720)), '0.70 c');
  assert.equal(flightCell(ship, trip(null)), null);
  assert.equal(flightCell(ship, null), '0 m/s');
  assert.equal(flightCell({ ...ship, landed: true }, null), 'Landed');
  assert.equal(inC(null), '');
});
