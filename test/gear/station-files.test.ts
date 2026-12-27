import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stationAnswer, stationDir } from '../../electron/modules/station-files';

test('built stations are served only in development, and only what the list names', () => {
  assert.equal(stationDir(true, { VOIDLOG_STATION_DIR: '/x' }), null);
  assert.equal(stationDir(false, {}), null);
  assert.equal(stationDir(false, { VOIDLOG_STATION_DIR: '/x' }), '/x');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-station-'));
  try {
    assert.equal(stationAnswer(dir, '/api/map-bodies'), null); // nothing built: the server's answer
    fs.writeFileSync(path.join(dir, 'publish.json'), JSON.stringify({ version: 1, bodies: { place: { far: { file: 'place.far.0a.bin', bytes: 3 } } } }));
    fs.writeFileSync(path.join(dir, 'place.far.0a.bin'), 'abc');
    fs.writeFileSync(path.join(dir, 'other.bin'), 'x');
    const listed = JSON.parse(String(stationAnswer(dir, '/api/map-bodies')!.body));
    assert.deepEqual(listed.bodies.place.files.far, { url: '/api/map-bodies/f/place.far.0a.bin', bytes: 3 });
    assert.equal(String(stationAnswer(dir, '/api/map-bodies/f/place.far.0a.bin')!.body), 'abc');
    for (const bad of ['/api/map-bodies/f/other.bin', '/api/map-bodies/f/publish.json', '/api/map-bodies/f/../publish.json', '/api/starmap/people']) assert.equal(stationAnswer(dir, bad), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
