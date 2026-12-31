/** What the sign-in window says when a sign-in fails. Run with: npm run test:login */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reasonOf, reasonOfError, signInWords } from '../../shared/sign-in-words';

test('a refusal by the server', () => {
  assert.equal(reasonOf(401, true), 'wrong');
  assert.equal(reasonOf(401, false), 'failed'); // through the browser nobody typed a password here
  assert.equal(reasonOf(429, true), 'too-many');
  assert.equal(reasonOf(429, false), 'too-many');
  assert.equal(reasonOf(502, true), 'busy');
  assert.equal(reasonOf(403, true), 'failed');
});

test('no answer', async () => {
  const refused = await fetch('http://127.0.0.1:1/').catch((e) => e);
  assert.equal(reasonOfError(refused), 'no-connection');
  assert.equal(reasonOfError(new DOMException('late', 'TimeoutError')), 'busy');
  assert.equal(reasonOfError(new SyntaxError('Unexpected token <')), 'failed');
  assert.equal(reasonOfError(null), 'failed');
});

test('always our own words', () => {
  assert.equal(signInWords('constructor'), signInWords('failed'));
  assert.equal(signInWords(undefined), signInWords('failed'));
  assert.equal(signInWords('<b>'), signInWords('failed'));
});
