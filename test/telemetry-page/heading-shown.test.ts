/** The compass of a ship: only where the game really gives a heading (near a planet or moon), for yourself and for others. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRow, buildShip, type Live, type Obj } from '../../shared/telemetry/live-model';
import { flightCells } from '../../src/telemetry/widgets/flight-format';

const NEAR = { altitude: 1200, radar_altitude: 830 }, FAR = 3.4028234663852886e38;
const ship = (instruments: Obj) => buildShip({ class_name: 'RSI_Constellation_Andromeda', flight: { instruments, state: {} } }, undefined);
const shows = (s: ReturnType<typeof ship>) => [s.heading, s.readouts.find((r) => r.label === 'Heading')?.value ?? null, flightCells(s).find((c) => c.key === 'hdg')?.value ?? null];

test('near a planet or moon the heading is shown', () => {
  assert.deepEqual(shows(ship({ speed: 200, heading: 271.4, ...NEAR })), [271.4, '271°', '271°']);
  // one of the two heights is enough
  assert.equal(ship({ speed: 200, heading: 90, altitude: 5000 }).heading, 90);
  assert.equal(ship({ speed: 0, heading: 90, radar_altitude: 2, altitude: FAR }).heading, 90);
});

test('in space the game goes on sending the last heading, without any height: none is shown', () => {
  for (const heights of [{}, { altitude: FAR, radar_altitude: FAR }]) {
    const s = ship({ speed: 200, heading: 133.7, ...heights });
    assert.deepEqual(shows(s), [null, null, null]);
    // no HDG cell and no dash; the climb takes its room, so gear and VTOL stay where they are
    const cells = flightCells(s);
    assert.equal(cells.find((c) => c.key === 'climb')!.wide, true);
  }
  assert.equal(flightCells(ship({ speed: 200, heading: 1, ...NEAR })).find((c) => c.key === 'climb')!.wide, undefined);
});

test('in a quantum jump there is none', () => {
  assert.equal(ship({ speed: 2.1e8, heading: 12, ...NEAR }).heading, null);
});

/** A frame from anybody, as the board gets it: every app version sends the raw value. */
const frame = (ms: number, instruments: Obj | null, userId = 'u1') => ({
  userId, username: 'Test_Ava', clientId: 'c1', capturedAt: new Date(ms).toISOString(), receivedAt: new Date(ms).toISOString(),
  snapshot: { actor: {}, ...(instruments ? { vehicle: { state: { class_name: 'RSI_Constellation_Andromeda', name: 'v1', flight: { instruments, state: {} } } } } : {}) },
}) as Live;
const row = (ms: number, instruments: Obj | null, userId?: string) => buildRow(frame(ms, instruments, userId), { now: ms, events: [] }).ship;

test('somebody on an older app sends the frozen value in space: whoever shows it leaves it out', () => {
  assert.equal(row(1_000, { speed: 300, heading: 200 }, 'older')!.heading, null);
});

test('a gap of under three seconds does not make the compass blink, a longer one ends it', () => {
  const near = { speed: 100, heading: 45, ...NEAR };
  assert.equal(row(10_000, near)!.heading, 45);
  const gap = row(12_500, { speed: 100, heading: 45 })!;
  assert.equal(gap.heading, 45);
  assert.deepEqual(gap.readouts.map((r) => r.label), ['Speed', 'Heading']);
  assert.equal(row(13_100, { speed: 100, heading: 45 })!.heading, null);
  // the same frame read again says the same
  assert.equal(row(12_500, { speed: 100, heading: 45 })!.heading, 45);
});

test('a jump ends it at once, and nothing of one ship is carried to another or to somebody else', () => {
  assert.equal(row(20_000, { speed: 100, heading: 45, ...NEAR })!.heading, 45);
  assert.equal(row(20_200, { speed: 2e8, heading: 45 })!.heading, null);
  assert.equal(row(20_400, { speed: 100, heading: 45 })!.heading, null);
  assert.equal(row(30_000, { speed: 100, heading: 45, ...NEAR })!.heading, 45);
  assert.equal(row(30_100, { speed: 100, heading: 45 }, 'u2')!.heading, null);
});

test('on foot there is no ship and no compass', () => {
  assert.equal(row(40_000, null), null);
});
