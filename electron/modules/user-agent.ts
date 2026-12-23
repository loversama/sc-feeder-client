/**
 * What the app says about itself on the wire. Nothing that names the player or the PC: these end up in web logs.
 * The server knows the app by the start, "VoidLogClient".
 */
export function userAgent(version: string, platform: string): string {
  const system = platform === 'win32' ? 'Windows' : platform === 'darwin' ? 'macOS' : 'Linux';
  return `VoidLogClient-${version} (${system})`;
}
