/** The goals of your missions, for the compass. Read from your own log and kept here: never sent anywhere. */
import { GoalBook, type MissionGoal } from '../../../shared/missions/goals';
import { getTelemetrySettings } from '../config-manager';

export type { MissionGoal };

const book = new GoalBook();
const listeners = new Set<() => void>();

/** One line of the live log. */
export function noteGoalLine(line: string): void {
  if (book.note(line)) for (const cb of listeners) cb();
}

/** Empty when the setting is off. */
export const missionGoals = (): MissionGoal[] => (getTelemetrySettings().missionGoals ? book.goals() : []);

export function onMissionGoalsChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
