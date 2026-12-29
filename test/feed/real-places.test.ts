/** Place texts as they stood in real events (Dec 2026), and what a reader gets for each. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeLabel } from '../../shared/place-label';
import { plainPlace } from '../../shared/feed-events';
import { isRoomCode } from '../../shared/places/resolve';

const shown = (raw: string) => placeLabel(raw)?.text ?? plainPlace(raw);

test('named places on Nyx I', () => {
  for (const n of ['Eastern Expanse', 'Fenwick Territories', 'Last Junction', 'Lucky Wells', 'Planters Claim', 'Port Hamlet', 'Rising Park', 'Rocky Hold', 'Vera Rest']) {
    assert.equal(shown(n), `${n}, Nyx I`);
  }
});

test('the inside of a rest stop or a city hangar is that place', () => {
  for (const raw of ['rs_entry_cru-leo1', 'rs_ext_cru-leo1', 'rs_comm_cru-leo1']) assert.equal(shown(raw), shown('RR CRU LEO'), raw);
  assert.equal(shown('rs_int_p3leo'), shown('RR P3 LEO'));
  assert.equal(shown('rs_int_p6leo_ruinstation'), shown('RR P6 LEO'));
  assert.equal(shown('Hangar_XLTop_NewBabbage_3430313684678'), 'New Babbage, microTech');
  for (const raw of ['AsteroidClusterBase Nyx Social Keeger 002', 'AsteroidClusterBase_Nyx_Social_Keeger_003']) assert.equal(shown(raw), 'Near Keeger Belt', raw);
});

test('a code that names no place shows nothing', () => {
  for (const code of ['ObjectContainer_Entry', 'ObjectContainer-000', 'ObjectContainerModifier_SP_INT']) {
    assert.ok(isRoomCode(code), code);
    assert.equal(shown(code), undefined, code);
  }
  // real names with numbers, and ones we do not know, stay
  for (const name of ['Covalex Main Site J6IT41', "Drury's Capital", 'Stanton Gateway', 'Nyx Gateway']) assert.equal(shown(name), name);
  assert.match(shown('MT DataCenter KH3-AAE-L')!, /KH3-AAE-L/);
});

test('a code that says what the place is gets that, and no more', () => {
  for (const [raw, words] of [
  ['Hangar_XLTop_RestStop_Pyro_2286313327977', 'Hangar, rest stop in Pyro'],
  ['Hangar_SmallTop_RestStop_2780741762631', 'Hangar, rest stop'],
  ['reststop_cargo_occu_0001', 'Cargo area, rest stop'],
  ['AEGS_Idris_P_200000318783', 'Aegis Idris'],
  ['dealership_rundown_001', 'Dealership'],
]) assert.equal(shown(raw), words, raw);
});
