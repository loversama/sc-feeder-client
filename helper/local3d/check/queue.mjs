/**
 * The one-by-one builder against the real helper: a piece for the other body sent to the front while others wait, an
 * unknown item that must not stop the rest, and a second start that finds everything already built.
 *   node check/queue.mjs <emptyWorkDir>     (VOIDLOG_LOCAL3D and VOIDLOG_ARCHIVE as for the builder)
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { openBuilder } from '../bake/builder.mjs';

const work = process.argv[2];
const worn = (slot, body) => ({ cls: `cds_combat_heavy_${slot}_01_02_02`, how: 'worn', body });
const order = [];
const start = performance.now();
let builder = await openBuilder(work);
const ask = (piece, options) => builder.piece(piece, options).then(
  () => order.push(`${piece.cls} ${piece.body}`),
  (e) => order.push(`${piece.cls} ${piece.body} FAILED ${e.message}`),
);
let other;
const first = ask(worn('core', 'm'));
const rest = [ask(worn('arms', 'm')), ask({ cls: 'no_such_item_01', how: 'rigid', body: 's' }), ask(worn('legs', 'm'))];
await first;
other = ask(worn('helmet', 'f'), { front: true });
await Promise.all([...rest, other]);
await builder.close();
console.log(order.join('\n'), `\n${Math.round(performance.now() - start)} ms`);
const at = (name) => order.findIndex((o) => o.startsWith(name));
assert(at('cds_combat_heavy_helmet_01_02_02 f') < at('cds_combat_heavy_legs_01_02_02 m'), 'the front piece waits for those behind it');
assert(order.some((o) => o.startsWith('no_such_item_01 s FAILED')));
assert.equal(order.filter((o) => o.includes('FAILED')).length, 1);
assert.deepEqual(['gear', 'pose', 'tex'].filter((d) => fs.existsSync(path.join(work, d))), []);

const again = performance.now();
builder = await openBuilder(work);
assert.equal(await builder.piece(worn('arms', 'm')), 'already there');
await builder.close();
console.log(`second start, piece already there: ${Math.round(performance.now() - again)} ms. OK`);
