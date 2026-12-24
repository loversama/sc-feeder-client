/** What a wall panel says about somebody besides their own readings: where they are, and what happened. */
import { agoText, eventView, isNoiseEvent, type BoardEvent } from '../../../../shared/telemetry/live-model';

export type Happened = { key: string; text: string; tag: string; severity: string; at: string };
export type Note = { place?: string; /** The newest first. */ events?: Happened[]; /** The same as they came, for a Timeline; only while few people are listed. */ log?: BoardEvent[] };
/** The newest events worth saying. */
export const happened = (events: BoardEvent[], most = 8): Happened[] =>
  events
    .filter((e) => !isNoiseEvent(e))
    .slice(0, most)
    .map((e) => {
      const v = eventView(e);
      return { key: String(v.key), text: v.text, tag: v.tag, severity: v.severity, at: e.at };
    })
    .filter((e) => e.text);
export const lastText = (last: Happened, now: number) => `${last.text}, ${agoText(now, last.at)}`;
/** The newest thing that happened to any of these, in words; '' when nothing did. */
export function newestText(ids: string[], notes: Map<string, Note>, now: number): string {
  const newest = ids.flatMap((id) => notes.get(id)?.events?.slice(0, 1) ?? []).sort((a, b) => b.at.localeCompare(a.at))[0];
  return newest ? lastText(newest, now) : '';
}
