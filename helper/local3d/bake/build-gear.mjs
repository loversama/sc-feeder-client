// Builds the models of a set of gear from the player's own game files.
//   node build-gear.mjs <set.tsv> <workDir>
// set.tsv: item class, worn|rigid, m|f|s. The result is <workDir>/models with its manifest.json, which a
// development build shows with VOIDLOG_GEAR_DIR.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { BASE } from './kinds.mjs';
import { helper } from './helper.mjs';
import { poses } from './poses.mjs';
import { HEAD_TEXTURES } from './head.mjs';

const [setFile, work] = process.argv.slice(2);
const times = {};
const timed = async (name, fn) => {
  const t = performance.now();
  const result = await fn();
  times[name] = Math.round(performance.now() - t);
  return result;
};
const items = fs.readFileSync(setFile, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'));
fs.mkdirSync(work, { recursive: true });

// the two ways a gun or pistol is held, from the game's own animations
const jobs = [];
for (const body of new Set(items.map((i) => i[2]).filter((b) => b !== 's'))) {
  const who = body === 'f' ? 'female_v2' : 'male_v7';
  for (const [name, clip] of [['stockedneutral', 'stocked'], ['pistolneutral', 'pistol']]) {
    jobs.push(`pose\t${name}\t${body}\tAnimations/Characters/Human/${who}/interaction/carry_lowered/${clip}_neutral_stand_idle_carry_01.caf\t`);
  }
}
for (const [cls, how, body] of items) jobs.push(how === 'worn' ? `worn\t${cls}\t${body}${cls === BASE ? '\tundersuit' : ''}` : `rigid\t${cls}\t${body}`);
// the undersuit gives the body; its real head needs its own textures
for (const [cls, , body] of items) if (cls === BASE) for (const p of HEAD_TEXTURES[body]) jobs.push(`tex\t${p}`);
const jobFile = path.join(work, 'jobs.tsv');
fs.writeFileSync(jobFile, jobs.join('\n'));
const report = await timed('export_ms', () => helper(jobFile, work));
await timed('poses_ms', () => poses(path.join(work, 'pose')));
const size = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).reduce((n, e) => n + fs.statSync(path.join(e.parentPath, e.name)).size, 0) : 0;
const bytes = Object.fromEntries(['gear', 'pose', 'tex'].map((d) => [d, size(path.join(work, d))]));
// everything exported on the way goes as soon as it has been used; only the models stay
const keep = !!process.env.VOIDLOG_KEEP;
if (!keep) for (const f of fs.readdirSync(path.join(work, 'pose'))) if (f.endsWith('.glb')) fs.rmSync(path.join(work, 'pose', f));
// the helper made the textures while it had the archive open; gear.mjs looks them up by file name
const index = path.join(work, 'tex', 'index.json');
const textures = JSON.parse(fs.readFileSync(index, 'utf8'));
fs.writeFileSync(index, JSON.stringify(Object.fromEntries(Object.entries(textures).map(([p, n]) => [p, `${n}.rgba`]))));

// the undersuit first: it gives the body and the skeleton
const rows = [...items].sort((a, b) => (b[0] === BASE) - (a[0] === BASE));
const bakeList = path.join(work, 'bake.tsv');
fs.writeFileSync(bakeList, rows.map((r) => r.join('\t')).join('\n'));
await timed('bake_ms', () => {
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'gear.mjs'), bakeList, work], { stdio: 'inherit' });
  if (r.status !== 0) throw Error('baking failed');
});

bytes.models = size(path.join(work, 'models'));
if (!keep) for (const d of ['gear', 'pose', 'tex']) fs.rmSync(path.join(work, d), { recursive: true, force: true });
console.log(JSON.stringify({ times, bytes, helper: report.filter((l) => l.event !== 'job') }));
