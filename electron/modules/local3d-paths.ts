/** Where the pieces of the local 3D builder are: the helper program that ships with the app, and the game's archive. */
import path from 'node:path';

const PROGRAM = process.platform === 'win32' ? 'voidlog-local3d.exe' : 'voidlog-local3d';

/** In a packaged app beside app.asar (electron-builder extraResources); in development the staged build, or VOIDLOG_LOCAL3D. */
export function helperProgram(d: { packaged: boolean; resources: string; appPath: string; env: Record<string, string | undefined> }): string {
  if (d.packaged) return path.join(d.resources, 'local3d', PROGRAM);
  return d.env.VOIDLOG_LOCAL3D || path.join(d.appPath, 'helper', 'local3d', 'dist', PROGRAM);
}

/**
 * The game's archive, without the player typing a path: LIVE under the game folder the app follows, else the one
 * beside the Game.log it reads. null when neither is there.
 */
export function gameArchive(d: { root: string; logPath: string; exists: (file: string) => boolean }): string | null {
  const beside = (folder: string) => path.join(folder, 'Data.p4k');
  const candidates = [d.root && beside(path.join(d.root, 'LIVE')), d.logPath && beside(path.dirname(d.logPath))];
  return candidates.find((file): file is string => !!file && d.exists(file)) ?? null;
}
