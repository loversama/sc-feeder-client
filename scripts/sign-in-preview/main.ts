/**
 * The page with a stand-in for the app. `window.standIn` is set by whoever drives it: `browser` and `login` are what the
 * next sign-in answers ('wait' = nothing yet, then `answer(...)`); `calls` lists what the page asked the app for.
 */
type Answer = { success: boolean; error?: string; reason?: string; name?: string; cancelled?: boolean };
type StandIn = { browser: Answer | 'wait'; login: Answer | 'wait'; calls: unknown[][]; answer: (a: Answer) => void };

const w = window as any;
const s: StandIn = (w.standIn = { browser: 'wait', login: 'wait', calls: [], answer: () => {} });
const reply = (a: Answer | 'wait') => (a === 'wait' ? new Promise<Answer>((done) => (s.answer = done)) : Promise.resolve(a));
const note = (name: string, ...args: unknown[]) => void s.calls.push([name, ...args]);
w.logMonitorApi = new Proxy(
  {
    authLoginInBrowser: () => (note('browser'), reply(s.browser)),
    onBrowserNotOpened: (cb: () => void) => ((w.standIn.notOpened = cb), () => {}),
    authCancelBrowserLogin: async () => (note('cancel'), s.answer({ success: false, cancelled: true })),
    authLogin: (id: string) => (note('login', id), reply(s.login)), // never the password
  } as Record<string, unknown>,
  { get: (t, k: string) => t[k] ?? (async (...a: unknown[]) => (note(k, ...a), true)) },
);
await import('../../src/login');
