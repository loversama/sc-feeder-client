import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { enableKeyInCfgFile } from '../../electron/modules/telemetry/cfg-write';
import { cfgFlag, enableCfgFlag, TELEMETRY_CFG_KEY as KEY } from '../../electron/modules/telemetry/user-cfg';

const quiet = { warn: () => {}, error: () => {} };
const LINE = `${KEY}=1`;
/** A temp folder of our own: never the game's. */
function folder(): { dir: string; cfg: string; done(): void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-cfg-'));
  return {
    dir,
    cfg: path.join(dir, 'user.cfg'),
    done() {
      fs.chmodSync(dir, 0o755);
      for (const f of fs.readdirSync(dir)) fs.chmodSync(path.join(dir, f), 0o644);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
// on Windows this is the real read-only attribute
const readOnly = (p: string) => (fs.statSync(p).mode & 0o200) === 0;
const rest = (dir: string) => fs.readdirSync(dir).sort();

test('asked to add it to a write-protected user.cfg: written, and write-protected again', async () => {
  const f = folder();
  fs.writeFileSync(f.cfg, 'r_VSync = 0\r\ncon_x=1\r\n');
  fs.chmodSync(f.cfg, 0o444);
  const r = await enableKeyInCfgFile(f.cfg, KEY, quiet, true);
  assert.equal(r.changed, true);
  assert.equal(r.byHand, undefined);
  assert.equal(fs.readFileSync(f.cfg, 'utf8'), `r_VSync = 0\r\ncon_x=1\r\n${LINE}\r\n`);
  assert.ok(readOnly(f.cfg), 'protection is back');
  assert.equal(fs.readFileSync(r.backup!, 'utf8'), 'r_VSync = 0\r\ncon_x=1\r\n');
  assert.ok(!readOnly(r.backup!), 'the backup is an ordinary file');
  assert.equal(rest(f.dir).length, 2, 'no half file left');
  f.done();
});

test('only the one line changes, and a second write makes a second backup', async () => {
  const f = folder();
  fs.writeFileSync(f.cfg, `a=1\n${KEY} = 0 ; mine\nb=2\n`);
  fs.chmodSync(f.cfg, 0o444);
  await enableKeyInCfgFile(f.cfg, KEY, quiet, true);
  assert.equal(fs.readFileSync(f.cfg, 'utf8'), `a=1\n${LINE} ; mine\nb=2\n`);
  await new Promise((r) => setTimeout(r, 5));
  await enableKeyInCfgFile(f.cfg, `${KEY}.more`, quiet, true);
  assert.equal(rest(f.dir).filter((n) => n.endsWith('.bak')).length, 2);
  assert.ok(readOnly(f.cfg));
  f.done();
});

test('switched on already: the file and its protection are not touched', async () => {
  const f = folder();
  fs.writeFileSync(f.cfg, `${LINE}\n`);
  fs.chmodSync(f.cfg, 0o444);
  const before = fs.statSync(f.cfg);
  const r = await enableKeyInCfgFile(f.cfg, KEY, quiet);
  assert.deepEqual(r, { path: f.cfg, changed: false });
  const after = fs.statSync(f.cfg);
  assert.equal(after.mtimeMs, before.mtimeMs);
  assert.equal(after.ctimeMs, before.ctimeMs);
  assert.deepEqual(rest(f.dir), ['user.cfg']);
  f.done();
});

test('no user.cfg yet: it is made, without a backup', async () => {
  const f = folder();
  const r = await enableKeyInCfgFile(f.cfg, KEY, quiet);
  assert.equal(r.changed, true);
  assert.equal(r.backup, undefined);
  assert.equal(fs.readFileSync(f.cfg, 'utf8'), `${LINE}\n`);
  assert.ok(!readOnly(f.cfg));
  f.done();
});

// a folder without write rights can only be made like this outside Windows
test('refused: the line to add comes back, the file is as before', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const f = folder();
  fs.writeFileSync(f.cfg, 'a=1\n');
  fs.chmodSync(f.cfg, 0o444);
  fs.chmodSync(f.dir, 0o555);
  const r = await enableKeyInCfgFile(f.cfg, KEY, quiet, true);
  assert.deepEqual(r, { path: f.cfg, changed: false, byHand: LINE, why: 'refused' });
  assert.equal(fs.readFileSync(f.cfg, 'utf8'), 'a=1\n');
  assert.ok(readOnly(f.cfg));
  f.done();
});

test('the write itself fails: protection back, content as before, nothing left over', async () => {
  const f = folder();
  fs.writeFileSync(f.cfg, 'a=1\n');
  fs.chmodSync(f.cfg, 0o444);
  const rename = fs.promises.rename;
  fs.promises.rename = async () => { throw Object.assign(new Error('held open'), { code: 'EPERM' }); };
  try {
    const r = await enableKeyInCfgFile(f.cfg, KEY, quiet, true);
    assert.equal(r.why, 'refused');
    assert.equal(r.byHand, LINE);
    assert.equal(r.changed, false);
  } finally {
    fs.promises.rename = rename;
  }
  assert.equal(fs.readFileSync(f.cfg, 'utf8'), 'a=1\n');
  assert.ok(readOnly(f.cfg));
  assert.deepEqual(rest(f.dir).filter((n) => n.endsWith('.tmp')), []);
  f.done();
});

test('a write-protected user.cfg is left alone unless the player asks', async () => {
  const f = folder();
  fs.writeFileSync(f.cfg, 'a=1\n');
  fs.chmodSync(f.cfg, 0o444);
  const before = fs.statSync(f.cfg);
  const r = await enableKeyInCfgFile(f.cfg, KEY, quiet);
  assert.deepEqual(r, { path: f.cfg, changed: false, byHand: LINE, why: 'read-only' });
  assert.equal(fs.statSync(f.cfg).ctimeMs, before.ctimeMs);
  assert.ok(readOnly(f.cfg));
  assert.deepEqual(rest(f.dir), ['user.cfg']);
  f.done();
});

test('one file that fails does not stop the others', async () => {
  const bad = folder();
  const good = folder();
  fs.mkdirSync(bad.cfg); // a folder where the file should be cannot be read or written
  const results = [];
  for (const p of [bad.cfg, good.cfg]) results.push(await enableKeyInCfgFile(p, KEY, quiet));
  assert.equal(results[0].why, 'refused');
  assert.equal(results[1].changed, true);
  fs.rmdirSync(bad.cfg);
  bad.done();
  good.done();
});

test('the line is seen however the game would take it', () => {
  for (const text of [LINE, `  ${KEY} = 1  `, `${KEY.toUpperCase()}=TRUE`, `${LINE};mine`, `${LINE} // mine`, `${LINE}//mine`, `${LINE}--mine`, `${LINE} # mine`, `\uFEFF${LINE}`, `a=1\r\n\t${KEY}\t=\t1\r\nb=2\r\n`]) {
    assert.ok(cfgFlag(text, KEY), JSON.stringify(text));
    assert.equal(enableCfgFlag(text, KEY).changed, false, JSON.stringify(text));
  }
  for (const text of ['', `${KEY}=0`, `; ${LINE}`, `${KEY}=10`, `${KEY}.more=1`]) assert.ok(!cfgFlag(text, KEY), JSON.stringify(text));
  assert.equal(enableCfgFlag(`\uFEFF${KEY}=0//x\n`, KEY).text, `\uFEFF${LINE}//x\n`);
});
