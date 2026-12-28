/** A contract's or an objective's words without codes, the reward note in its own field. Safe to run twice. */
import { nameNote } from './name-note';
import type { KillEvent } from './types';

export function plainMission<T extends Partial<KillEvent>>(e: T): T {
  const type = String(e.eventType);
  if (!type.startsWith('mission_') && type !== 'objective_update') return e;
  const name = nameNote(e.missionName);
  const objective = nameNote(e.objectiveText);
  let said = e.eventDescription;
  if (said && e.missionName) said = said.replace(e.missionName, name.name);
  if (said && e.objectiveText) said = said.replace(e.objectiveText, objective.name);
  const description = nameNote(said);
  const note = name.note || objective.note || description.note || e.missionNote;
  if (name.name === (e.missionName ?? '') && objective.name === (e.objectiveText ?? '') && description.name === (e.eventDescription ?? '')) return e;
  return {
    ...e,
    ...(e.missionName !== undefined ? { missionName: name.name || undefined } : {}),
    ...(e.objectiveText !== undefined ? { objectiveText: objective.name || undefined } : {}),
    ...(e.eventDescription !== undefined ? { eventDescription: description.name.replace(/:$/, '') } : {}),
    ...(note ? { missionNote: note } : {}),
  };
}
