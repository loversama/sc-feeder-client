/** One look at a time: how often the rows are read, and how often a wrong number comes out of them, per case. */
import { writeFileSync } from 'node:fs';
import { readHud, type Hud } from '../../shared/location/hud-read';
import { BACKGROUNDS, background, draw, loadAtlas, random, rows, type Background, type Style } from './draw';

loadAtlas();
const N = Number(process.argv[2] ?? 40);
export const SIZES = [
  { name: '1080p', advance: 6.6 },
  { name: '1440p/ultrawide', advance: 7.5 },
  // `width`: what is copied of a 2160 line screen (hud-grab.ts cornerWidth)
  { name: '4K', advance: 11.25, width: 1188 },
  { name: '4K large', advance: 15, width: 1188 },
];
const same = (a: { x: number; y: number; z: number } | null | undefined, b: { x: number; y: number; z: number }) => !!a && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1;

const only = process.argv[3];
console.log('size            background  found  known  wrong  planetRow  ms');
for (const size of SIZES) {
  for (const kind of BACKGROUNDS) {
    const width = 'width' in size ? size.width : 820;
    const rnd = random(1000 + SIZES.indexOf(size) * 100 + BACKGROUNDS.indexOf(kind));
    let found = 0, again = 0, wrong = 0, planet = 0, ms = 0, reads = 0;
    for (let i = 0; i < N; i++) {
      const style: Style = { advance: size.advance, hinted: i % 2 === 1, text: 232 + rnd() * 23, shadow: 0.6 + rnd() * 0.4 };
      const digit = () => (rnd() * 2 - 1) * 900_000;
      const root = { x: 6469000000 + digit(), y: -3795000000 + digit(), z: (rnd() - 0.5) * 1_200_000 };
      const local = { x: digit(), y: digit(), z: root.z };
      const lines = rows(root, local, [-117, 38, 104]);
      const look = (known: Hud['cells']) => {
        const pic = draw(background(kind, width, 520, rnd), width, 520, lines, style, rnd);
        const t = performance.now();
        const hud = readHud(pic, known);
        ms += performance.now() - t;
        reads++;
        if (hud.root && !same(hud.root, root)) wrong++;
        return hud;
      };
      const first = look(null);
      if (same(first.root, root)) found++;
      if (first.zones.some((z) => same(z, local))) planet++;
      // the next second: same size, another moment behind the text
      const second = look(first.cells);
      if (same(second.root, root)) again++;
      if (only === `${size.name}/${kind}` && i === 0) writeFileSync('test/hud-bench/.out/sample.json', JSON.stringify({ lines: first.lines }));
    }
    const pc = (n: number) => `${Math.round((n / N) * 100)}%`.padStart(5);
    console.log(`${size.name.padEnd(16)}${kind.padEnd(11)}${pc(found)}  ${pc(again)}  ${String(wrong).padStart(5)}  ${pc(planet).padStart(8)}  ${(ms / reads).toFixed(1)}`);
  }
}
