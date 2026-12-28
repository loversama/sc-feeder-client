/** Choices about people and orgs are kept per account. Run with: npm run test:telemetry-page */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountStore } from '../../src/telemetry/per-account';

function storage(start: Record<string, string> = {}) {
  const kept = new Map(Object.entries(start));
  return { kept, getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
}

test('A signs out, B signs in, A comes back', () => {
  const s = storage();
  accountStore(s, 'a').set('org', 'TESTA');
  assert.equal(accountStore(s, 'b').get('org'), null);
  assert.equal(accountStore(s, null).get('org'), null);
  accountStore(s, 'b').set('org', 'TESTB');
  accountStore(s, null).set('org', '');
  assert.equal(accountStore(s, 'a').get('org'), 'TESTA');
});

test('a choice from before goes to the first account that reads it, never to a guest', () => {
  const s = storage({ org: 'OLD' });
  assert.equal(accountStore(s, null).get('org'), null);
  assert.equal(accountStore(s, 'a').get('org'), 'OLD');
  assert.equal(accountStore(s, 'b').get('org'), null);
  assert.equal(accountStore(s, 'a').get('org'), 'OLD');
});
