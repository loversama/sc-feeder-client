/**
 * The app's side of the reading thread (hud-worker.ts): started when first needed, ended when nothing is to be read.
 * It names the game's window (the body cam's verified one) and hands over the body cam's picture when there is one.
 */
import { app } from 'electron';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Known } from '../../../shared/location/hud-read';
import { bodycamCorner, findGameWindow } from '../bodycam-manager';
import { hwndFromSourceId } from '../bodycam-window';
import { CORNER } from './hud-grab';
import type { HudSeen } from './hud-watch';

const TIMEOUT_MS = 10_000;
/** The window's owner is checked again this often; while there is none, not more often than the second. */
const CHECK_AGAIN_MS = 5 * 60_000;
const FIND_EVERY_MS = 30_000;
/** A body cam picture older than this is not used. */
const CAM_FRESH_MS = 1500;
let game = 0;
let foundAt = 0;

/** The verified game window's handle, 0 = none. */
async function gameWindow(): Promise<number> {
  if (Date.now() - foundAt >= (game ? CHECK_AGAIN_MS : FIND_EVERY_MS)) {
    foundAt = Date.now();
    const found = await findGameWindow();
    game = Number((found && hwndFromSourceId(found.sourceId)) || 0);
  }
  return game;
}
let worker: Worker | null = null;
let asked = 0;
let waiting: { id: number; done(result: HudSeen): void; failed(err: Error): void } | null = null;

export function releaseReader(): void {
  game = foundAt = 0;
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

/** One look. `'away'`: the game's window can not be seen; `'covered'`: another lies over its corner. One at a time (HudWatch waits for each). */
export async function readCorner(known: Known | null, camera = false): Promise<HudSeen> {
  const hwnd = await gameWindow();
  if (!hwnd) return 'away';
  // never starts the body cam and never asks it for more pictures: only what it has
  const cam = camera ? null : await bodycamCorner(CORNER.width, CORNER.height, CAM_FRESH_MS).catch(() => null);
  worker ??= start();
  const id = ++asked;
  const seen = await new Promise<HudSeen>((resolve, reject) => {
    const timer = setTimeout(releaseReader, TIMEOUT_MS);
    const end = () => {
      clearTimeout(timer);
      waiting = null;
    };
    waiting = { id, done: (r) => (end(), resolve(r)), failed: (e) => (end(), reject(e)) };
    worker!.postMessage({ id, known, hwnd, cam, camera });
  });
  // away: perhaps the game was started again and has a new window
  if (seen === 'away' && Date.now() - foundAt >= FIND_EVERY_MS) foundAt = 0;
  return seen;
}
