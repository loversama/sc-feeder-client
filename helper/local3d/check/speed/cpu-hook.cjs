// Preloaded by bench.mjs: the CPU time and peak memory of the whole process, all threads, written when it ends.
const { isMainThread } = require('node:worker_threads');
if (isMainThread && process.env.BENCH_CPU) {
  process.on('exit', () => {
    const { user, system } = process.cpuUsage();
    require('node:fs').writeFileSync(process.env.BENCH_CPU, JSON.stringify({ cpu_s: (user + system) / 1e6, peak_mb: Math.round(process.resourceUsage().maxRSS / 1024) }));
  });
}
