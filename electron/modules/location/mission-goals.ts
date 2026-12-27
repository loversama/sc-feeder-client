/** The goals of your missions, for the compass. Read from your own log and kept here: never sent anywhere. */
import { GoalBook, type MissionGoal } from '../../../shared/missions/goals';
import { getTelemetrySettings } from '../config-manager';
import * as logger from '../logger';

export type { MissionGoal };

// numbers only: a contract marked but not accepted in a session says the game writes markers again after a relog
const book = new GoalBook(
  (lines, again) => logger.info('MissionGoals', `session over: ${lines} marker lines, ${again} contracts not accepted in it`),
  (why) => logger.info('MissionGoals', `goal not placed: ${why}`),
);

/** Where the game says the player is, once something here knows. */
export const useGoalSystem = (system: () => string | null): void => {
  book.system = system;
};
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
