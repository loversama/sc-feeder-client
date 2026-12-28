// Stand-ins for what frontend-connection.ts talks to: the socket library records what was opened.
const opened = [];
const setting = { offline: false };
module.exports = {
  opened,
  setting,
  getOfflineMode: () => setting.offline,
  io: (url, opts) => {
    const s = { url, opts, connected: false, closed: false, on: (e, f) => void ((s.handlers ??= {})[e] ??= []).push(f), emit() {}, connect() {}, disconnect: () => void ((s.connected = false), (s.closed = true)), fire: (e, x) => (s.handlers?.[e] ?? []).forEach((f) => f(x)) };
    opened.push(s);
    return s;
  },
  getFreshAccessToken: async () => 'fresh-test-token',
  getPersistedClientId: () => 'test-client',
  getMainWindow: () => null,
  SERVER_URL: 'ws://test.invalid',
  info() {}, warn() {}, error() {}, debug() {}, success() {},
};
