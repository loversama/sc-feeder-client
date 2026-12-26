// Builds pieces of gear one at a time: the helper is started once and keeps the game archive open, each piece is
// exported, baked into <work>/models, and what was exported for it is deleted before the next. Paths come from the
// environment: VOIDLOG_LOCAL3D (the helper) and VOIDLOG_ARCHIVE (the game archive).
//
//   const builder = await openBuilder(work);
//   await builder.piece({ cls, how: 'worn'|'rigid', body: 'm'|'f'|'s' }, { front: true });
//   await builder.close();
//
// Either body can be asked for at any time: the undersuit of that body (body, head, skeleton) is built first when
// it is missing. When the helper stops (the game started, the archive changed) every waiting piece is rejected.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { BASE } from './kinds.mjs';
import { poses } from './poses.mjs';
import { HEAD_TEXTURES } from './head.mjs';

/** Bakes on its own thread; `stop` ends it in the middle of a piece. */
function startBaker(work) {
  // the cap covers the script's own memory, not the buffers of the files it reads (0.55 to 0.74 GB at peak in all)
  const worker = new Worker(new URL('./bake-worker.mjs', import.meta.url), { workerData: { work }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
  let pending = null;
  let broken = null;
  const fail = (e) => {
    broken ??= e;
    pending?.reject(broken);
    pending = null;
  };
  worker.on('message', (m) => {
    if (m.error) pending?.reject(Error(m.error));
    else pending?.resolve(m);
    pending = null;
  });
  worker.on('error', fail);
  worker.on('exit', () => fail(Error('baking ended')));
  return {
    bake: (piece, textures) => new Promise((resolve, reject) => {
      if (broken) return reject(broken);
      pending = { resolve, reject };
      worker.postMessage({ piece, textures });
    }),
    stop(why) {
      fail(why);
      return worker.terminate();
    },
  };
}

/** The helper in one-by-one mode. `send` answers with the progress lines of the jobs sent. */
export function startHelper(work) {
  const { VOIDLOG_LOCAL3D: program, VOIDLOG_ARCHIVE: archive, VOIDLOG_THREADS: threads = '4' } = process.env;
  if (!program || !archive) throw Error('set VOIDLOG_LOCAL3D and VOIDLOG_ARCHIVE');
  const extra = process.env.VOIDLOG_STOP_FOR ? ['--also-stop-for', process.env.VOIDLOG_STOP_FOR] : [];
  const child = spawn(program, ['--archive', archive, '--out', work, '--list', '-', '--threads', threads, ...extra], { stdio: ['pipe', 'pipe', 'inherit'] });
  const events = [];
  const waiting = new Map();
  let sent = 0;
  let ended = null;
  let ready;
  let notReady;
  const started = new Promise((resolve, reject) => ([ready, notReady] = [resolve, reject]));
  const closed = new Promise((resolve) => {
    const end = (why) => {
      if (ended) return;
      const last = events.findLast((e) => e.event === 'stop' || e.event === 'error');
      ended = Error(last ? `helper stopped: ${last.reason ?? last.error}` : why);
      notReady(ended);
      for (const job of waiting.values()) job.reject(ended);
      waiting.clear();
      resolve();
    };
    child.on('error', (e) => end(e.message));
    child.on('close', (status) => end(`helper ended with ${status}`));
  });
  child.stdin.on('error', () => {});
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    if (!line.startsWith('{')) return;
    const event = JSON.parse(line);
    if (event.event !== 'job') events.push(event);
    if (event.event === 'ready') ready();
    if (event.event === 'job') {
      waiting.get(event.i)?.resolve(event);
      waiting.delete(event.i);
    }
  });
  return {
    started,
    events,
    stopped: () => ended,
    closed,
    send(lines) {
      if (ended) return Promise.reject(ended);
      return Promise.all(lines.map((line) => new Promise((resolve, reject) => {
        waiting.set(sent++, { resolve, reject });
        child.stdin.write(`${line}\n`);
      })));
    },
    close() {
      child.stdin.end();
      return closed;
    },
    abort() {
      child.kill();
      return closed;
    },
  };
}

