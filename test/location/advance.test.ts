import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, type Advanced } from '../../shared/location/advance';
import { groundDistance, step } from '../../shared/location/geo';
import cases from '../../shared/location/advance-cases.json';

test('the worked cases: what app, server and map all come to', () => {
  assert.equal(cases.length, 20);
  for (const c of cases as { name: string; seconds: number; position: Advanced; result: Advanced }[]) {
    const got = advance(c.position, c.seconds) as Record<string, unknown>;
    assert.deepEqual(Object.keys(got).sort(), Object.keys(c.result).sort(), c.name);
    for (const [k, v] of Object.entries(c.result)) {
      if (typeof v === 'number') assert.ok(Math.abs((got[k] as number) - v) < 1e-5, `${c.name}: ${k} ${got[k]} ${v}`);
      else assert.equal(got[k], v, `${c.name}: ${k}`);
    }
  }
});

test('the same great circle as the rest of the app, and in one step or many much the same place', () => {
  const p: Advanced = { radius: 300_000, lat: 40, lon: 50, alt: 1000, speed: 200, course: 60, drift: 2, error: 30 };
  const one = advance(p, 10);
  assert.ok(groundDistance({ lat: one.lat!, lon: one.lon! }, step({ lat: 40, lon: 50 }, 60, 2000, 301_000), 301_000) < 0.001);
  let many = p;
  for (let i = 0; i < 100; i++) many = advance(many, 0.1);
  assert.ok(groundDistance({ lat: many.lat!, lon: many.lon! }, { lat: one.lat!, lon: one.lon! }, 301_000) < 5);
  assert.ok(Math.abs(many.error - one.error) < 0.001);
});
