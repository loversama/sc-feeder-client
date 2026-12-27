/** The app's side of the reading thread (hud-worker.ts): started when first needed, ended when nothing is to be read. */
import { app } from 'electron';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Known } from '../../../shared/location/hud-read';
import type { HudSeen } from './hud-watch';

const TIMEOUT_MS = 10_000;
let worker: Worker | null = null;
let asked = 0;
let waiting: { id: number; done(result: HudSeen): void; failed(err: Error): void } | null = null;

export function releaseReader(): void {
  const w = worker;
  worker = null;
  waiting?.failed(new Error('reading stopped'));
  void w?.terminate();
}

function start(): Worker {
  const w = new Worker(path.join(app.getAppPath(), 'dist-electron', 'hud-worker.mjs'), { resourceLimits: { maxOldGenerationSizeMb: 256 } });
  w.on('message', (m: { id: number; result?: HudSeen; error?: string }) => {
    if (m.id !== waiting?.id) return;
    if (m.error) waiting.failed(new Error(m.error));
    else waiting.done(m.result!);
  });
  const gone = (why: string) => {
    if (worker !== w) return;
    worker = null;
    waiting?.failed(new Error(why));
  };
  w.on('error', (e: Error) => gone(e.message));
  w.on('exit', () => gone('the reading thread ended'));
  return w;
}

/** One look. `'away'`: the game is not in front. One at a time (HudWatch waits for each). */
export function readCorner(known: Known | null): Promise<HudSeen> {
  worker ??= start();
  const id = ++asked;
  return new Promise<HudSeen>((resolve, reject) => {
    const timer = setTimeout(() => {
      releaseReader();
    }, TIMEOUT_MS);
    const end = () => {
      clearTimeout(timer);
      waiting = null;
    };
    waiting = { id, done: (r) => (end(), resolve(r)), failed: (e) => (end(), reject(e)) };
    worker!.postMessage({ id, known });
  });
}
