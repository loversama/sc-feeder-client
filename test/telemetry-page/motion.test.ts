import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoHold, subject } from '../../src/telemetry/layout/motion';

test('Auto switches after 600 ms, and only after 2 s straight back to where it just was', () => {
  assert.equal(autoHold('foot', 'pilot', 100_000), 600);
  assert.equal(autoHold('pilot', 'pilot', 1500), 2000);
  assert.equal(autoHold('pilot', 'pilot', 4000), 600);
  assert.equal(autoHold('crew', 'pilot', 1500), 600); // on to a third view
});
test('panels about the same thing glide into each other', () => {
  assert.equal(subject('footvitals'), subject('vitals'));
  assert.equal(subject('foottrends'), subject('trends'));
  assert.equal(subject('timeline'), 'timeline');
});
