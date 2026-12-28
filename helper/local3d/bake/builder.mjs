// Builds pieces of gear one at a time: the helper is started once and keeps the game archive open, and for each piece
// exports and shapes it into <work>/models. The app says where the helper and the game archive are; run from a
// terminal they come from the environment:
// VOIDLOG_LOCAL3D (the helper) and VOIDLOG_ARCHIVE (the game archive).
//
//   const builder = await openBuilder(work);
//   await builder.piece({ cls, how: 'worn'|'rigid', body: 'm'|'f'|'s' }, { front: true });
//   await builder.close();
//
// built-from.json keeps which game files each piece was built from, and built-from/<piece>.json.gz what it took from
// them: every archive entry read, with its sum from the archive's index, and a sum of the values from the game database. After
// an update a piece of which neither differs is kept and marked as built from the new files.
//
// Either body can be asked for at any time: the undersuit of that body (body, head, skeleton) is built first when
// it is missing. When the helper stops (the game started, the archive changed) every waiting piece is rejected.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readJson, readPacked, stampOf, writeJson, writePacked } from './files.mjs';
import { BASE, BUILDER, pieceStamp, stampId } from './kinds.mjs';

/** The helper in one-by-one mode. `send` answers with the progress lines of the jobs sent. */
export function startHelper(work, { program = process.env.VOIDLOG_LOCAL3D, archive = process.env.VOIDLOG_ARCHIVE } = {}) {
  const { VOIDLOG_THREADS: threads = 'auto' } = process.env;
  if (!program || !archive) throw Error('set VOIDLOG_LOCAL3D and VOIDLOG_ARCHIVE');
  const extra = process.env.VOIDLOG_STOP_FOR ? ['--also-stop-for', process.env.VOIDLOG_STOP_FOR] : [];
  const child = spawn(program, ['--archive', archive, '--out', work, '--list', '-', '--threads', threads, ...extra], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  // the helper lowers itself on Windows; elsewhere it is done for it
  if (process.platform !== 'win32' && child.pid) {
    try {
      os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW);
    } catch {
      // already gone
    }
  }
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

/**
 * `program` and `archive` say where things are; without them the environment does. `helper` is for tests; it is
 * otherwise started here.
 */
export async function openBuilder(work, parts = {}) {
  const archive = parts.archive ?? process.env.VOIDLOG_ARCHIVE;
  fs.mkdirSync(work, { recursive: true });
  const helper = parts.helper ?? startHelper(work, { program: parts.program, archive });
  await helper.started;
  const listed = path.join(work, 'models', 'manifest.json');
  let manifest = readJson(listed, { items: {}, bodies: {} });
  const waiting = [];
  const asked = new Map();
  let busy = null;
  let turn = 0;
  const atOnce = parts.atOnce ?? 1;

  // which game files each piece was built from: after an update it is looked at again
  const files = stampOf(archive);
  const id = stampId(files);
  const fromFile = path.join(work, 'built-from.json');
  const builtFrom = readJson(fromFile, {});
  const recordFile = (key) => path.join(work, 'built-from', `${key}.json.gz`);
  const stamp = (key) => {
    builtFrom[key] = pieceStamp(id, key.split('.')[0]);
    writeJson(fromFile, builtFrom);
  };
  // the values run to 100 KB a piece: only their sum is kept
  const sumOf = (values) => createHash('sha256').update(JSON.stringify(values)).digest('hex');
  const valuesJob = (p) => `values\t${p.cls}\t${p.cls === BASE ? 'base' : p.how}\t${p.body}`;

  const there = (p) => {
    const file = manifest.items[p.cls]?.files[p.body];
    return !!file && fs.existsSync(path.join(work, 'models', file.file)) && (p.cls !== BASE || !!manifest.bodies[p.body]);
  };

  /** Built from these game files, or from ones in which nothing this piece takes has changed. */
  async function current(p) {
    const key = `${p.cls}.${p.body}`;
    if (!there(p)) return false;
    if (builtFrom[key] === pieceStamp(id, p.cls)) return true;
    const record = readPacked(recordFile(key), null);
    if (record?.builder !== BUILDER) return false;
    const [[values], [sums]] = await Promise.all([
      helper.send([valuesJob(p)]),
      helper.send([['sums', ...record.entries.map(([name]) => name)].join('\t')]),
    ]);
    if (!values.ok || !sums.ok || sumOf(values.data) !== record.values) return false;
    if (!record.entries.every(([, sum], i) => sums.data[i] === sum)) return false;
    stamp(key);
    return true;
  }

  /** What the piece just built took from the game, kept for the next update. Without it the piece is built again. */
  async function keep(piece, key, reads) {
    const [values] = await helper.send([valuesJob(piece)]);
    if (!values.ok || !reads) return fs.rmSync(recordFile(key), { force: true });
    fs.mkdirSync(path.join(work, 'built-from'), { recursive: true });
    writePacked(recordFile(key), { builder: BUILDER, entries: reads, values: sumOf(values.data) });
  }

  /** The helper exports and shapes the piece in one job. */
  async function build({ cls, how, body }) {
    const [done] = await helper.send([`gear\t${cls}\t${how}\t${body}`]);
    if (!done.ok) throw Error(done.error);
    // several jobs answer as they end: only a later list takes the place of the one at hand
    if (done.data.turn > turn) {
      turn = done.data.turn;
      manifest = done.data.manifest;
    }
    await keep({ cls, how, body }, `${cls}.${body}`, done.data.reads);
    stamp(`${cls}.${body}`);
    return done.data.made;
  }

  /** The pieces at work, up to `atOnce`. */
  const working = new Set();
  let wake = () => {};
  /** Bodies the helper has read: the first piece of one is built alone, so that the others do not read it over. */
  const read = new Set();

  async function one(next, piece) {
    try {
      const made = (await current(piece)) ? 'already there' : await build(piece);
      if (made !== 'already there') read.add(piece.body);
      // with what is listed now, so that nobody has to read it from disk again
      next.resolve({ made, manifest, from: builtFrom });
    } catch (e) {
      // says which piece the helper was on when it ended: the others only waited
      next.reject(helper.stopped() ? Object.assign(Error(e.message), { during: true }) : e);
    }
  }

  const room = () => new Promise((resolve) => {
    wake = resolve;
    for (const piece of working) void piece.then(resolve);
  });

  async function run() {
    while (waiting.length || working.size) {
      if (!waiting.length || working.size >= atOnce) {
        await room();
        continue;
      }
      const next = waiting[0];
      const { piece } = next;
      try {
        // a patch may be writing the game files: nothing more is read from them by this builder
        if (stampOf(archive) !== files) await helper.abort();
        if (helper.stopped()) throw helper.stopped();
        const base = { cls: BASE, how: 'worn', body: piece.body };
        const needsBase = piece.body !== 's' && piece.cls !== BASE && !(await current(base));
        const alone = needsBase || (piece.body !== 's' && !read.has(piece.body));
        if (alone && working.size) {
          await room();
          continue;
        }
        if (needsBase) {
          // said as the body's: what is missing there says nothing about the piece that was asked for
          await build(base).catch((e) => { throw Error(`body: ${e.message}`); });
          read.add(piece.body);
          continue; // something may have been put to the front meanwhile
        }
        waiting.splice(waiting.indexOf(next), 1);
        const job = one(next, piece).finally(() => working.delete(job));
        working.add(job);
        if (alone) await job;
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
        wake();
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
    },
    async close() {
      await busy;
      await helper.close();
    },
  };
}
