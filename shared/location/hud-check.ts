/**
 * Whether what was read off the screen can be true. A misread digit is the danger, so a reading is only taken when it
 * fits the game's own other line for the same place and the reading a moment before. Pure.
 */
import { bodyAt, type Vec } from './geo';
import type { Hud } from './hud-read';

/** The two rows print the same place in two frames: further apart than this (metres) means a misread. */
const FRAMES_M = 100;
/** Between two readings: the speed telemetry gives, with room, and this much on top. */
const SPEED_ROOM = 1.3;
const SLACK_M = 150;
/** An older reading says nothing about this one. */
const PAIR_MS = 5000;

const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The system's position against the camera's position on the planet: same distance from its centre, same height on its axis. */
export function framesAgree(root: Vec, camPos: Vec, system: string | null): boolean {
  const body = bodyAt(root, system);
  if (!body) return false;
  return Math.abs(distance(root, body.centre) - Math.hypot(camPos.x, camPos.y, camPos.z)) <= FRAMES_M && Math.abs(root.z - body.centre.z - camPos.z) <= FRAMES_M;
}

export class HudCheck {
  #last: { root: Vec; at: number; speed: number } | null = null;

  forget(): void {
    this.#last = null;
  }

  /** The position to take, or null. `speed`: from telemetry, metres a second; null on foot. */
  accept(hud: Pick<Hud, 'root' | 'camPos'>, at: number, speed: number | null, system: string | null): Vec | null {
    const { root, camPos } = hud;
    if (!root) return null;
    // near a body both rows are there and have to agree; in open space there is only the one
    if (camPos && bodyAt(root, system) && !framesAgree(root, camPos, system)) return null;
    const before = this.#last;
    const now = { root, at, speed: speed ?? 0 };
    this.#last = now;
    if (!before || at - before.at > PAIR_MS) return null;
    const reach = (Math.max(before.speed, now.speed) * SPEED_ROOM * (at - before.at)) / 1000 + SLACK_M;
    return distance(before.root, root) <= reach ? root : null;
  }
}
