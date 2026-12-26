/**
 * Ending the builder with the app. Its helper is a program of its own in the app's folder: left running, it would
 * keep an update from replacing it.
 */
/** The gear builder and the station builder each say how they end; asked again, the newer word counts. */
const stops = new Map<string, () => Promise<void>>();
export const whenStopping = (fn: () => Promise<void>, who = 'gear'): void => void stops.set(who, fn);
export const stopLocal3d = async (): Promise<void> => {
  await Promise.all([...stops.values()].map((stop) => stop().catch(() => undefined)));
};
