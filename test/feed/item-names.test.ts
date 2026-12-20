/** The game-data name table: known class names get the game's names, anything newer a tidied code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import source from '../../shared/data/item-names.source.json';
import names from '../../shared/data/item-names.json';
import { itemName, type ItemNames } from '../../shared/item-names';
import { nameOfItem } from '../../electron/modules/item-names';

test('the table is pinned to one commit and game version of scunpacked-data', () => {
  assert.equal(source.repo, 'https://github.com/StarCitizenWiki/scunpacked-data');
  assert.match(source.commit, /^[0-9a-f]{40}$/);
  assert.match(source.version, /^\d+\.\d+(\.\d+)?-[A-Z]+\.\d+$/);
  assert.match(source.credit, /Star Citizen Wiki/);
});

test('known class names give the game display names, in any case', () => {
  assert.equal(nameOfItem('behr_rifle_ballistic_01'), 'P4-AR Rifle');
  assert.equal(nameOfItem('KLWE_LaserRepeater_S3'), 'CF-337 Panther Repeater');
  assert.equal(nameOfItem('AEGS_Gladius'), 'Aegis Gladius');
  assert.equal(nameOfItem('aegs_gladius'), 'Aegis Gladius');
});

test('unknown or newer class names fall back to a tidied code, never a raw one', () => {
  assert.equal(nameOfItem('klwe_rifle_energy_99_mag'), 'Klaus & Werner rifle energy magazine');
  assert.equal(nameOfItem('  '), 'Unknown item');
  assert.equal(itemName('behr_rifle_ballistic_01', {}), 'Behring rifle ballistic');
});

test('every key is lower-case and every name is readable', () => {
  const table = names as ItemNames;
  for (const [k, v] of Object.entries(table)) {
    assert.equal(k, k.toLowerCase(), k);
    assert.ok(v && !/PLACEHOLDER|^@/.test(v), k);
  }
});
