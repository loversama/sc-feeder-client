import test from 'node:test';
import assert from 'node:assert/strict';
import { counts, itemOf, ordered, shown, sorted } from '../../src/telemetry/overview/rules';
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
