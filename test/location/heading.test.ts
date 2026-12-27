import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FROZEN_MS, HEADING_FRESH_MS, headingToTrust } from '../../shared/location/heading';
import { motionOf } from '../../electron/modules/location/motion';

const near = { heading: 114.6, altitude: 1200, radarAltitude: null, ageMs: 100, quantum: false, sameMs: 0 };

test('a heading counts with a fresh height, outside quantum travel, while it is not stuck', () => {
  assert.equal(headingToTrust(near), 114.6);
  assert.equal(headingToTrust({ ...near, altitude: null, radarAltitude: 3 }), 114.6);
  assert.equal(headingToTrust({ ...near, altitude: null }), null, 'open space');
  assert.equal(headingToTrust({ ...near, ageMs: HEADING_FRESH_MS }), null);
  assert.equal(headingToTrust({ ...near, quantum: true }), null);
  assert.equal(headingToTrust({ ...near, sameMs: FROZEN_MS }), null);
});

test('stuck: the very same value for 3 s while flying, not while standing', () => {
  let heading = 90, speed = 0;
  const state = { sections: () => [{ name: 'vehicle', ageMs: 0, value: { state: { flight: { instruments: { heading, speed, altitude: 500 } } } } }] };
  const at = (ms: number) => motionOf(state, ms, false)!.heading;
  assert.equal(at(0), 90);
  assert.equal(at(60_000), 90, 'standing still');
  speed = 200;
  assert.equal(at(61_000), 90, 'just taken off');
  assert.equal(at(61_000 + FROZEN_MS - 1), 90);
  assert.equal(at(61_000 + FROZEN_MS), null);
  heading = 90.001;
  assert.equal(at(70_000), 90.001, 'it moves again');
});
