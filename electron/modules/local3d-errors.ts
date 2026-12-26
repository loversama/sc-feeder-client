/** What a failed build says about why: the gear and the station builder read the helper's words the same way. */

/** The helper saw the game before the app did. */
export const gameRuns = (message: string): boolean => /helper stopped: game running/.test(message);

/** The disk is full. */
export const diskFull = (message: string): boolean => /ENOSPC|no space left|os error (28|112)\b/i.test(message);

/** The PC is in the way, not the thing being built: no room, a file the game's updater holds, a program that is blocked. */
export const pcInTheWay = (message: string): boolean =>
  diskFull(message) || /EBUSY|EPERM|EACCES|ENOMEM|^spawn |os error (5|8|14|32|33)\b|used by another process|access is denied|out of memory/i.test(message);
