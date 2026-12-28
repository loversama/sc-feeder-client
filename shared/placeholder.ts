/**
 * The game writes "<= UNINITIALIZED =>" where it has no mission text yet. One rule for every place: it is no text.
 * A contract's name stands in where it is known; an end of a contract is kept without a name; anything else has
 * nothing to say and gets no entry.
 */
import { plainMission } from './plain-mission';
import type { KillEvent } from './types';

export const isPlaceholder = (text: unknown): boolean => typeof text === 'string' && text.includes('UNINITIALIZED');

const END_TEXT: Record<string, string> = { mission_complete: 'Contract Complete', mission_failed: 'Contract Failed' };

export function withoutPlaceholder<T extends Partial<KillEvent>>(e: T): T | null {
  const shown = placeholderRule(e);
  return shown && plainMission(shown); // and no colour code of a text pack
}

function placeholderRule<T extends Partial<KillEvent>>(e: T): T | null {
  const { missionName, objectiveText, eventDescription } = e;
  if (!isPlaceholder(missionName) && !isPlaceholder(objectiveText) && !isPlaceholder(eventDescription)) return e;
  const name = isPlaceholder(missionName) ? undefined : missionName;
  const type = String(e.eventType);
  const label = eventDescription?.split(':')[0];
  if (type === 'objective_update') return name ? { ...e, objectiveText: name, eventDescription: `${label}: ${name}` } : null;
  if (!type.startsWith('mission_')) return e;
  if (name) return { ...e, eventDescription: `${label}: ${name}` };
  return END_TEXT[type] ? { ...e, missionName: undefined, eventDescription: END_TEXT[type] } : null;
}
