/**
 * Where Star Citizen is on a Windows PC, when nobody has chosen its folder: the places the RSI Launcher's own log
 * names, and the usual folders on every drive. Only these are looked at, no drive is searched through. Of several
 * installations the one played last wins. No Electron import.
 */
import fsp from 'node:fs/promises';
import { discoverChannels, joinPath } from './game-channels';

/** Below a drive: where people put the game. */
const USUAL: string[][] = [
  ['Program Files', 'Roberts Space Industries', 'StarCitizen'],
  ['Roberts Space Industries', 'StarCitizen'],
  ['StarCitizen'],
  ['Games', 'StarCitizen'],
  ['Games', 'Roberts Space Industries', 'StarCitizen'],
  ['Program Files', 'StarCitizen'],
  ['RSI', 'StarCitizen'],
];

export const DRIVES = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((d) => `${d}:\\`);

/** A mapped network drive that is away can take very long to say so. */
const LOOK_MS = 3000;
const within = <T>(p: Promise<T>, otherwise: T): Promise<T> =>
  Promise.race([p.catch(() => otherwise), new Promise<T>((r) => setTimeout(() => r(otherwise), LOOK_MS).unref?.())]);

/** Game folders named in the RSI Launcher's log (…\\StarCitizen\\LIVE, with any number of backslashes). */
export function launcherRoots(log: string): string[] {
  const found = new Set<string>();
  for (const m of log.matchAll(/([A-Za-z]:[\\/]+(?:[^\\/"'\r\n:*?<>|()[\]]+[\\/]+)*?StarCitizen)[\\/]+(?:LIVE|PTU|EPTU|HOTFIX|TECH-PREVIEW)\b/g)) {
    found.add(m[1].replace(/[\\/]+/g, '\\'));
  }
  return [...found];
}

export type FoundGame = { root: string; logPath: string };

export async function findWindowsGame(o: { drives?: string[]; launcherLog?: string | null } = {}): Promise<FoundGame | null> {
  const present = (await Promise.all((o.drives ?? DRIVES).map((d) => within(fsp.stat(d).then(() => d), null)))).filter((d): d is string => !!d);
  const roots = new Set([...launcherRoots(o.launcherLog ?? ''), ...present.flatMap((d) => USUAL.map((parts) => joinPath(d, ...parts)))]);
  const all = await Promise.all(
    [...roots].map(async (root) => ({ root, channels: await within(discoverChannels(root), []) })),
  );
  let best: (FoundGame & { at: number }) | null = null;
  for (const { root, channels } of all) {
    if (!channels.length) continue;
    const newest = channels.reduce((a, b) => (b.mtimeMs > a.mtimeMs ? b : a));
    if (!best || newest.mtimeMs > best.at) best = { root, logPath: newest.logPath, at: newest.mtimeMs };
  }
  return best && { root: best.root, logPath: best.logPath };
}
