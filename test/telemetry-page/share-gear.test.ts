import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveGear } from '../../shared/telemetry/live-gear';
import { camTick, isShared, shareColumns, sharePatch, tickPatch } from '../../shared/sharing-grid';
import type { LiveKit } from '../../electron/modules/kit-store';

const item = (cls: string, lost = false) => ({ cls, name: 'Made-up name', lost });
const kit = (o: Partial<LiveKit>): LiveKit => ({ slots: {}, helmetAt: 'head', handFrom: null, lost: false, fullAt: null, injuries: {}, ...o });

test('gear sent: class names and documented fields only', () => {
  const g = liveGear(kit({ slots: { helmet: item('Test_Helmet_01'), core: item('test_core'), legs: null, primary1: item('test_123456789012'), hand: null }, helmetAt: 'belt', injuries: { armL: { tier: 2, at: '2031-03-04T10:00:00Z' } } }));
  assert.deepEqual(g, { slots: { helmet: 'test_helmet_01', core: 'test_core' }, helmetAt: 'belt', hand: null, injuries: { armL: 2 } });
});

test('gear sent: a drawn gun is listed where it was carried, with the hand pointing there', () => {
  assert.deepEqual(liveGear(kit({ slots: { primary1: null, hand: item('test_rifle') }, handFrom: 'primary1' })), { slots: { primary1: 'test_rifle' }, hand: 'primary1' });
  assert.equal(liveGear(kit({ slots: { hand: item('test_rifle') } })), undefined, 'from nowhere known: not guessed');
});

test('gear sent: nothing known sends nothing, and no report is never "nobody hurt"', () => {
  assert.equal(liveGear(kit({})), undefined);
  assert.equal(liveGear(kit({ slots: { core: item('test_core') } }))!.injuries, undefined);
  assert.equal(liveGear(kit({ slots: { core: item('test_core', true) }, lost: true })), undefined, 'left on the body');
});

test('sharing grid: gear column only with a server that knows it; a party tick names no org', () => {
  assert.ok(!shareColumns({}).some((c) => c.id === 'gear'));
  assert.deepEqual(shareColumns({ gear: { orgs: [], party: false } }).at(-1), { id: 'gear', label: 'Gear and injuries' });
  const side = { orgs: ['AAA'], party: false };
  assert.deepEqual(sharePatch('gear', side, { party: true }, true), { gear: { party: true } });
  assert.deepEqual(sharePatch('gear', side, { org: 'BBB' }, true), { gear: { orgs: ['AAA', 'BBB'], party: false } });
  assert.deepEqual(sharePatch('gear', side, { org: 'AAA' }, false), { gear: { orgs: [], party: false } });
});

test('gear goes with live telemetry: ticked together, and off where telemetry is off', () => {
  const sharing = { telemetry: { orgs: ['AAA'], party: false }, gear: { orgs: ['AAA'], party: true } };
  assert.equal(isShared(sharing, 'gear', { party: true }), false, 'stored, but nothing goes to the party');
  assert.equal(isShared(sharing, 'gear', { org: 'AAA' }), true);
  assert.deepEqual(tickPatch(sharing, 'gear', { party: true }, true), { gear: { party: true }, telemetry: { party: true } });
  assert.deepEqual(tickPatch(sharing, 'gear', { org: 'BBB' }, true), { gear: { orgs: ['AAA', 'BBB'], party: true }, telemetry: { orgs: ['AAA', 'BBB'], party: false } });
  assert.deepEqual(tickPatch(sharing, 'telemetry', { org: 'AAA' }, false), { telemetry: { orgs: [], party: false }, gear: { orgs: [], party: true } });
  assert.deepEqual(tickPatch(sharing, 'telemetry', { party: true }, false), { telemetry: { party: false } }, 'gear shown off already: left alone');
  assert.deepEqual(tickPatch({ telemetry: { orgs: [], party: true } }, 'telemetry', { party: true }, false), { telemetry: { party: false } }, 'a server without gear');
});

test('body-cam boxes: unread is unknown, never off', () => {
  assert.equal(camTick(null, { party: true }), null);
  assert.equal(camTick(null, { org: 'TEST' }), null);
  const cam = { enabled: true, orgs: ['TEST'], party: true };
  assert.equal(camTick(cam, { party: true }), true);
  assert.equal(camTick(cam, { org: 'TEST' }), true);
  assert.equal(camTick({ ...cam, enabled: false }, { party: true }), false);
});
