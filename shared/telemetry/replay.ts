/** Plays back test/telemetry/fixtures/session.json (tests and the page preview; not used by the app). */
import type { Obj } from './live-model';

export type SessionFixture = { frames: Array<{ t: number; d: Obj }> };

function patch(base: any, d: any): any {
  if (d === null) return undefined;
  if (typeof d !== 'object' || Array.isArray(d)) return d;
  const out: Obj = base && typeof base === 'object' && !Array.isArray(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(d)) {
    const x = patch(out[k], v);
    if (x === undefined) delete out[k];
    else out[k] = x;
  }
  return out;
}

/** Full frames with their time (ms since the start of the recording). */
export function expandSession(f: SessionFixture): Array<{ t: number; frame: Obj }> {
  let cur: Obj = {};
  return f.frames.map(({ t, d }) => ({ t, frame: (cur = patch(cur, d)) }));
}
