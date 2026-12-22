import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProfileCacheFile, PROFILE_CACHE_MAX } from '../../electron/modules/profile-cache';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-22T12:00:00Z');
const entry = (ageDays = 0) => ({ data: { victimOrg: 'Made Up Org' } as any, lastFetched: NOW - ageDays * DAY });
const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vl-pc-')), 'profile-cache.json');
const open = (f: string, delayMs = 20) => new ProfileCacheFile(f, { delayMs, now: () => NOW });
const onDisk = (f: string) => Object.keys(JSON.parse(fs.readFileSync(f, 'utf8')));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('profile cache: saved a moment later, not at once, and read again by the next run', async () => {
  const f = file();
  const c = open(f);
  c.all().Qk_one = entry();
  c.changed();
  assert.equal(fs.existsSync(f), false);
  await sleep(150);
  assert.deepEqual(onDisk(f), ['Qk_one']);
  assert.deepEqual(Object.keys(open(f).all()), ['Qk_one']);
});

test('profile cache: quitting saves what is still waiting', () => {
  const f = file();
  const c = open(f, 60_000);
  c.all().Qk_one = entry();
  c.changed();
  c.flush();
  assert.deepEqual(onDisk(f), ['Qk_one']);
});

test('profile cache: old entries are dropped and only the newest are kept', () => {
  const f = file();
  const c = open(f);
  c.all().Qk_old = entry(31);
  for (let i = 0; i <= PROFILE_CACHE_MAX; i++) c.all()[`Qk_${i}`] = entry(i / 1000);
  c.changed();
  c.flush();
  const names = onDisk(f);
  assert.equal(names.length, PROFILE_CACHE_MAX);
  assert.ok(names.includes('Qk_0') && !names.includes(`Qk_${PROFILE_CACHE_MAX}`) && !names.includes('Qk_old'));
});

test('profile cache: a broken or half-written file is an empty cache, and is replaced', () => {
  for (const text of ['{"Qk_one":{"data":', 'null', '[1]', '{"Qk_bad":5}']) {
    const f = file();
    fs.writeFileSync(f, text);
    const c = open(f);
    assert.deepEqual(c.all(), {}, text);
    c.all().Qk_two = entry();
    c.changed();
    c.flush();
    assert.deepEqual(onDisk(f), ['Qk_two']);
  }
});

test('profile cache: moved out of the settings once, and kept there if the file cannot be written', () => {
  const f = file();
  let removed = 0;
  open(f).adopt({ Qk_one: entry() }, () => removed++);
  assert.deepEqual(onDisk(f), ['Qk_one']);
  assert.equal(removed, 1);
  open(f).adopt(undefined, () => removed++);
  assert.equal(removed, 1);

  const blocked = path.join(f, 'no-such-folder.json'); // its parent is a file
  const c = open(blocked);
  c.adopt({ Qk_two: entry() }, () => removed++);
  assert.equal(removed, 1);
  assert.deepEqual(Object.keys(c.all()), ['Qk_two']);
});
