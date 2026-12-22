import { test } from 'node:test';
import assert from 'node:assert/strict';
import IDS from './seat-ids.json';
import DATA from '../../shared/telemetry/ship-seats.json';
import { seatCounts, seatMark, seatName, seatText, shipSeats } from '../../shared/telemetry/seats';

const ships = Object.keys((DATA as any).ships);

test('seat names: every seat in the game files reads as words, never as an id', () => {
  for (const id of IDS as string[]) {
    const { name, kind } = seatText(`${id}_700000000001`);
    assert.match(name, /^[A-Z][a-z]+(-[a-z]+)?( [a-zA-Z0-9]+,?)*$/, `${id} -> ${name}`);
    assert.ok(kind, id);
  }
});

test('seat names: the ones seen in recordings', () => {
  for (const [id, name] of [
    ['RSI_Scorpius_SCItem_Seat_Pilot', 'Pilot'], ['ANVL_Lightning_F8_SCItem_Seat_Pilot', 'Pilot'], ['GAMA_Syulen_Pilot_Seat', 'Pilot'],
    ['ORIG_600i_Seat_Bridge_Right', 'Bridge right'], ['TMBL_Nova_SCItem_Seat_CoDriver', 'Co-driver'], ['RSI_Polaris_CoPilot_SCItem_SeatDashboard', 'Co-pilot'],
    ['ANVL_Liberator_Turret_Top', 'Upper turret'], ['AEGS_Hammerhead_GS_SCItem_Turret_Side_BackLeft', 'Rear left turret'],
    ['RSI_Constellation_GS_Copilot_Left_SCItem_SeatDashboard', 'Co-pilot left'], ['DRAK_Command_Module_SCItem_SeatDashboard_Pilot', 'Pilot'],
    ['AEGS_Idris_SCItem_Seat_Bridge_Rear_Left_Back', 'Bridge rear left, second row'],
  ]) assert.equal(seatName(`${id}_700000000009`), name);
  // no more to say than that it is a seat
  for (const none of ['Chair_Bar_01_700000000004', 'ARGO_SRV_SCItem_Seat', '', undefined, null, 5]) assert.equal(seatName(none), '');
});

test('seats on the ship: on the picture, not touching, each with a name of its own', () => {
  assert.ok(ships.length > 100, `${ships.length} ships`);
  for (const c of ships) {
    const { placed } = shipSeats(c)!;
    for (const s of placed) assert.ok(Math.hypot(s.x - 100, s.y - 100) < 76, `${c} ${s.id} is off the dial`);
    placed.forEach((a, i) => placed.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 6.4, `${c}: ${a.id} and ${b.id} touch`)));
  }
});

test('a crowd is listed, never drawn on top of each other or far from its place', () => {
  const data = DATA as unknown as { ships: Record<string, [string, number?, number?][]> };
  for (const c of ships) for (const s of shipSeats(c)!.placed) {
    const at = data.ships[c].find((e) => e[0] === s.id)!;
    assert.ok(Math.hypot(s.x - at[1]!, s.y - at[2]!) <= 4, `${c} ${s.id} moved`);
  }
  // every seat is either a circle or in the list
  for (const c of ships) {
    const { placed, listed } = shipSeats(c)!;
    assert.equal(placed.length + listed.reduce((n, l) => n + l.of, 0), data.ships[c].length, c);
  }
  const idris = shipSeats('AEGS_Idris_P')!;
  assert.ok(!idris.placed.some((s) => s.kind === 'Captain'), 'the bridge is a crowd');
  assert.equal(seatCounts('AEGS_Idris_P', ['AEGS_Idris_SCItem_Seat_Captain_700000000001']).find((k) => k.kind === 'Captain')!.taken, 1);
  assert.equal(shipSeats('AEGS_Hammerhead')!.placed.length, 8);
});

test('a seat we cannot tell apart is counted, not guessed', () => {
  const twice = ships.map((c) => ({ c, l: shipSeats(c)!.listed.find((l) => l.of > l.ids.length) })).find((x) => x.l)!;
  assert.equal(seatMark(twice.c, `${twice.l!.ids[0]}_700000000001`), null);
  assert.equal(seatCounts(twice.c, [`${twice.l!.ids[0]}_700000000001`]).find((k) => k.kind === twice.l!.kind)!.taken, 1);
  assert.equal(seatMark('RSI_Constellation_Andromeda', 'RSI_Constellation_GS_Copilot_Left_SCItem_SeatDashboard_700000000001')?.name, 'Co-pilot left');
  assert.equal(seatMark('RSI_Constellation_Andromeda', 'Chair_Bar_01_700000000001'), null);
  assert.deepEqual(shipSeats('DRAK_Cutlass_Black_Exec_Military'), shipSeats('DRAK_Cutlass_Black'));
  assert.equal(shipSeats('XXXX_Nothing'), null);
  assert.deepEqual(seatCounts('XXXX_Nothing', ['a']), []);
});
