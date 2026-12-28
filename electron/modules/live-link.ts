/**
 * The second connection for live values: a plain WebSocket, only when the server names an address at sign-in. When it
 * names none, nothing changes. It carries values where the newest is all that counts; everything else stays on the main
 * connection. Electron-free: what opens, asks, counts time and draws chance is injected.
 */
export type LiveKind = 'snapshot' | 'position' | 'motion' | 'now' | 'map';
type Rated = 'snapshot' | 'position' | 'motion' | 'map';
type OldKind = 'snapshot' | 'position';

/** What this module needs of a `ws` socket. */
export type LiveSocket = {
  on(event: string, fn: (...args: any[]) => void): unknown;
  send(data: string): void;
  close(code?: number): void;
  terminate(): void;
  readonly readyState: number;
  readonly bufferedAmount: number;
};

export type LiveLinkDeps = {
  open(url: string, options: typeof SOCKET_OPTIONS): LiveSocket;
  /** A new ticket: the server's object, null = switched off, undefined = no answer. */
  ask(): Promise<unknown>;
  /** A clock that cannot be set (performance.now()). */
  now(): number;
  random(): number;
  /** Runs `fn` in `ms`; returns how to take it back. */
  after?(ms: number, fn: () => void): () => void;
  /** The app's own server address is local (development). */
  allowLocal: boolean;
  version: string;
  log(line: string): void;
};

export const SOCKET_OPTIONS = { perMessageDeflate: false, followRedirects: false, handshakeTimeout: 8000, maxPayload: 65536 };
const OPEN = 1;
const WELCOME_MS = 5000;
/** This long after sign-in, a new address or a lost connection, nothing goes over the main one in its place. */
const QUIET_MS = 10_000;
const STEADY_MS = 60_000;
/** Seconds from, to: the next attempt is drawn between them. */
const LADDER: Array<[number, number]> = [[1, 6], [2, 6], [5, 15], [15, 30], [30, 60], [60, 120], [150, 300]];
const AFTER_SECOND_REFUSAL = 3;
/** A ticket with less than this left is not used to open. */
const TICKET_SPARE_MS = 30_000;
/** A value this much earlier than its pace still counts as in time. */
const PACE_SLACK_MS = 50;
const SLOW_BYTES = 32 * 1024;
const RATED: Rated[] = ['snapshot', 'position', 'motion', 'map'];

type Info = { url: string; ticket: string; lasts: number; old: Partial<Record<OldKind, number>> };
type Welcome = { takes: Partial<Record<Rated, number>>; ship: boolean; jump: boolean; ping: number };

const record = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const within = (x: unknown, from: number, to: number): number | undefined =>
  typeof x === 'number' && !Number.isNaN(x) ? Math.max(from, Math.min(to, x)) : undefined;

/** The address the server may name: its own domain over TLS, nothing hidden in it. Null = not used. */
export function liveAddress(url: unknown, allowLocal: boolean): string | null {
  if (typeof url !== 'string' || !url || url.length > 200 || url.includes('?') || url.includes('#')) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.username || u.password) return null;
  if (allowLocal && u.protocol === 'ws:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return url;
  const own = u.hostname === 'voidlog.gg' || u.hostname.endsWith('.voidlog.gg');
  return u.protocol === 'wss:' && own && (u.port === '' || u.port === '443') ? url : null;
}

function parseInfo(x: unknown, allowLocal: boolean): Info | null {
  const r = record(x);
  const url = r?.v === 1 ? liveAddress(r.url, allowLocal) : null;
  if (!r || !url || typeof r.ticket !== 'string' || !r.ticket || r.ticket.length > 2048) return null;
  const lasts = typeof r.lasts === 'number' && r.lasts >= 30 && r.lasts <= 3600 ? r.lasts : 600;
  const old: Info['old'] = {};
  for (const kind of ['snapshot', 'position'] as const) {
    const rate = within(record(r.old)?.[kind], 0.1, 1);
    if (rate !== undefined) old[kind] = rate;
  }
  return { url, ticket: r.ticket, lasts, old };
}

function parseWelcome(r: Record<string, unknown>): Welcome | null {
  if (r.v !== 1) return null;
  const takes: Welcome['takes'] = {};
  for (const kind of RATED) {
    const rate = within(record(r.takes)?.[kind], 0, 10);
    if (rate) takes[kind] = rate;
  }
  return { takes, ship: r.ship === true, jump: r.jump === true, ping: typeof r.ping === 'number' && r.ping >= 5 && r.ping <= 60 ? r.ping : 10 };
}

export class LiveLink {
  /** Grows every time the connection opens or is lost. */
  generation = 0;

