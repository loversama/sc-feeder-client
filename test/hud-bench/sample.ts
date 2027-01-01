import { writeFileSync } from 'node:fs';
import { BACKGROUNDS, background, draw, loadAtlas, random, rows } from './draw';
loadAtlas();
const rnd = random(5);
const lines = rows({ x: 6469497447.4, y: -3795160310.7, z: -665153.3 }, { x: -644459.5, y: -386910.8, z: -665153.3 }, [-117, 38, 104]);
const all = BACKGROUNDS.map((k, i) => draw(background(k, 820, 240, rnd), 820, 240, lines, { advance: 7.5, hinted: i % 2 === 1, text: 240, shadow: 0.8 }, rnd));
writeFileSync('test/hud-bench/.out/sample.gray', Buffer.concat(all.map((p) => p.data)));
