import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Store from '../../electron/modules/settings-store';
import * as mod from '../../electron/modules/settings-store';

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vl-store-'));
const open = <T extends Record<string, any>>(cwd: string, o: object = {}) => new Store<T>({ cwd, projectVersion: '1.0.0', ...o } as any);
const onDisk = (cwd: string) => JSON.parse(fs.readFileSync(path.join(cwd, 'config.json'), 'utf8'));

test('reading a setting does not read the file again', () => {
  const s = open<{ on: boolean }>(dir());
  s.set('on', true);
  s.get('on');
  const before = mod.diskReads;
  for (let i = 0; i < 1000; i++) assert.equal(s.get('on'), true);
  assert.equal(mod.diskReads, before);
});

test('two stores on one file see each other and never undo each other', () => {
  const cwd = dir();
  const a = open<any>(cwd, { schema: { size: { type: 'number', default: 3 } } });
  const b = open<any>(cwd, { defaults: { bounds: { w: 1 } } });
  assert.equal(a.get('size'), 3);
  a.set('x', 1);
  assert.equal(b.get('x'), 1);
  b.set('y', 2);
  a.set('x', 5);
  b.set('bounds', { w: 9 });
  assert.deepEqual(onDisk(cwd), { size: 3, bounds: { w: 9 }, x: 5, y: 2 });
  b.delete('size');
  b.get('x');
  assert.equal(a.get('size'), 3, 'its own default, although the other one read first');
});

test('what comes out is a copy', () => {
  const cwd = dir();
  const s = open<any>(cwd);
  s.set('list', [1, 2]);
  s.get('list').push(3);
  assert.deepEqual(s.get('list'), [1, 2]);
  const given = { a: 1 };
  s.set('given', given);
  given.a = 2;
  assert.deepEqual(s.get('given'), { a: 1 });
});

test('a refused value changes nothing; nested keys, has, delete, clear and fallbacks work', () => {
  const cwd = dir();
  const s = open<any>(cwd, { schema: { n: { type: 'number', default: 1 }, deep: { type: 'object', properties: { v: { type: 'number' } } } } });
  s.set('deep.v', 4);
  assert.throws(() => s.set('deep.v', 'text'));
  assert.throws(() => s.set('n', 'text'));
  assert.deepEqual([s.get('n'), s.get('deep.v'), s.get('none'), s.get('none', 7), s.get('deep.none', 8), s.has('deep.v'), s.has('zz')], [1, 4, undefined, 7, 8, true, false]);
  s.delete('deep.v');
  assert.equal(s.get('deep.v'), undefined);
  s.clear();
  assert.deepEqual(onDisk(cwd), { n: 1 });
});

test('a damaged file starts empty when asked to', () => {
  const cwd = dir();
  fs.writeFileSync(path.join(cwd, 'config.json'), '{"a":');
  assert.equal(open<any>(cwd, { clearInvalidConfig: true, defaults: { a: 1 } }).get('a'), 1);
});

test('no module opens a plain electron-store', () => {
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.ts') ? [path.join(d, e.name)] : []));
  assert.deepEqual(walk('electron').filter((f) => !f.endsWith('settings-store.ts') && /from ['"]electron-store['"]/.test(fs.readFileSync(f, 'utf8'))), []);
});

const file = (cwd: string) => path.join(cwd, 'config.json');
const aside = (cwd: string) => fs.readdirSync(cwd).filter((f) => f.startsWith('config.damaged-'));
const wait = () => new Promise((r) => setTimeout(r, 1200));

test('a damaged file is set aside and the last good copy is used', async () => {
  const cwd = dir();
  open<any>(cwd).set('telemetryShare', false);
  await wait();
  fs.writeFileSync(file(cwd), '{"telemetryShare": fal');
  const s = open<any>(cwd, { defaults: { telemetryShare: true } });
  assert.equal(s.get('telemetryShare'), false);
  assert.equal(aside(cwd).length, 1);
  assert.equal(fs.readFileSync(path.join(cwd, aside(cwd)[0]), 'utf8'), '{"telemetryShare": fal');
});

test('no good copy: defaults, but a switch the damaged text still says is off stays off', () => {
  const cwd = dir();
  fs.writeFileSync(file(cwd), '{\n\t"telemetryShare": false,\n\t"size": 9, "bodycamEn');
  const s = open<any>(cwd, { defaults: { telemetryShare: true, telemetryEnabled: true, size: 3 } });
  assert.deepEqual([s.get('telemetryShare'), s.get('telemetryEnabled'), s.get('size'), s.get('bodycamEnabled')], [false, true, 3, undefined]);
  assert.equal(aside(cwd).length, 1);
});

test('a value the schema refuses counts as damage; an empty file too', () => {
  for (const text of ['{"n":"text"}', '']) {
    const cwd = dir();
    fs.writeFileSync(file(cwd), text);
    assert.equal(open<any>(cwd, { schema: { n: { type: 'number', default: 1 } } }).get('n'), 1);
    assert.equal(aside(cwd).length, 1);
  }
});

test('only the settings file has a copy', async () => {
  const cwd = dir();
  open<any>(cwd, { name: 'auth-state' }).set('token', 'x');
  await wait();
  assert.equal(fs.readdirSync(cwd).some((f) => f.includes('good')), false);
});
