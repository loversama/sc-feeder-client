import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * `scrollbar-width: thin` switches off the app's own ::-webkit-scrollbar style, and without a colour the system
 * draws its light bar. The test reads the sources: a hidden window shows no scroll bars to look at.
 */
test('every thin scroll bar in the telemetry pages has its colour beside it', () => {
  let found = 0;
  const bare: string[] = [];
  for (const name of readdirSync('src/telemetry', { recursive: true, encoding: 'utf8' })) {
    if (!/\.(vue|css)$/.test(name)) continue;
    // one CSS rule at a time: what stands between a pair of braces
    for (const [rule] of readFileSync(join('src/telemetry', name), 'utf8').matchAll(/\{[^{}]*\}/g)) {
      if (!/scrollbar-width:\s*thin/.test(rule)) continue;
      found++;
      if (!/scrollbar-color:/.test(rule)) bare.push(`${name}: ${rule.trim()}`);
    }
  }
  assert.ok(found > 0, 'the sources were read');
  assert.deepEqual(bare, []);
});
