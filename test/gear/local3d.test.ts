/** The words beside the 3D button and the pictures of items in 2D. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { gearPictures } from '../../electron/modules/gear-pictures';
import { figureStatus, forSite, gigabytes, LOCAL3D_OFF, MIN_FREE_DISK_BYTES, missingToBegin, noRoomToBuild, sizeWords, stopsWhatRuns, WAIT_BELOW_BYTES, waitStatus, type Local3dState } from '../../shared/local3d';

const on: Local3dState = { ...LOCAL3D_OFF, offered: true, yes: true, on: true, found: true, free: 100e9 };

test('the status beside a figure: only with 3D on and something of it missing', () => {
  assert.equal(figureStatus({ ...on, on: false }, { total: 8, pending: 5, own: true }), null);
  assert.equal(figureStatus(on, { total: 8, pending: 0, own: true }), null);
  assert.deepEqual(figureStatus(on, { total: 8, pending: 5, own: true }), { words: 'Building your gear', number: '3 of 8', done: 3 / 8, kind: 'building' });
  assert.equal(figureStatus(on, { total: 8, pending: 5, own: false })!.words, 'Building this gear');
});

test('every reason to wait has its words; a line only where something is measured', () => {
  const at = (why: Local3dState['why'], free = 100e9) => figureStatus({ ...on, why, free }, { total: 4, pending: 2, own: true })!;
  assert.deepEqual(at('game'), { words: 'Waits until the game is closed', done: 0.5, kind: 'waits' });
  assert.equal(at('update').words, 'Waits for the game update');
  assert.equal(at('memory').words, 'Waits for free memory');
  assert.deepEqual([at('disk', 2e8).words, at('disk', 2e8).number], ['Waits for disk space', '0.3 GB more']);
  assert.deepEqual([at('paused').words, at('paused').kind], ['Paused', 'paused']);
  assert.deepEqual(at('helper'), { words: "3D can't be built on this PC", kind: 'wrong' });
  assert.deepEqual(at('nogame'), { words: "Star Citizen wasn't found", kind: 'wrong' });
  assert.equal(waitStatus('disk', WAIT_BELOW_BYTES - 1e7).number, '0.1 GB more', 'never less than is needed');
  assert.equal(waitStatus('disk', 9e8).number, undefined, 'a disk that ran full above the floor: no figure to give');
});

test('2 GB to begin, 500 MB to go on', () => {
  assert.equal(gigabytes(missingToBegin(1.9e9), true), '0.1 GB');
  assert.equal(missingToBegin(MIN_FREE_DISK_BYTES), 0);
  assert.equal(missingToBegin(6e8, 8e8), 0, 'much is built already: only the floor');
  assert.equal(missingToBegin(6e8, 1e8), 1.4e9, 'little is built: as at the start');
  assert.equal(noRoomToBuild(WAIT_BELOW_BYTES), false);
  assert.equal(noRoomToBuild(WAIT_BELOW_BYTES - 1), true);
  assert.equal(stopsWhatRuns('disk'), false);
  assert.equal(stopsWhatRuns('game'), true);
  assert.equal(stopsWhatRuns(null), false);
});

test('sizes', () => {
  assert.equal(gigabytes(1.29e9), '1.2 GB');
  assert.equal(gigabytes(1.71e9, true), '1.8 GB');
  assert.equal(sizeWords(310e6), '310 MB');
  assert.equal(sizeWords(1.25e9), '1.2 GB');
});

const PICTURE = new Uint8Array([1, 2, 3, 4]);
const SUM = createHash('sha256').update(PICTURE).digest('hex');

function server(log: string[], body: Uint8Array = PICTURE) {
  return (async (url: string) => {
    log.push(url);
    if (url.includes('?classes=')) {
      const files = [
        { body: 'shared', variant: 'lod0', url: '/api/gear-models/f/gun.lod0.000000000000.bin', sha256: 'x' },
        { body: 'shared', variant: 'view-001', url: `/api/gear-models/f/gun.view-001.${SUM.slice(0, 12)}.webp`, sha256: SUM },
      ];
      return new Response(JSON.stringify({ items: { made_up_rifle_01: { slot: 'gun', files } } }));
    }
    return new Response(body);
  }) as unknown as typeof fetch;
}

test('pictures: only the picture is fetched, never a model, and it is kept', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-pic-'));
  const log: string[] = [];
  const pictures = gearPictures({ base: 'https://made.up', dir, warn: () => {}, fetch: server(log) });
  const [a, b] = await Promise.all([pictures.picture('Made_Up_Rifle_01'), pictures.picture('made_up_rifle_02')]);
  assert.deepEqual([...a!], [...PICTURE]);
  assert.equal(b, null);
  assert.equal(log.filter((u) => u.includes('?classes=')).length, 1, 'asked together');
  assert.equal(log.some((u) => u.endsWith('.bin')), false);
  await pictures.picture('made_up_rifle_01');
  assert.equal(log.length, 2);
  // without the server, the next run draws what it kept
  const offline = gearPictures({ base: 'https://made.up', dir, warn: () => {}, fetch: (async () => Promise.reject(Error('offline'))) as unknown as typeof fetch });
  assert.deepEqual([...(await offline.picture('made_up_rifle_01'))!], [...PICTURE]);
  await fs.rm(dir, { recursive: true, force: true });
});

test('a picture that is not the expected one is neither given nor kept, and no odd name is asked for', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-pic-'));
  const log: string[] = [];
  const pictures = gearPictures({ base: 'https://made.up', dir, warn: () => {}, fetch: server(log, new Uint8Array([9])) });
  assert.equal(await pictures.picture('made_up_rifle_01'), null);
  assert.deepEqual((await fs.readdir(dir)).filter((f) => f.endsWith('.webp')), []);
  assert.equal(await pictures.picture('../x'), null);
  assert.equal(await pictures.picture(7), null);
  await fs.rm(dir, { recursive: true, force: true });
});

test('the website is told nothing about the drive', () => {
  assert.deepEqual(Object.keys(forSite({ ...on, space: 5, free: 6, drive: 'C:' })).sort(), ['current', 'found', 'offered', 'on', 'progress', 'why', 'yes']);
});
