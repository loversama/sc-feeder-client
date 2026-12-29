/**
 * The app's side of the chat box look: its own reading thread (hud-worker.ts), and the learned places kept between runs.
 */
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { ChatBox, type ChatLessons } from '../../../shared/location/chat-box';
import type { ChatAsk, ChatReply } from './chat-eye';
import type { ChatEye } from './typer';

const TIMEOUT_MS = 2000;
const file = () => path.join(app.getPath('userData'), 'chat-box.json');

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, (reply: ChatReply | null) => void>();
let learned: boolean | null = null;
let kept: ChatLessons | null = null;
let hwnd = 0;

function keptOnDisk(): ChatLessons | null {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8')) as ChatLessons;
  } catch {
    return null;
  }
}

function start(): Worker {
  const w = new Worker(path.join(app.getAppPath(), 'dist-electron', 'hud-worker.mjs'), { resourceLimits: { maxOldGenerationSizeMb: 256 } });
  const gone = () => {
    if (worker === w) worker = null;
    for (const done of waiting.values()) done(null);
  };
  w.on('message', (m: { id: number; result?: ChatReply }) => waiting.get(m.id)?.(m.result ?? null));
  w.on('error', gone);
  w.on('exit', gone);
  w.unref();
  return w;
}

function ask(what: ChatAsk): Promise<ChatReply | null> {
  try {
    worker ??= start();
  } catch {
    return Promise.resolve(null);
  }
  const id = ++asked;
  return new Promise((resolve) => {
    const done = (reply: ChatReply | null) => {
      clearTimeout(timer);
      waiting.delete(id);
      if (reply) learned = reply.learned;
      resolve(reply);
    };
    const timer = setTimeout(() => done(null), TIMEOUT_MS);
    waiting.set(id, done);
    worker!.postMessage({ ...what, id, hwnd });
  });
}

function keep(reply: ChatReply | null): void {
  if (!reply) return;
  kept = reply.kept;
  try {
    fs.writeFileSync(file(), JSON.stringify(kept));
  } catch {
    // learned again next time
  }
}

/** Has the box been learned? Read from what was kept until the thread has said. */
export function chatLearned(): boolean {
  if (learned !== null) return learned;
  kept ??= keptOnDisk();
  const b = new ChatBox();
  b.load(kept);
  return b.learned;
}

/** The picture before our Enter. `'unreadable'`: the screen can't be looked at, so nothing is typed. */
export async function chatBefore(gameWindow: number): Promise<ChatEye | 'unreadable'> {
  hwnd = gameWindow;
  kept ??= keptOnDisk();
  const before = await ask({ chat: 'before', kept });
  if (!before?.ok) return 'unreadable';
  return {
    learned: before.learned,
    seen: async () => !!(await ask({ chat: 'look' }))?.ok,
    missed: () => void ask({ chat: 'missed' }).then(keep),
  };
}

/** The try was answered: the box was open in the picture after Enter. */
export function chatLesson(): void {
  void ask({ chat: 'lesson' }).then(keep);
}
