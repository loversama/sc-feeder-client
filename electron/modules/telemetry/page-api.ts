/**
 * The Telemetry page's requests to VOIDLOG.GG as the signed-in player. One place builds the address: every server
 * route lives under /api (a path without it is a 404). The token stays in this process.
 *
 * `null` = no answer at all (offline, refused, timed out, or the login could not be renewed). Callers check
 * "signed in" themselves before asking. Any HTTP answer, also an error, comes back with its status.
 * Failures are logged with the status and the route only: never a token, a player id or an org tag, and once per
 * change, because boards are asked for every few seconds.
 */
export type PageApiDeps = {
  /** SERVER_API_URL: scheme and host, without /api. */
  base: string;
  /** A token that still works. null while signed in = it could not be renewed, so nothing was asked. */
  token: () => Promise<string | null>;
  warn: (msg: string) => void;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

export const apiUrl = (base: string, path: string): string => `${base.replace(/\/+$/, '')}/api${path}`;

/** The route without what it names: /api/telemetry/board/org/:tag */
export const routeOf = (path: string): string =>
  `/api${path.split('?')[0]}`.replace(/\/org\/[^/]+(\/[^/]+)?/, (_m, user?: string) => `/org/:tag${user ? '/:player' : ''}`);

type Heard = (path: string, data: unknown) => void;
const listeners = new Set<Heard>();
/**
 * The admin map list names everybody, not the people this player shares something with. It is for whoever asked and for
 * nobody else: a listener may keep what it hears.
 */
export const isAdminList = (path: string): boolean => new URL(path, 'http://app').searchParams.getAll('scope').includes('admin');

/** Told of every good answer to the app's own reads, of whichever window asked, but never of an admin list: nothing is asked for a listener. */
export function onPageAnswer(listener: Heard): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function createPageApi(d: PageApiDeps) {
  const last = new Map<string, string>();
  const note = (path: string, outcome: string) => {
    const route = routeOf(path);
    // Per address: with several orgs asked, one that fails and one that works must not take turns in the log.
    const before = last.get(path) ?? 'ok';
    if (before === outcome) return;
    last.set(path, outcome);
    d.warn(outcome === 'ok' ? `GET ${route} works again` : `GET ${route} failed: ${outcome}`);
  };

  async function request<T>(path: string, read: (r: Response) => Promise<T>): Promise<{ status: number; data: T | null } | null> {
    const token = await d.token();
    if (!token) {
      note(path, 'not asked, the login could not be renewed');
      return null;
    }
    let res: Response;
    try {
      res = await (d.fetch ?? fetch)(apiUrl(d.base, path), { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(d.timeoutMs ?? 10_000) });
    } catch {
      note(path, 'no answer');
      return null;
    }
    if (!res.ok) {
      note(path, `HTTP ${res.status}`);
      // A refused party says why in its body; no other refusal is read.
      if (res.status === 403 && path === '/telemetry/board/party') return { status: res.status, data: (await res.json().catch(() => null)) as T | null };
      void res.body?.cancel().catch(() => undefined);
      return { status: res.status, data: null };
    }
    try {
      const data = await read(res);
      note(path, 'ok');
      for (const heard of isAdminList(path) ? [] : listeners) {
        try {
          heard(path, data);
        } catch {
          // a listener's fault is not this request's
        }
      }
      return { status: res.status, data };
    } catch {
      note(path, `HTTP ${res.status}, unreadable answer`);
      return { status: res.status, data: null };
    }
  }

  return {
    /** A change the player asked for. True = the server took it. */
    post: async (path: string, body: unknown): Promise<boolean> => {
      const token = await d.token();
      if (!token) return false;
      try {
        const res = await (d.fetch ?? fetch)(apiUrl(d.base, path), { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(d.timeoutMs ?? 10_000) });
        void res.body?.cancel().catch(() => undefined);
        if (!res.ok) d.warn(`POST ${routeOf(path)} failed: HTTP ${res.status}`);
        return res.ok;
      } catch {
        d.warn(`POST ${routeOf(path)} failed: no answer`);
        return false;
      }
    },
    get: async (path: string): Promise<{ status: number; body: any } | null> => {
      const r = await request(path, (res) => res.json());
      return r && { status: r.status, body: r.data };
    },
    getBytes: async (path: string): Promise<{ status: number; bytes: Uint8Array | null } | null> => {
      const r = await request(path, async (res) => new Uint8Array(await res.arrayBuffer()));
      return r && { status: r.status, bytes: r.data };
    },
  };
}
