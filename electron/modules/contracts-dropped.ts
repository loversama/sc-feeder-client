/** The parser says the running contracts are gone (lost connection, quit, new session); live readings forget them too. */
const listeners = new Set<() => void>();
export const onContractsDropped = (fn: () => void): void => void listeners.add(fn);
export const contractsDropped = (): void => listeners.forEach((fn) => fn());
