import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flightWord, jumpText } from '../../src/telemetry/widgets/local-format';

test('a jump says its speed as a share of light speed, and nothing while it is not known', () => {
  assert.equal(jumpText(209_854_720), '0.70 c');
  for (const v of [null, undefined, 0]) assert.equal(jumpText(v), '');
});

test('the header says the speed with the jump, and the ship\'s own word outside one', () => {
  assert.equal(flightWord('In flight', { stage: 'travelling', speed: 209_854_720 }), 'In quantum · 0.70 c');
  assert.equal(flightWord('In flight', { stage: 'travelling', speed: null }), 'In quantum');
  assert.equal(flightWord('In flight', { stage: 'aligning', speed: null }), 'In flight');
  assert.equal(flightWord('Landed', null), 'Landed');
});
