/** How a sign-in in the app can end, and what the sign-in window says about it. Never the server's or the system's own text. */
export type SignInReason = 'wrong' | 'too-many' | 'busy' | 'no-connection' | 'offline' | 'too-long' | 'no-browser' | 'failed';

export type SignInResult = { success: boolean; cancelled?: boolean; reason?: SignInReason; /** who is signed in, for the player themselves */ name?: string | null };

const WORDS: Record<SignInReason, string> = {
  wrong: 'Wrong username, email or password.',
  'too-many': 'Too many tries. It works again in a minute.',
  busy: 'VOIDLOG.GG isn’t answering right now.',
  'no-connection': 'No connection to VOIDLOG.GG.',
  offline: 'Offline mode is on.',
  'too-long': 'The browser took too long, so the sign-in has ended.',
  'no-browser': 'The browser didn’t open.',
  failed: 'The sign-in didn’t work.',
};

export const signInWords = (reason: unknown): string => (typeof reason === 'string' && Object.prototype.hasOwnProperty.call(WORDS, reason) ? WORDS[reason as SignInReason] : WORDS.failed);

/** What a refusal by the server means. `password`: the player typed one, so a 400 or 401 is about that. */
export function reasonOf(status: number, password: boolean): SignInReason {
  if (status === 429) return 'too-many';
  if (status >= 500) return 'busy';
  return password && (status === 400 || status === 401) ? 'wrong' : 'failed';
}

/** What it means when asking the server threw: no way there, no answer in time, or something of our own. */
export function reasonOfError(error: unknown): SignInReason {
  const e = error as { name?: string; message?: string } | null;
  if (e?.name === 'TimeoutError') return 'busy';
  return e?.message === 'fetch failed' ? 'no-connection' : 'failed';
}
