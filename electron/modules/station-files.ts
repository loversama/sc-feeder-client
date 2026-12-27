/**
 * Stations built on this PC (helper/local3d/bake/station.mjs), handed to the map in place of the server's body files.
 * Development only: a folder named by VOIDLOG_STATION_DIR, holding the builder's publish.json and what it lists.
 * Nothing else in the folder can be asked for.
 */
import fs from 'node:fs';
import path from 'node:path';

export const stationDir = (isPackaged: boolean, env: NodeJS.ProcessEnv): string | null => (!isPackaged && env.VOIDLOG_STATION_DIR) || null;

type Listed = { file: string; bytes: number };
type Published = { version: number; bodies: Record<string, Record<string, Listed>> };
export type StationAnswer = { type: string; body: Buffer };

const ROOT = '/api/map-bodies';

/** The answer for a path of the website, or null when it is not one of ours. */
export function stationAnswer(dir: string, pathname: string): StationAnswer | null {
  if (pathname !== ROOT && !pathname.startsWith(`${ROOT}/f/`)) return null;
  let published: Published;
  try {
    published = JSON.parse(fs.readFileSync(path.join(dir, 'publish.json'), 'utf8'));
  } catch {
    return null;
  }
  const bodies = Object.entries(published.bodies ?? {});
  if (pathname === ROOT) {
    const listed = bodies.map(([id, files]) => [id, { files: Object.fromEntries(Object.entries(files).map(([key, f]) => [key, { url: `${ROOT}/f/${f.file}`, bytes: f.bytes }])) }]);
    return { type: 'application/json', body: Buffer.from(JSON.stringify({ version: published.version, bodies: Object.fromEntries(listed) })) };
  }
  const name = pathname.slice(ROOT.length + 3);
  if (!bodies.some(([, files]) => Object.values(files).some((f) => f.file === name)) || name !== path.basename(name)) return null;
  try {
    return { type: name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : 'application/octet-stream', body: fs.readFileSync(path.join(dir, name)) };
  } catch {
    return null;
  }
}
