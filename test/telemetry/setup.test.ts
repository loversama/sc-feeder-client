/** A first start: what the game's files say, which passphrase is sent, and connecting without a restart. Made-up files. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import grpc from '@grpc/grpc-js';
import { gameFilesStamp, PassphraseChoice, readGamePassphrases, readGameSetup, readGameSwitch } from '../../electron/modules/telemetry/passphrase';
import { cfgValue, PASSPHRASE_CFG_KEY } from '../../electron/modules/telemetry/user-cfg';
import { EAGER_FOR_MS, TelemetryService } from '../../electron/modules/telemetry/telemetry-service';

const install = () => fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-setup-'));
const profile = (dir: string, name: string, attrs: Record<string, string>, mtime = 1000) => {
  const folder = path.join(dir, 'user', 'client', '0', 'Profiles', name);
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'attributes.xml');
  fs.writeFileSync(file, `<Attributes>\r\n${Object.entries(attrs).map(([k, v]) => ` <Attr name="${k}" value="${v}"/>`).join('\r\n')}\r\n</Attributes>`);
  fs.utimesSync(file, mtime, mtime);
};

test('the line in user.cfg', () => {
  assert.equal(cfgValue('a=1\r\n server.game.telemetry.passphrase = "two words" \r\n', PASSPHRASE_CFG_KEY), 'two words');
  assert.equal(cfgValue('server.game.telemetry.passphrase=\nx=1', PASSPHRASE_CFG_KEY), null);
  assert.equal(cfgValue('; server.game.telemetry.passphrase=old', PASSPHRASE_CFG_KEY), null);
});

test('a new install has neither; the switch and both passphrases are read as they appear', () => {
  const dir = install();
  try {
    assert.deepEqual([readGameSwitch(dir), readGamePassphrases(dir)], [false, []]);
    profile(dir, 'default', { GameTelemetryEnabled: '1' });
    assert.deepEqual([readGameSwitch(dir), readGamePassphrases(dir)], [true, []]);
    fs.writeFileSync(path.join(dir, 'user.cfg'), 'server.game.telemetry.passphrase=from cfg\n');
    profile(dir, 'default', { GameTelemetryEnabled: '1', GameTelemetryPassphrase: 'from game' });
    assert.deepEqual(readGamePassphrases(dir), ['from game', 'from cfg']);
    // the profile last written counts
    profile(dir, 'other', { GameTelemetryEnabled: '0' }, 2000);
    assert.equal(readGameSwitch(dir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the switch in user.cfg only, in the profile only, both, neither', () => {
  const cases: Array<[string | null, Record<string, string> | null, boolean]> = [
    ['server.game.telemetry.enabled=1', null, true],
    [null, { GameTelemetryEnabled: '1' }, true],
    ['server.game.telemetry.enabled=1', { GameTelemetryEnabled: '1' }, true],
    [null, null, false],
  ];
  for (const [cfg, attrs, on] of cases) {
    const dir = install();
    try {
      if (cfg) fs.writeFileSync(path.join(dir, 'user.cfg'), cfg);
      if (attrs) profile(dir, 'default', attrs);
      assert.equal(readGameSetup(dir).on, on, `${cfg} ${JSON.stringify(attrs)}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('a broken or unreadable profile says nothing and throws nothing', () => {
  const dir = install();
  try {
    profile(dir, 'default', {});
    const file = path.join(dir, 'user', 'client', '0', 'Profiles', 'default', 'attributes.xml');
    fs.writeFileSync(file, '<Attributes><Attr name="GameTelemetryPassphrase" va');
    assert.deepEqual(readGameSetup(dir), { on: false, passphrase: false });
    // cannot be read at all, like a file the game holds open
    fs.rmSync(file);
    fs.mkdirSync(file);
    assert.deepEqual(readGameSetup(dir), { on: false, passphrase: false });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the stamp changes when a file is written, and only then', () => {
  const dir = install();
  try {
    profile(dir, 'default', { GameTelemetryEnabled: '0' });
    const before = gameFilesStamp(dir);
    assert.equal(gameFilesStamp(dir), before);
    profile(dir, 'default', { GameTelemetryEnabled: '1' }, 2000);
    assert.notEqual(gameFilesStamp(dir), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('refused passphrases take turns; after three rounds and a minute the game\'s own stays; a new one starts over', () => {
  let all = ['one', 'two'];
  let now = 0;
  const choice = new PassphraseChoice(() => all, () => now);
  const sent: Array<string | null> = [];
  for (let i = 0; i < 8; i++) {
    sent.push(choice.get());
    choice.refused();
    now += 1500;
  }
  // three rounds are over, the minute is not: still taking turns, nothing to tell
  assert.deepEqual(sent, ['one', 'two', 'one', 'two', 'one', 'two', 'one', 'two']);
  assert.equal(choice.stuck, false);
  now = 59_999;
  assert.equal(choice.stuck, false);
  now = 60_000;
  assert.equal(choice.stuck, true);
  assert.equal(choice.get(), 'one');
  all = ['three', 'two'];
  assert.equal(choice.get(), 'three');
  assert.equal(choice.stuck, false);
  // a minute alone is not enough
  choice.refused();
  now = 500_000;
  assert.equal(choice.stuck, false);
});

test('a connection starts the count and the minute over', () => {
  let now = 0;
  const choice = new PassphraseChoice(() => ['one'], () => now);
  choice.get();
  for (let i = 0; i < 3; i++) choice.refused();
  choice.accepted();
  now = 100_000;
  choice.refused();
  assert.equal(choice.stuck, false);
});

test('tries are quick while the game runs, not for ever, and at once when its files change', async () => {
  let now = 0;
  let files = 'a';
  const ends: Array<(e?: Error) => void> = [];
  const svc = new TelemetryService({
    retryMs: [60_000],
    now: () => now,
    eager: () => true,
    gameFiles: () => files,
    passphraseStuck: () => false,
    clientFactory: () => ({ openStream: (_f: unknown, end: (e?: Error) => void) => (ends.push(end), { cancel() {} }), close() {} }),
  });
  const refuse = () => ends.at(-1)!(Object.assign(new Error('no'), { code: grpc.status.UNAUTHENTICATED }));
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  svc.start();
  refuse();
  await wait(1700);
  assert.equal(ends.length, 2, 'again after the short wait');
  now = EAGER_FOR_MS + 1;
  refuse();
  await wait(2500);
  assert.equal(ends.length, 2, 'the old pace after five minutes');
  files = 'b';
  await wait(2500);
  assert.equal(ends.length, 3, 'at once when the files change');
  await svc.stop();
});
