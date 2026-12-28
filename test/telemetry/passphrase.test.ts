/** Telemetry passphrase: reading it from the game profile, sending it, rejection and regeneration. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import * as grpc from '@grpc/grpc-js';
import { TelemetryClient, loadTelemetryRoot, TELEMETRY_PACKAGE, TELEMETRY_SERVICE, isPassphraseRejected } from '../../electron/modules/telemetry/telemetry-client';
import { TelemetryService } from '../../electron/modules/telemetry/telemetry-service';
import { PASSPHRASE_WAITING } from '../../shared/telemetry/page-types';
import { parsePassphrase, readGamePassphrase, isLoopbackAddress } from '../../electron/modules/telemetry/passphrase';
import { dangerInfo } from '../../electron/modules/telemetry/game-control-catalog';
import { describeTransportError } from '../../electron/modules/telemetry/game-control';

const root = loadTelemetryRoot();
const T = (n: string) => root.lookupType(`${TELEMETRY_PACKAGE}.${n}`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 5000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await wait(20);
  assert.ok(ok(), 'condition not reached in time');
};
const attrs = (v: string) => `<Attributes Version="35">\r\n <Attr name="Other" value="x"/>\r\n <Attr name="GameTelemetryPassphrase" value="${v}"/>\r\n</Attributes>\r\n`;

/** A game that checks the passphrase the way 5.0.205 does. `pass: null` = older build, accepts anything. */
function protectedGame(opts: { pass: string | null }) {
  const seen: Array<string | undefined> = [];
  const open = new Set<any>();
  const def = (rpc: string, stream: boolean) => {
    const req = T(stream ? 'TelemetryStreamRequest' : `${rpc}Request`);
    const res = T(stream ? 'TelemetryStreamResponse' : `${rpc}Response`);
    return {
      path: `/${TELEMETRY_SERVICE}/${rpc}`, requestStream: false, responseStream: stream,
      requestSerialize: (o: any) => Buffer.from(req.encode(req.fromObject(o)).finish()), requestDeserialize: (b: Buffer) => req.toObject(req.decode(b)),
      responseSerialize: (o: any) => Buffer.from(res.encode(res.fromObject(o)).finish()), responseDeserialize: (b: Buffer) => res.toObject(res.decode(b)),
    };
  };
  const denied = { code: grpc.status.UNAUTHENTICATED, details: 'Missing or wrong telemetry passphrase.' };
  const check = (call: any) => {
    const h = call.metadata.get('authorization')[0] as string | undefined;
    seen.push(h);
    return opts.pass === null || h === `Bearer ${opts.pass}`;
  };
  const server = new grpc.Server();
  server.addService(
    { TelemetryStream: def('TelemetryStream', true), ListTriggerableActions: def('ListTriggerableActions', false), TriggerGameAction: def('TriggerGameAction', false) } as any,
    {
      TelemetryStream: (call: any) => {
        if (!check(call)) return void call.emit('error', denied);
        open.add(call);
        const t = setInterval(() => call.write({ actor: { vitals: { heart_rate: 70 } } }), 20);
        const stop = () => (clearInterval(t), open.delete(call));
        call.on('cancelled', stop);
        call.stop = stop;
      },
      ListTriggerableActions: (call: any, cb: any) => (check(call) ? cb(null, { actions: [{ action_name: 'v_lights', category: 'lights' }] }) : cb(denied)),
      TriggerGameAction: (call: any, cb: any) => (check(call) ? cb(null, { status: 'TRIGGER_GAME_ACTION_STATUS_OK' }) : cb(denied)),
    },
  );
  const regenerate = (pass: string) => {
    opts.pass = pass;
    for (const c of [...open]) (c.stop(), c.emit('error', denied));
  };
  return new Promise<{ address: string; seen: typeof seen; regenerate: typeof regenerate; close: () => void }>((resolve, reject) =>
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (e, port) =>
      e ? reject(e) : resolve({ address: `127.0.0.1:${port}`, seen, regenerate, close: () => server.forceShutdown() })),
  );
}

test('passphrase: parsed from attributes.xml', () => {
  assert.equal(parsePassphrase(attrs('alpha-bravo-charlie')), 'alpha-bravo-charlie');
  assert.equal(parsePassphrase(attrs('a&amp;b &#x41;&#66;')), 'a&b AB');
  assert.equal(parsePassphrase(`<Attr value='one two' name='GameTelemetryPassphrase' />`), 'one two');
  assert.equal(parsePassphrase(attrs('')), null);
  assert.equal(parsePassphrase(attrs('caf\u00e9')), null, 'not usable in a header');
  assert.equal(parsePassphrase(attrs('a&#10;b')), null, 'no header injection');
  assert.equal(parsePassphrase('<Attributes/>'), null);
  assert.equal(parsePassphrase('<Attr name="NotGameTelemetryPassphrase" value="no"/>'), null);
});

