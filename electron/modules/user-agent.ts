/**
 * What the app says about itself on the wire. Nothing that names the player or the PC: these end up in web logs.
 * The server knows the app by the start, "VoidLogClient".
 */
export function userAgent(version: string, platform: string): string {
  const system = platform === 'win32' ? 'Windows' : platform === 'darwin' ? 'macOS' : 'Linux';
  return `VoidLogClient-${version} (${system})`;
}

/** The live connection's query. It is part of the address, so only what the server reads from there. */
export const linkQuery = (clientId: string): Record<string, string> => ({ clientId });
