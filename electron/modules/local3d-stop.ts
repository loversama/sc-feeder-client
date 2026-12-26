/**
 * Ending the builder with the app. Its helper is a program of its own in the app's folder: left running, it would
 * keep an update from replacing it.
 */
let stop: (() => Promise<void>) | null = null;
export const whenStopping = (fn: () => Promise<void>): void => void (stop = fn);
export const stopLocal3d = (): Promise<void> => stop?.().catch(() => undefined) ?? Promise.resolve();
