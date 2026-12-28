/**
 * Keeps the player signed in. The one place that renews the login; everybody else asks for a token.
 * The server retires a refresh token when it is used, so two owners of one login sign each other out.
 *
 *  - one renewal at a time, a little before the access token runs out;
 *  - no connection, a server error, a proxy's error page: the login stays and the renewal is tried again. The first
 *    retries are quick, because an answer that got lost leaves the old token valid for a minute only;
 *  - only the server itself saying 401 ends the login.
 *
 * Electron-free: everything comes in through LoginDeps (test/login/login.test.ts).
 */
export type LoginUser = { userId: string; username: string; /** what to call them (shared/own-name.ts) */ displayName?: string | null; rsiHandle: string | null; rsiMoniker: string | null; avatar: string | null; roles: string[] };
export type Renewal = { kind: 'ok'; access: string; refresh: string; user: LoginUser } | { kind: 'rejected' } | { kind: 'unavailable'; why: string };

export type LoginDeps = {
  refreshToken: () => string | null;
  accessToken: () => string | null;
  request: (refreshToken: string) => Promise<Renewal>;
  renewed: (r: Extract<Renewal, { kind: 'ok' }>) => Promise<void> | void;
  /** The server refused the login: it is gone. */
  lost: () => Promise<void> | void;
  log?: (level: 'info' | 'warn', msg: string) => void;
  now?: () => number;
};

const RETRY_MS = [5_000, 10_000, 20_000, 30_000, 60_000, 120_000, 300_000];
const MIN_VALID_MS = 60_000;

/** What the server's answer to a renewal means. Never throws. */
export async function readRenewal(res: Pick<Response, 'status' | 'ok' | 'json'>): Promise<Renewal> {
  let body: any = null;
  try {
    body = await res.json();
  } catch { /* not from our server */ }
  if (res.status === 401 && body && typeof body === 'object') return { kind: 'rejected' };
  if (!res.ok) return { kind: 'unavailable', why: `status ${res.status}` };
  const u = body?.user;
  if (!body?.access_token || !body?.refresh_token || !u?.id || !u?.username) return { kind: 'unavailable', why: 'incomplete answer' };
  return {
    kind: 'ok', access: body.access_token, refresh: body.refresh_token,
    user: { userId: u.id, username: u.username, displayName: u.displayName || null, rsiHandle: u.rsiHandle || null, rsiMoniker: u.rsiMoniker || null, avatar: u.avatar || null, roles: u.roles || ['user'] },
  };
}

export class LoginKeeper {
  #d: LoginDeps;
  #running: Promise<Renewal['kind'] | 'none'> | null = null;
  #timer: NodeJS.Timeout | null = null;
  #fails = 0;
  #seen = { token: '', at: 0 };
  #now: () => number;

  constructor(deps: LoginDeps) {
    this.#d = deps;
    this.#now = deps.now ?? Date.now;
  }

  /** Renew now. Callers at the same time share one request. */
  renew(): Promise<Renewal['kind'] | 'none'> {
    this.#running ??= this.#renew().finally(() => {
      this.#running = null;
      this.plan();
    });
    return this.#running;
  }

  async #renew(): Promise<Renewal['kind'] | 'none'> {
    const used = this.#d.refreshToken();
    if (!used) return 'none';
    let r: Renewal;
    try {
      r = await this.#d.request(used);
    } catch (err) {
      r = { kind: 'unavailable', why: (err as Error)?.message ?? String(err) };
    }
    // Signed in again, or out, while we waited: that is the login now, not this answer.
    if (this.#d.refreshToken() !== used) return this.#d.refreshToken() ? 'ok' : 'none';
    if (r.kind === 'unavailable') {
      this.#fails++;
      this.#d.log?.('warn', `Login not renewed (${r.why}); still signed in, trying again`);
      return r.kind;
    }
    this.#fails = 0;
    if (r.kind === 'ok') {
      await this.#d.renewed(r);
    } else {
      this.#d.log?.('warn', 'The server no longer accepts this login');
      await this.#d.lost();
    }
    return r.kind;
  }

  /**
   * When the access token runs out, by this PC's clock: its life counted from when we got it. A PC clock that is
   * ahead would otherwise see every new token as old, and renew without end. 0 = not readable.
   */
  #end(): number {
    const token = this.#d.accessToken();
    if (!token) return 0;
    if (this.#seen.token !== token) this.#seen = { token, at: this.#now() };
    const life = lifeOf(token);
    return life ? this.#seen.at + life : 0;
  }

  /** Still good for a while? A token without a readable end is taken at its word. */
  #valid(forMs: number): boolean {
    const end = this.#end();
    return !!this.#d.accessToken() && (!end || end - this.#now() > forMs);
  }

  /** An access token that will not run out on the way, renewed first when needed; null when there is none to give. */
  async fresh(waitMs = 20_000): Promise<string | null> {
    if (!this.#d.refreshToken()) return null;
    if (!this.#valid(this.#margin())) {
      let t: NodeJS.Timeout | undefined;
      await Promise.race([this.renew(), new Promise((r) => (t = setTimeout(r, waitMs)))]);
      clearTimeout(t);
    }
    return this.#valid(0) ? this.#d.accessToken() : null;
  }

  /** Set the next renewal: after signing in, after every renewal, and when the PC wakes up. */
  plan(): void {
    this.stop();
    if (!this.#d.refreshToken()) return;
    const end = this.#end();
    let wait: number;
    if (this.#fails) wait = RETRY_MS[Math.min(this.#fails, RETRY_MS.length) - 1];
    else if (this.#d.accessToken() && !end) return;
    else wait = Math.max(0, end - this.#now() - 2 * this.#margin());
    this.#timer = setTimeout(() => void this.renew(), wait);
    this.#timer.unref?.();
  }

  stop(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  /** One minute, less for tokens that live shorter than a few minutes. */
  #margin(): number {
    const life = lifeOf(this.#d.accessToken());
    return life > 0 ? Math.min(MIN_VALID_MS, life / 5) : MIN_VALID_MS;
  }
}

const claims = (token: string | null | undefined): any => {
  try {
    return JSON.parse(Buffer.from((token ?? '').split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
};
const lifeOf = (token: string | null): number => Math.max(0, (Number(claims(token)?.exp) - Number(claims(token)?.iat)) * 1000) || 0;
/** Whose token this is; null when it is not one of the server's. */
export const ownerOf = (token: string | null | undefined): string | null => (typeof claims(token)?.sub === 'string' ? claims(token).sub : null);

/** The refresh_token cookies among `cookies` that hold the login of `me` (refresh-cookies.ts). */
export function playersRefreshCookies<C extends { name: string; value: string }>(cookies: C[], me: string | null): C[] {
  if (!me) return [];
  return cookies.filter((c) => c.name === 'refresh_token' && ownerOf(c.value) === me);
}
