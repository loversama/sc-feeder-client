/** A short look table for trying changes: share of second looks (rows known) that give the system's position. */
import { readHud, type Known } from '../../shared/location/hud-read';
import { background, BACKGROUNDS, draw, loadAtlas, random, rows } from './draw';
loadAtlas();
const truth = { x: 6469497447.4, y: -3795160310.7, z: -665153.3 };
const lines = rows(truth, { x: -644459.5, y: -386910.8, z: -665153.3 }, [-117, 38, 104]);
const out: string[] = [];
for (const advance of [6.6, 7.5, 11.25]) {
  const row: string[] = [];
  let total = 0, wrong = 0, wrongSure = 0, sure = 0, ms = 0;
  for (const kind of BACKGROUNDS) {
    const rnd = random(99 + BACKGROUNDS.indexOf(kind));
    const still = () => draw(background('space', 820, 520, rnd), 820, 520, lines, { advance, hinted: false, text: 240, shadow: 0.8 }, random(3));
    const known: Known | null = readHud(still()).cells;
    let ok = 0;
    for (let i = 0; i < 30; i++) {
      const pic = draw(background(kind, 820, 520, rnd), 820, 520, lines, { advance, hinted: i % 2 === 1, text: 232 + rnd() * 23, shadow: 0.6 + rnd() * 0.4 }, random(3));
      const t = performance.now();
      const h = readHud(pic, known);
      ms += performance.now() - t;
      const good = h.root && Math.hypot(h.root.x - truth.x, h.root.y - truth.y, h.root.z - truth.z) < 1;
      if (good) ok++;
      else if (h.root) (wrong++, h.sure && wrongSure++);
      if (h.sure) sure++;
    }
    total += ok;
    row.push(`${kind} ${Math.round((ok / 30) * 100)}`);
  }
  console.log(advance, row.join('  '), `| all ${Math.round((total / 240) * 100)}% sure ${Math.round((sure / 240) * 100)}% wrong ${wrong}/${wrongSure} ${(ms / 240).toFixed(0)}ms`);
}
