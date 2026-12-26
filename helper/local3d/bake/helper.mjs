// Runs the helper program with a job list. Paths come from the environment: VOIDLOG_LOCAL3D (the program) and
// VOIDLOG_ARCHIVE (the game archive). Returns what it reported, one object per line.
import { spawnSync } from 'node:child_process';

export function helper(list, out) {
  const { VOIDLOG_LOCAL3D: program, VOIDLOG_ARCHIVE: archive, VOIDLOG_THREADS: threads = '4' } = process.env;
  if (!program || !archive) throw Error('set VOIDLOG_LOCAL3D and VOIDLOG_ARCHIVE');
  const extra = process.env.VOIDLOG_STOP_FOR ? ['--also-stop-for', process.env.VOIDLOG_STOP_FOR] : [];
  const r = spawnSync(program, ['--archive', archive, '--out', out, '--list', list, '--threads', threads, ...extra], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const lines = (r.stdout || '').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
  // 2 = some jobs failed: the caller goes on without them
  if (r.status !== 0 && r.status !== 2) throw Error(`helper ended with ${r.status}: ${JSON.stringify(lines.at(-1))} ${r.stderr || r.error || ''}`);
  for (const l of lines) if (l.event === 'job' && !l.ok) console.log('failed job', l.name, l.error);
  return lines;
}
