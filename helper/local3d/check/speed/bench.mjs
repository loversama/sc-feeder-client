// Times the station painter on a fixed set: wall time, CPU time, peak memory, output size and the time of each step.
//
//   node bench.mjs <set.json> <out dir> [--runs=1] [--only=a,b]
//
// <set.json>: { "paint": folder with scripts/paint and data/paint, "threads": 4,
//   "items": [{ "id", "placements", "cache" }], "env": { extra environment for the painter } }
// With "helper": <program>, the helper's own `paint` is timed instead of the script.
// Pin the cores before starting it (affinity is inherited). Prints one line of JSON for each run.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [setFile, out, ...flags] = process.argv.slice(2);
if (!out) throw Error('usage: bench.mjs <set.json> <out dir> [--runs=1] [--only=a,b]');
const set = JSON.parse(fs.readFileSync(setFile, 'utf8'));
const flag = (name) => flags.find((f) => f.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = flag('only')?.split(',');
const hook = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cpu-hook.cjs');
fs.mkdirSync(out, { recursive: true });

for (let run = 0; run < Number(flag('runs') ?? 1); run++) {
  for (const item of set.items.filter((i) => !only || only.includes(i.id))) {
    const to = path.join(out, item.id);
    fs.rmSync(to, { recursive: true, force: true });
    const cpuFile = path.join(out, `${item.id}.cpu.json`);
    const began = performance.now();
    const paint = set.helper
      ? [set.helper, ['paint', path.join(set.paint, 'data/paint'), item.id, item.placements, item.cache, to, String(set.threads ?? 4)]]
      : [process.execPath, ['-r', hook, path.join(set.paint, 'scripts/paint/build.mjs'), item.id, item.placements, item.cache, to, `--threads=${set.threads ?? 4}`]];
    const child = spawnSync(...paint,
      { encoding: 'utf8', env: { ...process.env, ...set.env, BENCH_CPU: cpuFile }, maxBuffer: 64 << 20 });
    const wall_s = (performance.now() - began) / 1000;
    if (child.status !== 0) {
      console.log(JSON.stringify({ id: item.id, failed: (child.stderr || child.stdout).slice(-2000) }));
      continue;
    }
    const report = JSON.parse(fs.readFileSync(path.join(to, 'report.json'), 'utf8'));
    const cpu = set.helper ? { cpu_s: report.cpu_s, peak_mb: report.peakMB } : JSON.parse(fs.readFileSync(cpuFile, 'utf8'));
    const line = {
      id: item.id, run, wall_s: +wall_s.toFixed(1), cpu_s: +(cpu.cpu_s + (report.helperCpu ?? 0)).toFixed(1), peak_mb: cpu.peak_mb, helper_peak_mb: report.helperPeakMB,
      out_kb: Object.values(report.kB).reduce((a, b) => a + b, 0), steps: report.seconds, triangles: report.triangles, corners: report.corners,
    };
    console.log(JSON.stringify(line));
    fs.appendFileSync(path.join(out, 'runs.jsonl'), `${JSON.stringify(line)}\n`);
  }
}
