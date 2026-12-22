import { test } from 'node:test';
import assert from 'node:assert/strict';
import { builtInLayout } from '../../src/telemetry/layout/views';
import { SIZE_ORDER } from '../../src/telemetry/layout/grid';
import { buildRow } from '../../shared/telemetry/live-model';
import { heartState, panelTone, vitalList } from '../../shared/telemetry/vitals';
import { BEAT, R_AT, GAP, TAIL, beatRate, beatsFor, coverGradient, heartTrace, stepsPerSecond, pulseScale, tracePath, tracePoints, yAt } from '../../shared/telemetry/heart-trace';

const NOW = Date.parse('2026-01-01T12:00:00Z');
const row = (vitals: object, events: any[] = [], ageMs = 0) =>
  buildRow({ userId: 'u', clientId: '', snapshot: { actor: { vitals } }, capturedAt: '', receivedAt: new Date(NOW - ageMs).toISOString() }, { now: NOW, events });
const full = { current: 100, max: 100 };

test('one beat on screen per real beat', () => {
  // the animations are built at one beat a second
  assert.equal(beatRate(60), 1);
  assert.equal(beatRate(150), 2.5);
  // the rate is kept in bounds; the number shown is not
  assert.equal(beatRate(5), 0.5);
  assert.equal(beatRate(900), 220 / 60);
  assert.equal(heartState(row({ heart_rate: 900 })).bpm, 900);
});

test('the head follows the line', () => {
  const p = tracePoints(4, 410, 90);
  assert.equal(yAt(p, p[5].x), p[5].y);
  assert.equal(p.at(-1)!.x, 410);
});

test('the cover: clear just behind the head, hidden just ahead, the tail round the end', () => {
  const g = coverGradient('#000');
  const hidden = (pct: number) => `color-mix(in srgb, #000 ${pct}%, transparent)`;
  assert.ok(g.includes(`${hidden(0)} 0 50%, #000 0 calc(50% + ${GAP}px)`), g);
  assert.ok(g.endsWith(`${hidden(0)} 0 100%)`), g);
  assert.ok(g.startsWith(`linear-gradient(90deg, ${hidden(62)} 0 calc(50% - ${3 * TAIL}px), ${hidden(45)} 0`), g);
});

test('the heart icon beats in three steps', () => {
  assert.deepEqual([0, 0.05, 0.1, 0.17, 0.2, 0.5].map(pulseScale), [1.3, 1.3, 1.15, 1.15, 1, 1]);
});

test('heart colours: the page thresholds', () => {
  const at = (heart_rate: number) => heartState(row({ heart_rate })).level;
  assert.deepEqual([60, 119, 120, 149, 150, 172].map(at), ['ok', 'ok', 'warn', 'warn', 'bad', 'bad']);
});

test('dead is a flat line, even while the game still sends a rate', () => {
  const dead = row({ heart_rate: 60.4, health: { max: 100 } }, [{ id: 'd', type: 'player_dead', at: new Date(NOW - 5000).toISOString(), userId: 'u', summary: '' }]);
  assert.deepEqual(heartState(dead), { mode: 'flat', bpm: 0, level: 'bad' });
});

test('downed still beats', () => {
  const down = row({ heart_rate: 148, health: { max: 100 } });
  assert.equal(down.condition, 'downed');
  assert.equal(heartState(down).mode, 'beating');
});

test('no reading is never a rate', () => {
  const none = { mode: 'none', bpm: null, level: 'na' };
  assert.deepEqual(heartState(row({})), none);
  assert.deepEqual(heartState(row({ heart_rate: 0 })), none);
  assert.deepEqual(heartState(row({ heart_rate: 72 }, [], 31_000)), none);
  assert.equal(heartState(row({ heart_rate: 72 }, [], 15_000)).mode, 'beating');
});

test('hunger and thirst count like health: 0 is starving', () => {
  const v = vitalList(row({ health: full, oxygen: full, hunger: { current: 100, max: 100 }, thirst: { current: 8, max: 100 } }));
  assert.deepEqual(v.map((x) => [x.key, x.pct, x.level]), [['health', 100, 'ok'], ['oxygen', 100, 'ok'], ['water', 8, 'bad'], ['food', 100, 'ok']]);
});

test('thresholds of the low vitals, and a missing one', () => {
  const at = (o2: number, water: number) => vitalList(row({ oxygen: { current: o2, max: 100 }, thirst: { current: water, max: 100 } })).map((x) => x.level);
  assert.deepEqual(at(50, 35), ['na', 'ok', 'ok', 'na']);
  assert.deepEqual(at(49, 34), ['na', 'warn', 'warn', 'na']);
  assert.deepEqual(at(24, 14), ['na', 'bad', 'bad', 'na']);
  assert.ok(vitalList(row({})).every((x) => x.pct === null && x.level === 'na'));
});

test('the frame takes the worst colour', () => {
  const tone = (vitals: object) => {
    const r = row(vitals);
    return panelTone(r, heartState(r), vitalList(r));
  };
  assert.equal(tone({ heart_rate: 60, health: full }), 'acc');
  assert.equal(tone({ heart_rate: 130, health: full }), 'warn');
  assert.equal(tone({ heart_rate: 60, health: full, oxygen: { current: 10, max: 100 } }), 'bad');
  assert.equal(tone({ heart_rate: 60, body_temperature: { current: 41 } }), 'bad');
});

test('the trace: whole beats, the head on the line, the R spike highest', () => {
  const p = tracePoints(4, 400, 100);
  assert.equal(p.length, BEAT.length * 4 + 1);
  assert.equal(p[0].x, 0);
  assert.equal(p.at(-1)!.x, 400);
  assert.ok(p.every((q, i) => !i || q.x > p[i - 1].x));
  const top = p.filter((q) => q.y === Math.min(...p.map((r) => r.y)));
  assert.deepEqual(top.map((q) => +(q.x / 100).toFixed(2)), [0, 1, 2, 3].map((b) => b + R_AT));
  assert.ok(p.every((q) => q.y >= 0 && q.y <= 100));
  assert.match(tracePath(p), /^M0\.0 70\.0L/);
  assert.deepEqual([80, 260, 520, 3000].map(beatsFor), [2, 3, 5, 7]);
});

test('on foot uses the new panel, the other views keep theirs', () => {
  for (const size of SIZE_ORDER)
    for (const local of [false, true]) {
      const ids = (view: 'foot' | 'pilot' | 'minimal') => builtInLayout(view, size, local).map((i) => i.id);
      assert.ok(ids('foot').includes('footvitals') && !ids('foot').includes('vitals'), `${size}`);
      for (const view of ['pilot', 'minimal'] as const) assert.ok(!ids(view).includes('footvitals'));
    }
});

test('few steps without a graphics card, and still every beat shows on the icon', () => {
  assert.equal(stepsPerSecond(false), 4);
  assert.ok(stepsPerSecond(true) <= 6);
  // Just enough of a document for the trace to draw into.
  const node = () => ({ style: {}, setAttribute() {}, appendChild() {} });
  const host = { textContent: '', ownerDocument: { createElement: node, createElementNS: node }, appendChild() {} };
  for (const bpm of [47, 60, 131]) {
    const trace = heartTrace(host as unknown as HTMLElement);
    trace.show('beating', true, 400, 60);
    const step = 1 / stepsPerSecond(false);
    let big = 0;
    // A minute of steps: one large icon for every beat, none missed between two steps.
    for (let t = 0; t < 60; t += step) if (trace.step(step, bpm) === 1.3) big++;
    assert.ok(Math.abs(big - bpm) <= 1, `${bpm} bpm: ${big} beats shown`);
  }
});
