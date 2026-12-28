/**
 * Choices kept in web storage that name people or orgs, or are about oneself: one set per account, so that nobody
 * else signing in on this PC is shown them or has them used. How the page looks stays for everybody (plain
 * localStorage). A choice made before this belongs to the first account that reads it; a guest never gets it.
 */
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function accountStore(storage: Store, account: string | null) {
  const own = (key: string) => `${key}@${account ?? 'guest'}`;
  return {
    get(key: string): string | null {
      const kept = storage.getItem(own(key));
      if (kept !== null || !account) return kept;
      const before = storage.getItem(key);
      if (before !== null) {
        storage.setItem(own(key), before);
        storage.removeItem(key);
      }
      return before;
    },
    set: (key: string, value: string) => storage.setItem(own(key), value),
  };
}