export async function openBuilder(work) {
  const folders = ['gear', 'pose', 'tex'].map((d) => path.join(work, d));
  // everything exported on the way goes as soon as it has been used; only the models stay
  const clear = () => process.env.VOIDLOG_KEEP || folders.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
  fs.mkdirSync(work, { recursive: true });
  clear(); // left by a run that was ended
  const helper = startHelper(work);
  await helper.started;
  const baker = startBaker(work);
  helper.closed.then(() => baker.stop(helper.stopped()));
  const listed = path.join(work, 'models', 'manifest.json');
  let manifest = fs.existsSync(listed) ? JSON.parse(fs.readFileSync(listed, 'utf8')) : { items: {}, bodies: {} };
  const waiting = [];
  const asked = new Map();
  let busy = null;

  // which game files each piece was built from: after an update it is built again
  const stamp = () => {
    try {
      const s = fs.statSync(process.env.VOIDLOG_ARCHIVE);
      return `${s.size}:${Math.round(s.mtimeMs)}`;
    } catch {
      return '';
    }
  };
  const archive = stamp();
  const fromFile = path.join(work, 'built-from.json');
  const builtFrom = fs.existsSync(fromFile) ? JSON.parse(fs.readFileSync(fromFile, 'utf8')) : {};

  const has = (p) => {
    if (builtFrom[`${p.cls}.${p.body}`] !== archive) return false;
    const file = manifest.items[p.cls]?.files[p.body];
    return !!file && fs.existsSync(path.join(work, 'models', file.file)) && (p.cls !== BASE || !!manifest.bodies[p.body]);
  };

  async function build({ cls, how, body }) {
    const jobs = [];
    if (cls === BASE) {
      // the two ways a gun or pistol is held, from the game's own animations; and what the real head is coloured from
      const who = body === 'f' ? 'female_v2' : 'male_v7';
      for (const [name, clip] of [['stockedneutral', 'stocked'], ['pistolneutral', 'pistol']]) {
        jobs.push(`pose\t${name}\t${body}\tAnimations/Characters/Human/${who}/interaction/carry_lowered/${clip}_neutral_stand_idle_carry_01.caf\t`);
      }
      for (const texture of HEAD_TEXTURES[body]) jobs.push(`tex\t${texture}`);
    }
    jobs.push(how === 'worn' ? `worn\t${cls}\t${body}${cls === BASE ? '\tundersuit' : ''}` : `rigid\t${cls}\t${body}`);
    try {
      const done = await helper.send(jobs);
      const bad = done.find((e) => !e.ok && e.kind !== 'tex');
      if (bad) throw Error(bad.error);
      if (cls === BASE) await poses(path.join(work, 'pose'));
      const textures = Object.fromEntries(done.flatMap((e) => Object.entries(e.textures ?? {})).map(([p, n]) => [p, `${n}.rgba`]));
      const baked = await baker.bake({ cls, how, body }, textures);
      manifest = baked.manifest;
      builtFrom[`${cls}.${body}`] = archive;
      fs.writeFileSync(fromFile, JSON.stringify(builtFrom));
      return baked.made;
    } finally {
      clear();
    }
  }

  async function run() {
    while (waiting.length) {
      const next = waiting[0];
      const { piece } = next;
      try {
        if (helper.stopped()) throw helper.stopped();
        const base = { cls: BASE, how: 'worn', body: piece.body };
        if (piece.body !== 's' && piece.cls !== BASE && !has(base)) {
          await build(base);
          continue; // something may have been put to the front meanwhile
        }
        waiting.splice(waiting.indexOf(next), 1);
        next.resolve(has(piece) ? 'already there' : await build(piece));
      } catch (e) {
        if (waiting.includes(next)) waiting.splice(waiting.indexOf(next), 1);
        next.reject(e);
      }
    }
    busy = null;
  }

  return {
    helperEvents: helper.events,
    /** Asks for a piece; `front` puts it before everything that has not started yet. */
    piece(piece, { front = false } = {}) {
      const key = `${piece.cls}.${piece.body}`;
      let item = asked.get(key);
      if (!item) {
        item = { piece };
        item.promise = new Promise((resolve, reject) => Object.assign(item, { resolve, reject }));
        // a failed piece may be asked for again
        item.promise.catch(() => {}).finally(() => asked.delete(key));
        asked.set(key, item);
        if (front) waiting.unshift(item);
        else waiting.push(item);
      } else if (front && waiting.includes(item)) {
        waiting.splice(waiting.indexOf(item), 1);
        waiting.unshift(item);
      }
      busy ??= Promise.resolve().then(run);
      return item.promise;
    },
    /** Ends at once, in the middle of a piece: every waiting piece is rejected. */
    async abort() {
      await helper.abort();
      await busy;
      clear();
    },
    async close() {
      await busy;
      await helper.close();
      clear();
    },
  };
}
