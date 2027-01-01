#!/usr/bin/env node
/**
 * The weight class (Light, Medium, Heavy) of every armour piece, from the game's item records, written to
 * shared/data/armour-weights.json. Run it after the name table moves to a new game build: it reads the same pinned
 * dump (shared/data/item-names.source.json).
 *
 *   node scripts/build-armour-weights.mjs [--items <items.json>]
 *
 * The weight is the record's subtype. Where that does not say it (some helmets, most backpacks), it is what the
 * game's own item text says ("Item Type: Heavy Backpack"). Nothing is read from a class name: the names are only
 * compared, and where they or the text disagree with the record, this lists it. Undersuits, flight suits and
 * clothing have no weight class here.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = JSON.parse(readFileSync(path.join(root, 'shared/data/item-names.source.json'), 'utf8'));
const at = process.argv.indexOf('--items');

async function items() {
  if (at > 0) return JSON.parse(readFileSync(process.argv[at + 1], 'utf8'));
  const file = path.join(homedir(), '.cache/voidlog-missions', source.commit, 'items.json');
  if (!existsSync(file)) {
    const res = await fetch(`${source.repo.replace('github.com', 'raw.githubusercontent.com')}/${source.commit}/items.json`, { headers: { 'User-Agent': 'game-data-import/1.0' } });
    if (!res.ok) throw new Error(`items.json: HTTP ${res.status}`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return JSON.parse(readFileSync(file, 'utf8'));
}

const PIECES = new Set(['Helmet', 'Torso', 'Arms', 'Legs', 'Backpack'].map((s) => `Char_Armor_${s}`));
const LETTER = { light: 'L', medium: 'M', heavy: 'H' };
const word = (s) => LETTER[/^(light|medium|heavy)(armor)?$/i.exec(s ?? '')?.[1].toLowerCase()];
const inText = (x) => LETTER[/Item Type:\s*(?:Super )?(Light|Medium|Heavy) (?:Armor|Backpack|Helmet|Utility)\b/i.exec(x.stdItem?.Description ?? '')?.[1].toLowerCase()];
const inName = (cls) => LETTER[/(?:^|_)(light|medium|heavy)(?:_|$)/.exec(cls)?.[1]];

const all = await items();
/** class -> 'L' | 'M' | 'H' | undefined; every item of the dump, so that a prefix rule can be held against all of them. */
const weight = new Map();
let known = 0;
let fromText = 0;
const differ = [];
for (const x of all) {
  const cls = x.className.toLowerCase();
  if (!PIECES.has(x.type)) {
    if (!weight.has(cls)) weight.set(cls, undefined);
    continue;
  }
  known++;
  const record = word(x.subType);
  const w = record ?? inText(x);
  if (!record && w) fromText++;
  weight.set(cls, w);
  const others = [inText(x), inName(cls)].filter((o) => o && o !== w);
  if (w && others.length) differ.push(`${cls}: record ${w}, item text ${inText(x) ?? '-'}, class name ${inName(cls) ?? '-'}`);
}

/** The classes a prefix stands for: itself and everything that goes on with "_". */
const under = new Map();
for (const cls of weight.keys()) {
  const parts = cls.split('_');
  for (let n = 1; n <= parts.length; n++) {
    const p = parts.slice(0, n).join('_');
    if (!under.has(p)) under.set(p, []);
    under.get(p).push(cls);
  }
}
const prefixes = { L: [], M: [], H: [] };
const classes = { L: [], M: [], H: [] };
const done = new Set();
let tagged = 0;
for (const cls of [...weight.keys()].sort()) {
  const w = weight.get(cls);
  if (!w) continue;
  tagged++;
  if (done.has(cls)) continue;
  const parts = cls.split('_');
  let rule;
  // at least four words ("cds_combat_heavy_core"), so that a rule never takes in a maker's whole line
  for (let n = 4; n <= parts.length && !rule; n++) {
    const p = parts.slice(0, n).join('_');
    const list = under.get(p);
    if (list.length > 1 && list.every((c) => weight.get(c) === w)) rule = p;
  }
  if (rule) {
    prefixes[w].push(rule);
    for (const c of under.get(rule)) done.add(c);
  } else classes[w].push(cls);
}

const line = (o) => Object.entries(o).map(([w, list]) => `    "${w}": ${JSON.stringify(list.join(' '))}`).join(',\n');
writeFileSync(path.join(root, 'shared/data/armour-weights.json'), `{
  "version": ${JSON.stringify(source.version)},
  "prefixes": {\n${line(prefixes)}\n  },
  "classes": {\n${line(classes)}\n  }
}\n`);
const count = (o) => Object.values(o).reduce((n, l) => n + l.length, 0);
console.log(`armour pieces (helmet, core, arms, legs, backpack): ${known} known, ${tagged} with a weight (${fromText} of them from the item text), ${known - tagged} without`);
console.log(`table: ${count(prefixes)} prefixes, ${count(classes)} single classes`);
console.log(`record, item text and class name differ (the record counts): ${differ.length}`);
for (const d of differ) console.log(`  ${d}`);
