/**
 * Tailwind makes a utility for every class it finds: a class of ours with such a name gets drawn on by it
 * (`ring` put a white frame round the ship).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { builtInLayout } from '../../src/telemetry/layout/views';

const DRAWING = ['ring', 'shadow', 'outline', 'border', 'blur', 'filter', 'underline', 'truncate', 'rounded'];
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.vue') ? [join(dir, e.name)] : []));

test('no class in the telemetry page is named like a utility that draws', () => {
  const found: string[] = [];
  for (const f of files(join('src', 'telemetry'))) {
    const source = readFileSync(f, 'utf8');
    const template = source.slice(source.indexOf('<template>'), source.lastIndexOf('</template>'));
    const names = [...template.matchAll(/(?<![:\w-])class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/));
    for (const m of template.matchAll(/:class="([^"]*)"/g)) {
      names.push(...[...m[1].matchAll(/'([^']*)'/g)].flatMap((q) => q[1].split(/\s+/)));
      names.push(...[...m[1].matchAll(/[{,]\s*([a-z][\w-]*)\s*(?=[:,}])/g)].map((k) => k[1]));
    }
    for (const n of names) if (DRAWING.includes(n)) found.push(`${f}: ${n}`);
  }
  assert.deepEqual(found, []);
});

test('your own vitals are on Pilot and Crew at every size, with and without the local data', () => {
  for (const view of ['pilot', 'crew'] as const)
    for (const size of ['narrow', 'small', 'medium', 'large', 'tall', 'tower', 'ultra'] as const)
      for (const local of [false, true]) assert.ok(builtInLayout(view, size, local).some((i) => i.id === 'vitals'), `${view} ${size} local=${local}`);
});
