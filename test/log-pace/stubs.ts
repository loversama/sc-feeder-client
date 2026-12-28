/** Stand-ins for everything log-watcher.ts needs besides the reading rules, so the watcher itself runs under node. */
export const seen = {
  log: '',
  /** What reached the parser, one entry per read. */
  parsed: [] as string[],
  uploads: [] as string[],
  /** How long the parser takes. */
  parseMs: 0,
  /** Reads being parsed now, and the most there ever were at once. */
  parsing: 0,
  most: 0,
  /** Upload positions written. */
  positions: [] as unknown[],
};
export const getCurrentLogPath = () => seen.log;
export const getLogUploads = () => ({});
export const setLogUploads = (p: unknown) => void seen.positions.push(p);
export const parseLogContent = async (content: string) => {
  seen.parsed.push(content);
  seen.most = Math.max(seen.most, ++seen.parsing);
  if (seen.parseMs) await new Promise((r) => setTimeout(r, seen.parseMs));
  seen.parsing--;
};
export const resetParserState = () => {};
export const getMainWindow = () => ({ isDestroyed: () => false, webContents: { send: () => {} } });
export const startNewSession = () => {};
export const endCurrentSession = async () => {};
export const debug = () => {};
export const info = () => {};
export const warn = () => {};
export const error = (...a: unknown[]) => console.error(...a);
export const ensureConnectedAndSendLogChunk = (chunk: string, _c?: string, hooks?: { onSent?: () => void }) => { seen.uploads.push(chunk); hooks?.onSent?.(); };
export const isConnected = () => true;
export const getPersistedClientId = () => 'test';
export const noteLogBegin = () => {};
export const noteLogChunk = () => {};
export const noteLogPartyBegin = () => {};
export const noteLogPartyChunk = () => {};
export const channelsReady = () => true;
export const initChannels = async () => {};
export const getActiveChannelName = () => 'LIVE';
export const onActiveChannelChange = () => {};
export const kitStore = { follow: () => {}, stop: () => {} };
