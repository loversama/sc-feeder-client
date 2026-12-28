/**
 * When offline mode was on. What the game wrote in that time is never sent, not by the live log, not by the scan of
 * old logs, not after a restart: the periods are kept in the settings and every upload is checked against them.
 */
export type OfflinePeriod = { from: number; to: number | null };

/** The periods with the setting's state at `now` written in. The same array when nothing changes. */
export function notePeriod(periods: OfflinePeriod[], offline: boolean, now: number): OfflinePeriod[] {
  const last = periods[periods.length - 1];
  if (offline === (last?.to === null)) return periods;
  return offline ? [...periods, { from: now, to: null }] : [...periods.slice(0, -1), { from: last!.from, to: now }];
}

export const offlineAt = (periods: OfflinePeriod[], at: number): boolean => periods.some((p) => at >= p.from && (p.to === null || at < p.to));

const STAMP = /^\uFEFF?<(\d{4}-\d\d-\d\dT[\d:.]+Z)>/;

/**
 * Game.log text without the lines of an offline period. A line without a time follows the last one before it;
 * `before` says what that was for text that came earlier.
 */
export function onlineLines(text: string, periods: OfflinePeriod[], before: boolean): { text: string; last: boolean } {
  if (!periods.length) return { text, last: false };
  let drop = before;
  let kept = '';
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const stamp = line.match(STAMP);
    if (stamp) drop = offlineAt(periods, Date.parse(stamp[1]));
    if (!drop) kept += line;
  }
  return { text: kept, last: drop };
}
