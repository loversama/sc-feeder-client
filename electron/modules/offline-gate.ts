/** The one way log text gets into the upload queue: without what was written while offline. Electron-free. */
import { onlineLines, type OfflinePeriod } from '../../shared/offline-periods';
import type { LogPieceQueue, PieceHooks } from './log-piece-queue';

export function logGate(periods: () => OfflinePeriod[], queue: Pick<LogPieceQueue, 'add' | 'waiting'>) {
  /** Per source: whether its last line was one of an offline period. Text with no line before it is not trusted. */
  const last = new Map<string | undefined, boolean>();
  return (chunk: string, channel?: string, hooks: PieceHooks = {}): void => {
    const got = onlineLines(chunk, periods(), last.get(channel) ?? true);
    last.set(channel, got.last);
    if (got.text) return queue.add(got.text, channel, hooks);
    // nothing to send: done with it, unless that would move the log position past text still waiting
    if (queue.waiting) hooks.onDropped?.();
    else hooks.onSent?.();
  };
}