  #info: Info | null = null;
  /** When the ticket stops being good for opening. */
  #goodUntil = 0;
  #socket: LiveSocket | null = null;
  #welcome: Welcome | null = null;
  #openedAt = 0;
  #quietUntil = 0;
  #attempt = 0;
  #refusedTickets = 0;
  /** Which of the timers and answers still count: grows whenever the plan changes. */
  #plan = 0;
  #cancel: (() => void) | null = null;
  #cancelDead: (() => void) | null = null;
  readonly #sent = new Map<string, number>();
  readonly #refusals = new Map<string, (error: string) => void>();
  /** Kinds the service said it does not know: main connection until the next welcome. */
  readonly #unknown = new Set<string>();

  constructor(private readonly d: LiveLinkDeps) {}

  /** What the server said: at sign-in, or later with the event `live`. */
  use(live: unknown, fromEvent = false): void {
    const info = parseInfo(live, this.d.allowLocal);
    if (!info) {
      if (this.#info) this.#off();
      return;
    }
    const before = this.#info;
    this.#info = info;
    this.#goodUntil = this.d.now() + info.lasts * 1000;
    if (fromEvent && before?.url === info.url && this.#welcome) return;
    if (!before || before.url !== info.url) this.#quietUntil = this.d.now() + QUIET_MS;
    this.#drop(1000);
    this.#attempt = 0;
    this.#refusedTickets = 0;
    this.#openIn(this.d.random() * (fromEvent ? 5000 : 1000));
  }

  /** Signed out, offline, stopping or the main connection gone: nothing of it is kept. */
  close(): void {
    this.#plan++;
    this.#clear();
    this.#drop(1000);
    this.#info = null;
    this.#quietUntil = 0;
    this.#sent.clear();
  }

  /** Which way this kind goes now. */
  way(kind: LiveKind): 'live' | 'main' | 'wait' {
    if (!this.#info) return 'main';
    const welcome = this.#welcome;
    if (!welcome) return this.d.now() < this.#quietUntil ? 'wait' : 'main';
    if (this.#unknown.has(kind)) return 'main';
    if (kind === 'motion' || kind === 'now') return 'live';
    return welcome.takes[kind] ? 'live' : 'main';
  }

  /** True when a value going over the main connection in the live one's place is too early for its pace. */
  held(kind: LiveKind): boolean {
    if (!this.#info || this.#welcome || (kind !== 'snapshot' && kind !== 'position')) return false;
    return !this.#paced(`main ${kind}`, this.#info.old[kind]);
  }

  /** Sent now or not at all: false = not now, try again with the newest. */
  send(kind: LiveKind, body: object, onRefused?: (error: string) => void): boolean {
    const socket = this.#socket, welcome = this.#welcome;
    if (!socket || !welcome || socket.readyState !== OPEN || this.#unknown.has(kind)) return false;
    // a position that ends always goes, at once
    const ending = kind === 'position' && (body as { position?: unknown }).position === null;
    if (!ending) {
      const rate = welcome.takes[kind === 'now' ? 'motion' : kind];
      if (!rate) return false;
      if (socket.bufferedAmount > (kind === 'motion' ? 0 : SLOW_BYTES)) return false;
      if (!this.#paced(kind, rate)) return false;
    }
    if (onRefused) this.#refusals.set(kind, onRefused);
    socket.send(JSON.stringify(body));
    return true;
  }

  /** Movements a second the live connection takes now; 0 = none. */
  perSecond(): number {
    return this.#welcome?.takes.motion ?? 0;
  }

  takes(): { ship: boolean; jump: boolean } {
    const on = this.perSecond() > 0;
    return { ship: on && this.#welcome!.ship, jump: on && this.#welcome!.jump };
  }

  #paced(key: string, rate: number | undefined): boolean {
    if (!rate) return true;
    const now = this.d.now(), last = this.#sent.get(key);
    if (last !== undefined && now - last < 1000 / rate - PACE_SLACK_MS) return false;
    this.#sent.set(key, now);
    return true;
  }

  #after(ms: number, fn: () => void): () => void {
    if (this.d.after) return this.d.after(ms, fn);
    const timer = setTimeout(fn, ms);
    (timer as { unref?(): void }).unref?.();
    return () => clearTimeout(timer);
  }

  #clear(): void {
    this.#cancel?.();
    this.#cancel = null;
  }

  /** The one thing waited for next (an attempt, or the welcome). */
  #then(ms: number, fn: () => void): void {
    this.#clear();
    const plan = this.#plan;
    this.#cancel = this.#after(ms, () => {
      if (plan === this.#plan) fn();
    });
  }

  #drop(code: number | null): void {
    this.#plan++;
    this.#cancelDead?.();
    this.#cancelDead = null;
    const socket = this.#socket;
    this.#socket = null;
    if (this.#welcome) {
      this.#welcome = null;
      this.generation++;
      this.#quietUntil = this.d.now() + QUIET_MS;
      if (this.d.now() - this.#openedAt >= STEADY_MS) this.#attempt = 0;
    }
    this.#refusals.clear();
    this.#unknown.clear();
    if (!socket) return;
    if (code === null) socket.terminate();
    else socket.close(code);
  }

  #off(): void {
    this.close();
    this.d.log('live connection off');
  }

  #openIn(ms: number): void {
    this.#then(ms, () => void this.#open());
  }

  /** The next attempt, further up the list each time. */
  #again(): void {
    const [from, to] = LADDER[Math.min(this.#attempt, LADDER.length - 1)];
    this.#attempt++;
    const seconds = from + this.d.random() * (to - from);
    this.d.log(`live connection: next attempt in ${Math.round(seconds)} s`);
    this.#openIn(seconds * 1000);
  }

  async #open(): Promise<void> {
    let info = this.#info;
    if (!info) return;
    if (this.#goodUntil - this.d.now() < TICKET_SPARE_MS) {
      const plan = this.#plan;
      let answer: unknown;
      try { answer = await this.d.ask(); } catch { answer = undefined; }
      if (plan !== this.#plan) return;
      if (answer === null) return this.#off();
      if (answer === undefined) return this.#again();
      info = parseInfo(answer, this.d.allowLocal);
      if (!info) return this.#off();
      this.#info = info;
      this.#goodUntil = this.d.now() + info.lasts * 1000;
    }
    this.#drop(1000);
    const ticket = info.ticket;
    let socket: LiveSocket;
    try { socket = this.d.open(info.url, SOCKET_OPTIONS); } catch { return this.#again(); }
    this.#socket = socket;
    const mine = (fn: (...args: any[]) => void) => (...args: any[]) => {
      if (socket === this.#socket) fn(...args);
    };
    socket.on('open', mine(() => {
      socket.send(JSON.stringify({ kind: 'hello', v: 1, ticket, app: this.d.version }));
      this.#then(WELCOME_MS, () => this.#lost(socket, 'no welcome'));
    }));
    socket.on('message', mine((data: unknown, binary?: boolean) => {
      this.#alive(socket);
      if (!binary) this.#message(String(data));
    }));
    socket.on('ping', mine(() => this.#alive(socket)));
    // the reason may name the address: the close that follows is enough
    socket.on('error', () => {});
    socket.on('close', mine((code: number) => this.#closed(socket, code)));
  }

  #alive(socket: LiveSocket): void {
    if (!this.#welcome) return;
    this.#cancelDead?.();
    this.#cancelDead = this.#after(this.#welcome.ping * 2500, () => {
      if (socket === this.#socket) this.#lost(socket, 'silent');
    });
  }

  #lost(socket: LiveSocket, why: string): void {
    if (socket !== this.#socket) return;
    this.d.log(`live connection lost (${why})`);
    this.#drop(null);
    this.#again();
  }

  #closed(socket: LiveSocket, code: number): void {
    if (code === 4003) {
      // ended by the server: as if none had been named, until the next sign-in or `live`
      this.d.log('live connection lost (4003)');
      this.#socket = null;
      this.#drop(1000);
      this.close();
      return;
    }
    if (code !== 4001) return this.#lost(socket, String(code));
    this.d.log('live connection lost (4001)');
    this.#drop(null);
    this.#goodUntil = 0;
    if (++this.#refusedTickets === 1) return this.#openIn(this.d.random() * 2000);
    this.#attempt = Math.max(this.#attempt, AFTER_SECOND_REFUSAL);
    this.#again();
  }

  /** From the service only `welcome`, `no` and `bye` are taken. */
  #message(text: string): void {
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { return; }
    const m = record(parsed);
    if (!m) return;
    if (m.kind === 'welcome') {
      const welcome = parseWelcome(m);
      if (!welcome) return;
      const first = !this.#welcome;
      this.#welcome = welcome;
      this.#unknown.clear();
      if (first) {
        this.#clear();
        this.#openedAt = this.d.now();
        this.#refusedTickets = 0;
        this.generation++;
        this.d.log('live connection open');
      }
      this.#alive(this.#socket!);
    } else if (!this.#welcome) {
      return;
    } else if (m.kind === 'no' && typeof m.of === 'string' && typeof m.error === 'string') {
      if (m.error === 'unknown kind') this.#unknown.add(m.of);
      else this.#refusals.get(m.of)?.(m.error.slice(0, 64));
    } else if (m.kind === 'bye') {
      const from = within(m.from, 1, 600) ?? 1;
      const to = Math.max(from, within(m.to, 1, 600) ?? from);
      this.d.log('live connection closed by the server');
      this.#drop(1000);
      this.#openIn((from + this.d.random() * (to - from)) * 1000);
    }
  }
}