test('passphrase: read from the profile folder (any case), newest profile first, missing is null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-pass-'));
  try {
    assert.equal(readGamePassphrase(dir), null);
    const write = (profile: string, v: string, at: number) => {
      const d = path.join(dir, 'USER', 'Client', '0', 'Profiles', profile);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, 'attributes.xml'), attrs(v));
      fs.utimesSync(path.join(d, 'attributes.xml'), at, at);
    };
    write('default', 'old-words', 1000);
    write('second', 'new-words', 2000);
    write('third', '', 3000); // newest, but has no passphrase
    assert.equal(readGamePassphrase(dir), 'new-words');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('passphrase: sent on every RPC, and only to this PC', async () => {
  assert.ok(isLoopbackAddress('127.0.0.1:2942'));
  for (const a of ['10.0.0.5:2942', '127.0.0.1.evil.example:2942', '0.0.0.0:2942', '1127.0.0.1:2942']) assert.equal(isLoopbackAddress(a), false, a);
  let asked = 0;
  // Not a loopback name, yet refused at once on this PC. An address nothing answers (10.255.255.1) keeps its
  // socket connecting after close(), and the test run open until the system gives up.
  const remote = new TelemetryClient('0.0.0.0:1', root, () => (asked++, 'secret'));
  await assert.rejects(remote.listActions(50));
  remote.close();
  assert.equal(asked, 0, 'never read for a non-loopback address');

  const game = await protectedGame({ pass: 'right words' });
  const good = new TelemetryClient(game.address, root, () => 'right words');
  const bad = new TelemetryClient(game.address, root, () => null);
  try {
    assert.equal((await good.listActions()).length, 1);
    assert.equal((await good.triggerAction('v_lights')).status, 'TRIGGER_GAME_ACTION_STATUS_OK');
    assert.deepEqual(game.seen, ['Bearer right words', 'Bearer right words']);
    const err = await bad.listActions().catch((e) => e);
    assert.ok(isPassphraseRejected(err));
    assert.equal(game.seen[2], undefined);
    assert.match(describeTransportError(err).detail!, /passphrase/);
  } finally {
    good.close();
    bad.close();
    game.close();
  }
});

test('passphrase: refused, then picked up from the profile; a regenerated one reconnects; never logged', async () => {
  const game = await protectedGame({ pass: 'first-secret' });
  let current: string | null = null;
  const logs: string[] = [];
  const statuses: string[] = [];
  const svc = new TelemetryService({ address: game.address, retryMs: [40], passphrase: () => current, log: (_l, m) => logs.push(m) });
  svc.on('status', (s: string) => statuses.push(s));
  try {
    svc.start();
    await until(() => svc.status === 'passphrase_needed');
    assert.equal(svc.lastError, PASSPHRASE_WAITING);
    await until(() => svc.connectAttempts >= 4);
    assert.equal(logs.filter((l) => l.includes('passphrase')).length, 1, 'logged once, not per retry');
    assert.equal(statuses.filter((s) => s === 'passphrase_needed').length, 1);

    current = 'first-secret';
    await until(() => svc.status === 'streaming');
    assert.equal(svc.lastError, null);

    game.regenerate('second-secret');
    await until(() => svc.status === 'passphrase_needed');
    current = 'second-secret';
    await until(() => svc.status === 'streaming');
    const everything = JSON.stringify([logs, svc.lastError, svc.recentEvents, svc.logHints]);
    assert.ok(!/first-secret|second-secret/.test(everything));
  } finally {
    svc.stop();
    game.close();
  }
});

test('passphrase: http_proxy variables never reroute the local call', async () => {
  const proxied: string[] = [];
  const proxy = http.createServer();
  proxy.on('connect', (req, socket) => (proxied.push(req.url ?? ''), socket.destroy()));
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  const names = ['grpc_proxy', 'https_proxy', 'http_proxy', 'no_proxy', 'no_grpc_proxy', 'NO_PROXY'];
  const saved = names.map((n) => [n, process.env[n]] as const);
  const game = await protectedGame({ pass: 'right words' });
  for (const n of names) delete process.env[n];
  for (const n of ['grpc_proxy', 'https_proxy', 'http_proxy']) process.env[n] = url;
  const client = new TelemetryClient(game.address, root, () => 'right words');
  try {
    assert.equal((await client.listActions()).length, 1);
    assert.deepEqual(proxied, []);
  } finally {
    for (const [n, v] of saved) v === undefined ? delete process.env[n] : (process.env[n] = v);
    client.close();
    game.close();
    proxy.close();
  }
});

test('passphrase: a game without one (older build) still connects', async () => {
  const game = await protectedGame({ pass: null });
  const svc = new TelemetryService({ address: game.address, retryMs: [40], passphrase: () => null });
  try {
    svc.start();
    await until(() => svc.status === 'streaming');
    assert.equal(game.seen[0], undefined);
  } finally {
    svc.stop();
    game.close();
  }
});

test('game control: jettisoning cargo needs hold-to-confirm', () => {
  assert.equal(dangerInfo('v_jettison_volatile_cargo').dangerous, true);
});
