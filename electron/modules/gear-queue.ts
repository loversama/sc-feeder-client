/**
 * What the development builder works through when nothing on screen waits: the player's own gear, then gear somebody
 * was seen in lately, then the rest. What is built is in the builder's manifest; this file keeps what a restart would
 * otherwise lose (paused, own and seen classes, what could not be built from these game files).
 */
import fs from 'node:fs/promises';
import path from 'node:path';

/** Gear seen longer ago than this is built with the rest. */
const SEEN_MS = 60 * 86_400_000;
const SEEN_MAX = 500;

export type QueueState = { paused: boolean; body: 'm' | 'f'; own: string[]; seen: Record<string, number>; failed: Record<string, string>; /** Of those: nothing in the game to build them from. */ never: Record<string, string> };

/** Every class of armour, backpack and handheld gun among the game's item names. */
export const allGear = (classes: readonly string[]): string[] =>
  classes.filter((c) => (/_(helmet|core|arms|legs|backpack)_|undersuit|flightsuit/.test(c) || /_(rifle|pistol|smg|shotgun|sniper|lmg|hmg|glauncher)_/.test(c)) && !/_mag(_|$)|^carryable_/.test(c)).sort();

export function gearQueue(file: string, now: () => number = Date.now) {
  let state: QueueState = { paused: false, body: 'm', own: [], seen: {}, failed: {}, never: {} };
  let writing: Promise<void> = Promise.resolve();
  const loaded = fs.readFile(file, 'utf8').then((text) => void (state = { ...state, ...(JSON.parse(text) as QueueState) })).catch(() => undefined);
  // written beside and renamed over, one write after the other
  const save = () =>
    (writing = writing.then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(`${file}.tmp`, JSON.stringify(state));
      await fs.rename(`${file}.tmp`, file);
    }).catch(() => undefined));

  return {
    loaded,
    get state() {
      return state;
    },
    async pause(paused: boolean): Promise<void> {
      await loaded;
      state.paused = paused;
      await save();
    },
    /** A view asked for these; `own` is what the player wears now. */
    async asked(classes: readonly string[], own: readonly string[], body: 'm' | 'f', mine = true): Promise<void> {
      await loaded;
      if (own.length) state.own = [...own];
      // the body the player's own gear was last asked for on
      if (mine && classes.some((c) => state.own.includes(c))) state.body = body;
      for (const cls of classes) if (!state.own.includes(cls)) state.seen[cls] = now();
      const recent = Object.entries(state.seen).filter(([, at]) => now() - at < SEEN_MS).sort((a, b) => b[1] - a[1]);
      state.seen = Object.fromEntries(recent.slice(0, SEEN_MAX));
      await save();
    },
    async failed(key: string, files: string, never = false): Promise<void> {
      await loaded;
      state.failed[key] = files;
      if (never) state.never[key] = files;
      await save();
    },
    /** In the order to build: own, seen lately (the latest first), the rest. */
    order(everything: readonly string[], own: readonly string[]): string[] {
      if (own.length) state.own = [...own];
      const seen = Object.entries(state.seen).sort((a, b) => b[1] - a[1]).map(([cls]) => cls);
      return [...new Set([...state.own, ...seen, ...everything])];
    },
    settled: () => writing,
  };
}
