/** The party as the player's own Game.log says it (shared/overlay/log-party.ts), fed by the log watcher. */
import { createLogParty } from '../../shared/overlay/log-party';

const tracker = createLogParty();
const listeners = new Set<() => void>();
let told = tracker.version();
const tell = () => {
  if (tracker.version() === told) return;
  told = tracker.version();
  for (const fn of listeners) fn();
};

export function noteLogPartyBegin(): void {
  tracker.reset();
  tell();
}

export function noteLogPartyChunk(content: string): void {
  for (const line of content.split(/\r?\n/)) tracker.line(line);
  tell();
}

export const getLogParty = () => tracker.state();
export function onLogParty(fn: () => void): void {
  listeners.add(fn);
}
