/** A first start: what the game's files say, which passphrase is sent, and connecting without a restart. Made-up files. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassphraseChoice, readGamePassphrases, readGameSwitch } from '../../electron/modules/telemetry/passphrase';
import { cfgValue, PASSPHRASE_CFG_KEY } from '../../electron/modules/telemetry/user-cfg';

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

test('a refused passphrase makes room for the other one, and back', () => {
  let all: string[] = [];
  const choice = new PassphraseChoice(() => all);
  assert.equal(choice.get(), null);
  choice.refused();
  all = ['one', 'two'];
  assert.equal(choice.get(), 'two');
  choice.refused();
  assert.equal(choice.get(), 'one');
  all = ['one'];
  choice.refused();
  assert.equal(choice.get(), 'one');
});
