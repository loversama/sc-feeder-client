/** The programs behind one station: the helper reads it out of the game archive, then the helper paints it. */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startHelper } from '../../helper/local3d/bake/builder.mjs';
import { exportStation } from '../../helper/local3d/bake/station-export.mjs';
import type { Listed, StationRunner } from './station-build';

const THREADS = '4';
/** About as long as painting takes. */
const CREEP_MS = 20_000;

/** How far the painter says it is (0 to 1), or null for every other line. */
export function stepShare(line: string): number | null {
  if (!line.startsWith('{"event":"step"')) return null;
  try {
    const { done, total } = JSON.parse(line) as { done: number; total: number };
    return total > 0 && done >= 0 ? Math.min(done / total, 1) : null;
  } catch {
    return null;
  }
}

/** Ends with the helper's painter; its last line is the report. */
function paintWith(program: string, args: string[], signal: AbortSignal, step: (share: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, ['paint', ...args], { stdio: ['ignore', 'pipe', 'pipe'], signal, windowsHide: true });
    // the helper lowers itself on Windows; elsewhere it is done for it
    if (process.platform !== 'win32' && child.pid) {
      try {
        os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW);
      } catch {
        // already gone
      }
    }
    let said = '';
    const keep = (b: Buffer) => (said = (said + b.toString()).slice(-2000));
    child.stdout.on('data', keep);
    // `{"event":"step","done":2,"total":7}`, one line each, from a painter that says how far it is
    let line = '';
    child.stdout.on('data', (b: Buffer) => {
      const lines = (line + b.toString()).split('\n');
      line = lines.pop() ?? '';
      for (const said of lines) {
        const share = stepShare(said);
        if (share !== null) step(share);
      }
    });
    child.stderr.on('data', keep);
    child.on('error', reject);
    child.on('close', (status) => (status === 0 ? resolve() : reject(Error(`the painter ended with ${status}: ${said.trim().split('\n').pop()}`))));
  });
}

export function stationRunner(d: {
  program: () => string;
  archive: () => string;
  /** Scratch space, emptied after every station. */
  work: string;
}): StationRunner {
  /** Runs `use` with a helper on the archive; the helper and its folder are gone afterwards. */
  async function withHelper<T>(signal: AbortSignal, use: (helper: ReturnType<typeof startHelper>, dir: string) => Promise<T>): Promise<T> {
    const dir = path.join(d.work, 'helper');
    await fs.rm(d.work, { recursive: true, force: true });
    await fs.mkdir(d.work, { recursive: true });
    signal.throwIfAborted();
    const helper = startHelper(dir, { program: d.program(), archive: d.archive() });
    const stop = () => void helper.abort();
    signal.addEventListener('abort', stop);
    try {
      await helper.started;
      return await use(helper, dir);
    } finally {
      signal.removeEventListener('abort', stop);
      await helper.abort();
    }
  }

  return {
    async same(reads, signal) {
      return withHelper(signal, async (helper) => {
        const [sums] = await helper.send([['sums', ...reads.map(([name]) => name)].join('\t')]);
        const now = sums.data as unknown[] | undefined;
        return !!sums.ok && !!now && reads.every(([, sum], i) => now[i] === sum);
      });
    },
    async build(id, paint, out, signal, step) {
      const cache = path.join(d.work, 'cache');
      try {
        const entry = paint.stations.get(id)!;
        const { placements, reads } = await withHelper(signal, async (helper, helperDir) => {
          const made = await exportStation({
            helper,
            helperDir,
            cache,
            source: entry.source,
            raw: true,
            // the pictures are most of the reading
            step: (name, done, total) => step(name === 'meshes' ? 10 : name === 'materials' ? 30 : 30 + Math.round((40 * done) / Math.max(total, 1)), 100),
          });
          const [answer] = await helper.send(['reads']);
          if (!made.rows) throw Error('nothing of it is in the game files');
          return { placements: made.placements, reads: (answer.ok ? answer.data : []) as Array<[string, unknown]> };
        });
        step(70, 100);
        await fs.mkdir(out, { recursive: true });
        // the bar follows the painter's steps; until the first one it creeps, slower the longer it takes
        const began = Date.now();
        const creep = setInterval(() => step(70 + Math.floor(29 * (1 - Math.exp((began - Date.now()) / CREEP_MS))), 100), 1000);
        try {
          await paintWith(d.program(), [path.join(paint.dir, 'data', 'paint'), id, placements, cache, out, THREADS], signal, (share) => {
            clearInterval(creep);
            step(70 + Math.floor(29 * share), 100);
          });
        } finally {
          clearInterval(creep);
        }
        const published = JSON.parse(await fs.readFile(path.join(out, 'publish.json'), 'utf8')) as { bodies: Record<string, Listed> };
        const files = published.bodies[id];
        if (!files) throw Error('the painter listed no files');
        return { files, reads };
      } finally {
        await fs.rm(d.work, { recursive: true, force: true });
      }
    },
  };
}
