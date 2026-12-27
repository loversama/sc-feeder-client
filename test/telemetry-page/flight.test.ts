import { flies, shipSide } from '../../shared/telemetry/ship-side';
import { NO_HEIGHTS, QUIET_MS, landingTone, keepHeight, secondsLeft, silentFor, sinkFromHeights, stepHeights, type HeightSample } from '../../src/telemetry/widgets/landing-view';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildShip, type Obj } from '../../shared/telemetry/live-model';
import type { Trip } from '../../shared/telemetry/trip';
import { stepHighestG, type HighestG } from '../../src/telemetry/widgets/highest-g';
import { assistRows, flightCells, flightMode, gearOut, modeTitle, quantumState } from '../../src/telemetry/widgets/flight-format';

const ship = (v: Obj = {}, w?: Obj) => buildShip({ class_name: 'RSI_Constellation_Andromeda', flight: { instruments: { speed: 200 }, state: {} }, master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM' }, ...v }, w);
const trip = (t: Partial<Trip>): Trip => ({ stage: 'travelling', origin: null, target: null, charge: 1, progress: 0.5, eta: 108, distance: 2.31e10, speed: 2.1e8, joined: false, since: 0, ...t });
const read = (s = ship(), o = {}) => Object.fromEntries(flightCells(s, o).map((c) => [c.name, `${c.value} ${c.unit}`.trim()]));

test('the mode comes from the game; a jump first, then the gear', () => {
  const nav = ship({ master_mode: { mode: 'VEHICLE_MASTER_MODE_NAVIGATION' } });
  const gear = (g: string, more: object = {}) => ship({ flight: { instruments: { speed: 14 }, state: { gear: `DEPLOYMENT_STATE_${g}`, ...more } } });
  // out from the moment it starts lowering until it is up; on the ground it is not coming in
  assert.deepEqual(['DEPLOYING', 'DEPLOYED', 'RETRACTING', 'RETRACTED'].map((g) => gearOut(gear(g))), [true, true, true, false]);
  assert.equal(gearOut(gear('DEPLOYED', { is_landed: true })), false);
  assert.equal(flightMode(ship(), null, false), 'scm');
  assert.equal(flightMode(nav, 'ready', false), 'nav');
  assert.equal(flightMode(nav, 'travelling', true), 'quantum');
  // after the jump the panel is itself again; the word stands in the switch row
  assert.equal(flightMode(nav, 'arrived', false), 'nav');
  assert.equal(flightMode(nav, 'interrupted', false), 'nav');
  assert.equal(flightMode(ship(), 'none', true), 'landing');
  assert.equal(modeTitle('quantum', null), 'Quantum jump');
  assert.equal(modeTitle('scm', gear('DEPLOYED', { is_landed: true })), '');
  assert.equal(modeTitle('nav', ship({ flight: { instruments: { speed: 200 }, state: {} } })), 'In flight');
  assert.equal(modeTitle('landing', gear('DEPLOYED')), 'In flight');
});

test('the drive in two words, with its hint', () => {
  const drive = { spool: 100, calibration: 42 };
  assert.deepEqual(quantumState(null, drive), { word: 'Quantum idle', hint: 'Switch to NAV mode to plan a jump', lit: false });
  assert.equal(quantumState(null, null).word, 'No quantum drive');
  assert.deepEqual(quantumState(trip({ stage: 'charging' }), drive), { word: 'Calibrating', hint: '42%, hold the nose on the marker', lit: true });
  assert.equal(quantumState(trip({ stage: 'charging' }), { spool: 10, calibration: 0 }).word, 'Spooling');
  assert.equal(quantumState(trip({ stage: 'idle' }), drive).hint, 'Point at one to calibrate');
  assert.equal(quantumState(trip({ stage: 'cooldown' }), drive).hint, 'Ready again in a moment');
  assert.match(quantumState(trip({ stage: 'interrupted', target: { id: 'x', name: 'Sample' }, distance: 5000 }), drive).hint, /^5\.0 km short of Sample$/);
});

test('cells: what the game does not send is not a zero; VTOL only for a ship that has it', () => {
  const bare = buildShip({ class_name: 'RSI_Galaxy', flight: { state: {} } }, undefined);
  assert.deepEqual(read(bare), { Altitude: '—', Climb: '—', Heading: '—', Gear: '—' });
  const s = ship({ lights_enabled: true, flight: { instruments: { radar_altitude: 41_200, vertical_speed_indicator: -12, heading: 47 }, state: { gear: 'DEPLOYMENT_STATE_RETRACTED', vtol: 'DEPLOYMENT_STATE_RETRACTED' } } });
  assert.deepEqual(read(s), { Altitude: '41.2 km', Climb: '-12 m/s', Heading: '47° NE', Gear: 'Up', VTOL: 'Off' });
  // the height is the big reading then
  assert.deepEqual(Object.keys(read(s, { split: true })), ['Climb', 'Heading', 'Gear', 'VTOL']);
});

test('gear and VTOL are words; a number or a dash is not', () => {
  const s = ship({ flight: { instruments: { radar_altitude: 4 }, state: { gear: 'DEPLOYMENT_STATE_DEPLOYED', vtol: 'DEPLOYMENT_STATE_RETRACTED' } } });
  assert.deepEqual(flightCells(s).filter((c) => c.word).map((c) => `${c.name} ${c.value}`), ['Gear Down', 'VTOL Off']);
  const bare = buildShip({ class_name: 'RSI_Galaxy', flight: { state: {} } }, undefined);
  assert.ok(!flightCells(bare).some((c) => c.word));
});

test('Flight assists: Landing is said on Proximity, and keeps its row without it', () => {
  const rows = (...a: [string, 'on' | 'armed' | 'off'][]) => assistRows(a.map(([label, state]) => ({ label, state })));
  const both = rows(['Coupled', 'on'], ['Proximity Assist', 'armed'], ['Proximity Assist Landing', 'off']);
  assert.deepEqual(both.map((r) => r.label), ['Coupled', 'Proximity Assist']);
  assert.equal(both[1].title, 'Proximity Assist: armed. Landing: off');
  const alone = rows(['Proximity Assist Landing', 'armed']);
  assert.deepEqual(alone.map((r) => r.title), ['Proximity Assist Landing: enabled, not acting right now']);
  assert.equal(rows(['Proximity Assist', 'on'])[0].title, 'Proximity Assist');
});

test('landing: calm, yellow and red follow height and sink rate; an ordinary landing never alarms', () => {
  assert.equal(landingTone(600, 40, false), 'calm');
  assert.equal(landingTone(60, 5, false), 'calm');
  assert.equal(landingTone(40, 20, false), 'warn');
  assert.equal(landingTone(25, 24, false), 'bad');
  assert.equal(landingTone(60, 60, false), 'warn', 'red only under 50 m');
  assert.equal(landingTone(25, null, false), 'calm', 'no sink rate, no alarm');
  assert.equal(landingTone(0, 30, true), 'ok');
  // the quickest of 24 recorded landings, none of which hurt the ship: [height, sink rate]
  for (const [h, v] of [[2, 13.6], [7, 15.7], [20, 16.9], [40, 17.9], [75, 20]]) assert.notEqual(landingTone(h, v, false), 'bad');
});

test('climb: not sent in the air is unknown, not sent on the ground is standing still', () => {
  assert.equal(ship().climb, null);
  assert.equal(ship({ flight: { instruments: { vertical_speed_indicator: -3 }, state: {} } }).climb, -3);
  assert.equal(ship({ flight: { instruments: {}, state: { is_landed: true } } }).climb, 0);
});

test('landing: a time only while it sinks and the rate is known', () => {
  assert.equal(secondsLeft(60, 5), 12);
  assert.equal(secondsLeft(60, 0), null);
  assert.equal(secondsLeft(60, -4), null);
  assert.equal(secondsLeft(60, null), null);
});

test('landing: the picture is of this very ship, or none', () => {
  assert.match(shipSide('AEGS_Gladius_877609015558')!.url, /\/aegs_gladius\.[0-9a-f]{8}\.webp$/);
  assert.match(shipSide('RSI_Constellation_Andromeda')!.url, /\/rsi_constellation_andromeda_gs\.[0-9a-f]{8}\.webp$/);
  // these fold, turn or stand up for landing: the picture would show them as they fly
  for (const c of ['MISC_Reliant', 'XIAN_Scout', 'XNAA_SanTokYai', 'GAMA_Syulen', 'RSI_Scorpius_Antares', 'DRAK_Corsair']) assert.equal(shipSide(c), null, c);
  assert.equal(shipSide('XXXX_Unknown'), null);
  assert.equal(shipSide(''), null);
  assert.equal(shipSide(null), null);
});

test('landing: ground vehicles and hoverbikes never get the display', () => {
  for (const c of ['TMBL_Cyclone', 'ANVL_Ballista', 'RSI_Ursa_Rover', 'GRIN_ROC', 'ORIG_X1', 'DRAK_Dragonfly_Yellow']) assert.ok(!flies(c) && !shipSide(c), c);
  for (const c of ['AEGS_Gladius', 'MISC_Reliant', 'DRAK_Cutter', 'GRIN_Cydnus', 'XXXX_Unknown', '']) assert.ok(flies(c), c);
});

test('landing: "No new data" is about the game, not about a slow PC', () => {
  assert.ok(silentFor(10_000, 9_900, 10_100) < QUIET_MS);
  // the update was made in time, the page only got round to it 4 s later
  assert.ok(silentFor(10_000, 9_900, 14_000) < QUIET_MS);
  // the app still sends every 2 s, the game no longer does
  assert.ok(silentFor(12_100, 9_900, 12_100) > QUIET_MS);
  // the app itself is stuck
  assert.ok(silentFor(10_000, 9_900, 15_200) > QUIET_MS);
  assert.equal(silentFor(10_000, 0, 10_000), 0, 'nothing heard yet is no silence');
});

test("the highest g counts from getting in, not the game's own, which stays with the ship", () => {
  let was: HighestG | null = null;
  const at = (key: string | null, g: number | null, games: number | null) => (was = stepHighestG(was, key, g, games))?.highest ?? null;
  // boarding a ship that once crashed
  assert.equal(at('me|a', 1, 1146.8), 1);
  assert.equal(at('me|a', -4.2, 1146.8), 4.2);
  assert.equal(at('me|a', 1, 1146.8), 4.2);
  // a reading without values changes nothing
  assert.equal(at('me|a', null, null), 4.2);
  assert.equal(at('me|a', 1, 1146.8), 4.2);
  // out, and in again
  assert.equal(at(null, null, null), null);
  assert.equal(at('me|a', 1, 1146.8), 1);
  // a new ship: the game's own catches a peak between two readings
  assert.equal(at('me|b', 1, 1), 1);
  assert.equal(at('me|b', 3, 7.3), 7.3);
  assert.equal(at('me|b', 1, 7.3), 7.3);
  // the game counts anew
  assert.equal(at('me|b', 1, 1), 1);
});

test('landing: without a sink rate from the game it is worked out from the heights, or left unknown', () => {
  const fall = (rate: number, n = 11, jump = (_i: number) => 0, speed: number | null = 12): HeightSample[] => {
    let w: HeightSample[] = [];
    for (let i = 0; i < n; i++) w = keepHeight(w, [i * 200, 80 - rate * i * 0.2 + jump(i), speed]);
    return w;
  };
  assert.ok(Math.abs(sinkFromHeights(fall(5))! - 5) < 0.01);
  assert.equal(sinkFromHeights(fall(0)), 0);
  assert.equal(sinkFromHeights(fall(5, 4)), null, 'too short a time');
  assert.equal(sinkFromHeights(fall(5, 11, (i) => (i > 6 ? -9 : 0))), null, 'over the edge of a pad');
  assert.equal(sinkFromHeights(fall(5, 11, (i) => (i % 2 ? 1.5 : 0))), null, 'rough ground');
  assert.equal(sinkFromHeights(fall(9, 11, undefined, 3)), null, 'quicker than the ship flies: the ground falls away');
  assert.equal(sinkFromHeights([...fall(5), [3500, 60, 12]]), null, 'a gap');
  assert.equal(keepHeight(fall(5, 40), [8000, 40, 12]).length, 11, 'two seconds are kept');
  assert.equal(landingTone(25, 24, false, true), 'calm', 'no colour from it');
  assert.equal(landingTone(0, 24, true, true), 'ok');
});

test('landing: the worked out rate goes at once when the ground jumps and comes back after a calm second', () => {
  let was = NO_HEIGHTS;
  const shown: number[] = [];
  for (let i = 0; i <= 60; i++) if ((was = stepHeights(was, [i * 200, 90 - i - (i >= 25 ? 12 : 0), 12])).sink !== null) shown.push(i);
  assert.equal(shown[0], 11, 'enough heights after 1.2 s, then a second calm');
  assert.ok(shown.includes(24) && !shown.includes(25), 'gone with the jump');
  assert.equal(shown.find((i) => i > 25), 40, 'two seconds for the jump to pass, then a second calm');
});
