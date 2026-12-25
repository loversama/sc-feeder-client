/** Stand-ins for everything log-watcher.ts needs besides the reading rules, so the watcher itself runs under node. */
export const seen = {
  log: '',
  /** What reached the parser, one entry per read. */
  parsed: [] as string[],
  uploads: [] as string[],
  /** How long the parser takes. */
  parseMs: 0,
};
export const getCurrentLogPath = () => seen.log;
export const getLogUploads = () => ({});
export const setLogUploads = () => {};
export const parseLogContent = async (content: string) => {
  seen.parsed.push(content);
  if (seen.parseMs) await new Promise((r) => setTimeout(r, seen.parseMs));
};
export const resetParserState = () => {};
export const getMainWindow = () => ({ isDestroyed: () => false, webContents: { send: () => {} } });
export const startNewSession = () => {};
export const endCurrentSession = async () => {};
export const debug = () => {};
export const info = () => {};
export const warn = () => {};
export const error = (...a: unknown[]) => console.error(...a);
export const ensureConnectedAndSendLogChunk = (chunk: string) => void seen.uploads.push(chunk);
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
