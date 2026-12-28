import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { autoHold, glides, startOf } from '../../src/telemetry/layout/motion';
import { BASE, motionOf } from '../../shared/themes/motion';

test('Auto switches after 600 ms, sooner when the ship is gone, and only after 2 s straight back', () => {
  assert.equal(autoHold('foot', 'pilot', 100_000), 600);
  assert.equal(autoHold('foot', 'pilot', 100_000, true), 300);
  assert.equal(autoHold('pilot', 'pilot', 1500), 2000);
  assert.equal(autoHold('pilot', 'pilot', 1500, true), 2000);
  assert.equal(autoHold('pilot', 'pilot', 4000), 600);
  assert.equal(autoHold('crew', 'pilot', 1500), 600); // on to a third view
});
test('a panel that stays glides when it is near, stands still under 4 px, and never flies across the page', () => {
  const page = { w: 1000, h: 1000 }, at = (x: number, y: number) => ({ x, y, w: 200, h: 200 });
  assert.deepEqual(glides(at(300, 0), at(0, 0), page), { x: 300, y: 0 });
  assert.equal(glides(at(3, 0), at(0, 0), page), null);
  assert.equal(glides(at(500, 0), at(0, 0), page), null);
});
test('every look keeps to the limits, and one without values of its own moves like Default', () => {
  const makers = fs.readdirSync('shared/themes/makers').filter((f) => f.endsWith('.ts')).map((f) => f.slice(0, -3));
  assert.ok(makers.length >= 17);
  for (const id of makers) {
    const m = motionOf(id);
    assert.ok(m.ms >= 150 && m.ms <= 250, `${id} ${m.ms}`);
    assert.ok(m.light <= m.ms && (m.from < 1 || m.special === 'shutter'), `${id}: lit when it stands`);
    assert.ok(Math.abs(m.x) <= 24 && Math.abs(m.y) <= 12 && Math.abs(m.scale - 1) <= 0.04, id);
  }
  assert.deepEqual(motionOf('nobody'), BASE);
  assert.deepEqual(motionOf(''), BASE);
});
test('panels come from the side they stand on', () => {
  const m = { ...BASE, x: 16, y: 0, sides: true as const };
  assert.equal(startOf(m, { x: 0, y: 0, w: 100, h: 1 }, { w: 1000 }), 'translate(-16px, 0px)');
  assert.equal(startOf(m, { x: 800, y: 0, w: 100, h: 1 }, { w: 1000 }), 'translate(16px, 0px)');
});
