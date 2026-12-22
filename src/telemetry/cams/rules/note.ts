/** What a wall panel says about somebody besides their own readings: where they are, and what happened last. */
import { agoText, eventView, isNoiseEvent, type BoardEvent } from '../../../../shared/telemetry/live-model';

export type Note = { place?: string; last?: { text: string; at: string } };
/** The newest event worth saying. */
export function lastOf(events: BoardEvent[]): Note['last'] {
  const e = events.find((x) => !isNoiseEvent(x));
  return e ? { text: eventView(e).text, at: e.at } : undefined;
}
export const lastText = (last: NonNullable<Note['last']>, now: number) => `${last.text}, ${agoText(now, last.at)}`;
