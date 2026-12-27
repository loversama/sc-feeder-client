/**
 * The app's own install number: made once, then kept. It lies encrypted (safe storage) and in plain form beside it
 * for systems without one. No Electron import, so it is tested with stand-ins.
 */
export type ClientIdStores = {
  /** null: none kept, or safe storage is not there. */
  readSecure(): string | null;
  writeSecure(id: string): void;
  readPlain(): string | null;
  writePlain(id: string): void;
  make(): string;
  warn(what: string): void;
};

export function keptClientId(s: ClientIdStores): string {
  const attempt = <T>(what: string, run: () => T): T | null => {
    try {
      return run();
    } catch (error) {
      s.warn(`${what} failed: ${(error as Error).message}`);
      return null;
    }
  };
  const secure = attempt('reading safe storage', () => s.readSecure());
  const plain = attempt('reading the settings file', () => s.readPlain());
  const id = secure || plain || s.make();
  // without a key ring the plain copy alone keeps it
  if (secure !== id) attempt('writing safe storage', () => s.writeSecure(id));
  if (plain !== id) attempt('writing the settings file', () => s.writePlain(id));
  return id;
}
