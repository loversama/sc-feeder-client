/** What the About page says about updates. Pure, so it can be tested without an updater. */
export type UpdateStatus = {
  state: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'failed' | 'unsupported';
  version?: string;
  percent?: number;
  /** When the last check got an answer (ms). */
  checkedAt?: number;
  /** Downloading: when it last moved (ms). */
  movedAt?: number;
  /** Failed: it was the install the player asked for, not a check. */
  install?: boolean;
};

/** A download that has not moved for this long is offered again: not every dead one says so. */
export const STALLED_MS = 5 * 60_000;

export type UpdateSignal =
  | { kind: 'check' }
  | { kind: 'none'; at: number }
  | { kind: 'found'; version: string; at: number; autoDownload: boolean }
  | { kind: 'progress'; percent: number; at?: number }
  | { kind: 'install-failed' }
  | { kind: 'downloaded'; version: string }
  | { kind: 'error' }
  | { kind: 'unsupported' };

export function nextUpdateStatus(s: UpdateStatus, e: UpdateSignal): UpdateStatus {
  const { checkedAt, version } = s;
  switch (e.kind) {
    // The hourly check must not hide a download that is running or finished.
    case 'check':
      return s.state === 'downloading' || s.state === 'ready' ? s : { state: 'checking', checkedAt };
    case 'none':
      return s.state === 'downloading' || s.state === 'ready' ? s : { state: 'latest', checkedAt: e.at };
    case 'found':
      if (s.state === 'ready' && version === e.version) return { ...s, checkedAt: e.at };
      if (s.state === 'downloading' && version === e.version) {
        return e.at - (s.movedAt ?? e.at) < STALLED_MS ? { ...s, checkedAt: e.at } : { state: 'available', version, checkedAt: e.at };
      }
      return e.autoDownload
        ? { state: 'downloading', version: e.version, percent: 0, checkedAt: e.at, movedAt: e.at }
        : { state: 'available', version: e.version, checkedAt: e.at };
    case 'progress': {
      const percent = Math.max(0, Math.min(100, Math.round(e.percent) || 0));
      return { state: 'downloading', version, percent, checkedAt, movedAt: e.at };
    }
    case 'install-failed':
      return { state: 'failed', version, checkedAt, install: true };
    case 'downloaded':
      return { state: 'ready', version: e.version, checkedAt };
    case 'error':
      return s.state === 'ready' ? s : { state: 'failed', version, checkedAt };
    case 'unsupported':
      return { state: 'unsupported' };
  }
}
