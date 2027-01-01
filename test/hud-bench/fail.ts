/** Shows what was read of the system and planet rows when a look fails: `node fail.mjs 7.5 lights`. */
import { writeFileSync } from 'node:fs';
import { readHud } from '../../shared/location/hud-read';
import { background, draw, loadAtlas, random, rows, type Background } from './draw';
loadAtlas();
const [adv, kind, n] = [Number(process.argv[2]), process.argv[3] as Background, Number(process.argv[4] ?? 3)];
const rnd = random(1234);
const lines = rows({ x: 6469497447.4, y: -3795160310.7, z: -665153.3 }, { x: -644459.5, y: -386910.8, z: -665153.3 }, [-117, 38, 104]);
let shown = 0, known = null;
const times = { good: 0, bad: 0, g: 0, b: 0 };
for (let i = 0; i < 40; i++) {
  const pic = draw(background(kind, 820, 520, rnd), 820, 520, lines, { advance: adv, hinted: i % 2 === 1, text: 240, shadow: 0.8 }, rnd);
  const t = performance.now();
  const h = readHud(pic, known);
  const ms = performance.now() - t;
  if (h.root) (times.good += ms), times.g++, (known = h.cells);
  else {
    (times.bad += ms), times.b++;
    if (shown++ < n) {
      console.log(i, h.cells?.cap, h.cells?.advance.toFixed(2), h.lines.filter((l) => /Pos/.test(l)).join('\n'));
      if (shown === 1) writeFileSync('test/hud-bench/.out/fail.gray', pic.data);
    }
  }
}
console.log('good', times.g, (times.good / times.g).toFixed(1), 'ms; bad', times.b, (times.bad / times.b).toFixed(1), 'ms');
