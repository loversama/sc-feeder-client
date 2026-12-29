/**
 * The pattern of one long flight from the app's own minute lines: keys nearly always down, and per minute how many
 * key-free gaps reached 250, 400, 600 and 1500 ms. Flying a steady course, the mouse always moving.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AutoAsk, type AutoDeps } from '../../electron/modules/location/auto-ask';
import { SCAN } from '../../electron/modules/location/typer';

const MINUTES = '15/11/6/2 32/24/14/5 7/7/6/5 10/10/8/6 7/6/5/4 10/8/5/1 2/1/0/0 14/6/2/0 10/7/4/0 3/1/1/0 4/3/0/0 11/8/4/1 14/11/7/3 1/1/1/0 2/2/2/2 5/4/3/1 1/1/0/0 22/15/10/1 37/17/8/3 10/9/5/0 5/5/4/1 6/4/4/3 3/3/3/3'
  .split(' ').map((m) => m.split('/').map(Number));
/** The minute whose first try the game did not answer. */
const UNANSWERED_FROM = 21;

/** Each minute as [free from, free until] in ms; between them a key is down. */
function gaps(): [number, number][] {
  return MINUTES.flatMap(([a, b, c, d], minute) => {
    // between two buckets: a length in the middle, and either side of a second where the bucket holds both
    const lengths = [...Array(d).fill(2000), ...Array.from({ length: c - d }, (_, n) => (n % 2 ? 800 : 1200)), ...Array(b - c).fill(500), ...Array(a - b).fill(300)];
    const held = (60_000 - lengths.reduce((s, x) => s + x, 0)) / lengths.length;
    const mixed = lengths.map((x, n) => [x, (n * 7) % lengths.length, n]).sort((p, q) => p[1] - q[1] || p[2] - q[2]).map((x) => x[0]);
    let at = minute * 60_000;
    return mixed.map((x): [number, number] => {
      const from = at + held;
      at = from + x;
      return [from, at];
    });
  });
}

test('tonight’s flight again: readings come, and seldom a broken try', async () => {
  const free = gaps();
  const start = 1_000_000;
  let now = start, seq = 1, clip = 'note', ctrl = false, box = '', open = false, unanswered = false;
  let fixAt = start - 120_000;
  const readings: number[] = [];
  const lines: string[] = [];
  const held = () => !free.some(([a, b]) => now - start >= a && now - start < b);
  const deps: AutoDeps = {
    keys: {
      send: (scan, up) => {
        if (scan === 0x1d) ctrl = !up;
        if (!up && scan === 0x2f && ctrl && open) box += clip;
        if (!up && scan === 0x1c) {
          if (open && box === '/showlocation') {
            if (!unanswered && now - start >= UNANSWERED_FROM * 60_000) unanswered = true;
            else (clip = 'Coordinates: x:1000000.0 y:2000000.0 z:3000000.0'), seq++;
          }
          (open = !open), (box = '');
        }
        return true;
      },
      paste(scan) { return [this.send(SCAN.ctrl, false), this.send(scan, false), this.send(scan, true), this.send(SCAN.ctrl, true)].every(Boolean); },
      chat: async () => ({ learned: true, seen: async () => true, missed: () => undefined }),
      pasteScan: () => 0x2f,
      down: () => false,
      anyHeld: held,
      capsLock: () => false,
      clipboardSeq: () => seq,
      writeClipboard: (t) => void ((clip = t), seq++),
      gameInFront: () => true,
      sleep: async (ms) => void (now += ms),
      now: () => now,
      inputIdleMs: () => 0,
    },
    now: () => now,
    chatLearned: () => true,
    chatLesson: () => undefined,
    on: () => true,
    gameRunning: () => true,
    situation: () => ({ situation: 'flying', fixAt, position: { error: now - fixAt >= 120_000 ? 3000 : 100, height: 1000 }, standingSince: null, arrivedAt: null, liveSince: 0, gapS: 30, inTown: false, footFixes: null }),
    moment: () => ({ menu: false, down: false, lastFightAt: null, landing: false, jumping: false, seated: true, ship: { heading: 90, speed: 200, climb: 0, radar: 5000, gear: 'up', landed: false } }),
    readClipboard: () => clip,
    saveClipboard: () => ({ restore: () => void ((clip = 'note'), seq++) }),
    clipboardPrivate: () => false,
    clipboardEmpty: () => false,
    take: () => ((fixAt = now), void readings.push(now)),
    ignoreClipboard: () => undefined,
    status: () => undefined,
    log: (line) => void lines.push(line),
  };
  const auto = new AutoAsk(deps);
  auto.playerRead();
  const end = start + MINUTES.length * 60_000;
  while (now < end) {
    await auto.tick();
    now += 50;
  }
  const at = [start, ...readings, end];
  const longest = Math.max(...at.slice(1).map((t, n) => t - at[n]));
  const broken = lines.filter((l) => l.startsWith('interrupted')).length;
  console.log(`tonight's pattern: ${readings.length} readings in ${MINUTES.length} min = ${Math.round((readings.length * 60) / MINUTES.length)} an hour, longest ${Math.round(longest / 1000)} s without one, ${broken} broken tries`);
  console.log(lines.filter((l) => l.startsWith('last minute:')).join('\n'));
  assert.ok(unanswered);
  assert.ok(readings.length >= 5, `${readings.length} readings`);
});
