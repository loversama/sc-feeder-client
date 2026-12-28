/**
 * The time on a feed row. The formatters are made once: asking a Date to format itself with options builds a new one
 * every time, which cost 12 ms for every redraw of a full feed.
 */
let kept: { of: string; clock: Intl.DateTimeFormat; day: Intl.DateTimeFormat; dayYear: Intl.DateTimeFormat } | null = null;
/** A formatter keeps the language and time zone it was made with: made again when either is another. */
function formats(now: Date) {
  const of = `${globalThis.navigator?.language} ${now.getTimezoneOffset()}`;
  if (kept?.of !== of) {
    kept = {
      of,
      clock: new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }),
      day: new Intl.DateTimeFormat([], { day: 'numeric', month: 'short' }),
      dayYear: new Intl.DateTimeFormat([], { day: 'numeric', month: 'short', year: 'numeric' }),
    };
  }
  return kept;
}

/** Today only the time, this year the day too, older with the year. */
export function feedTime(isoTime: string, now = new Date()): string {
  if (!isoTime) return '';
  const date = new Date(isoTime);
  if (Number.isNaN(date.getTime())) return 'Invalid Time';
  const { clock, day, dayYear } = formats(now);
  if (date.toDateString() === now.toDateString()) return clock.format(date);
  return `${(date.getFullYear() === now.getFullYear() ? day : dayYear).format(date)} ${clock.format(date)}`;
}
