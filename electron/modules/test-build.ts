/**
 * The test build (electron-builder.testbuild.json5): its own name, so its own settings folder and its own lock, beside
 * the installed VOIDLOG. It never updates itself, never registers to start with Windows, and does not type while the
 * installed one runs.
 */
import { app } from 'electron';
import { execFile } from 'node:child_process';
import { tasklistPath } from './game-detect';
import { otherTypist } from '../../shared/location/other-app';

export const isTestBuild = (): boolean => app.getName().startsWith('VOIDLOG.GG Test');

const LOOK_MS = 15_000;
let found: string | null = null;
let lookedAt = -Infinity;
let looking = false;

/** Why the test build must not type, or null. Looks at the running programs now and then, never waiting for it. */
export function otherAppTyping(now: number = Date.now()): string | null {
  if (!isTestBuild() || process.platform !== 'win32') return null;
  if (!looking && now - lookedAt >= LOOK_MS) {
    looking = true;
    execFile(tasklistPath(), ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 30_000, maxBuffer: 4 << 20 }, (err, out) => {
      looking = false;
      lookedAt = Date.now();
      // a failed look keeps what the last one saw
      if (!err) found = otherTypist(out);
    });
  }
  return lookedAt === -Infinity ? 'looking for your other VOIDLOG' : found;
}
