/** Which way a ship points: the game's heading first, then the camera where it can be the nose, then the way flown. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointing, type NoseMemory } from '../../shared/location/nose';

const at = (deg: number, up = 0) => ({ x: Math.cos((deg * Math.PI) / 180) * Math.cos((up * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180) * Math.cos((up * Math.PI) / 180), z: Math.sin((up * Math.PI) / 180) });

test('a real heading decides, whatever the camera and the way say', () => {
  assert.deepEqual(pointing({}, 0, 271, at(0), at(90)), { from: 'heading', heading: 271 });
});

test('no heading: the way flown, up and down too; with neither, nothing', () => {
  assert.deepEqual(pointing({}, 0, null, null, { x: 0, y: 0, z: -300 }), { from: 'path', dir: { x: 0, y: 0, z: -1 } });
  assert.equal(pointing({}, 0, null, at(0), null), null);
});

test('the camera is the nose while near the way, not while looking elsewhere', () => {
  assert.equal(pointing({}, 0, null, at(15), at(0))!.from, 'view');
  assert.equal(pointing({}, 0, null, at(80), at(0))!.from, 'path');
  assert.equal(pointing({}, 0, null, at(0, 40), at(0))!.from, 'path');
});

test('a camera held still that the way bends towards is the nose; one the way stays off is not', () => {
  const bend: NoseMemory = {}, stay: NoseMemory = {};
  assert.equal(pointing(bend, 0, null, at(60), at(0))!.from, 'path');
  assert.equal(pointing(stay, 0, null, at(60), at(0))!.from, 'path');
  assert.equal(pointing(bend, 4000, null, at(60), at(20))!.from, 'view');
  assert.equal(pointing(stay, 4000, null, at(60), at(1))!.from, 'path');
});

test('from camera to heading and back, each call says which', () => {
  const m: NoseMemory = {};
  assert.equal(pointing(m, 0, null, at(5), at(0))!.from, 'view');
  assert.equal(pointing(m, 1000, 90, at(5), at(0))!.from, 'heading');
  assert.equal(pointing(m, 2000, null, null, at(0))!.from, 'path');
});
