/**
 * The local link for VOIDLOG displays on this PC (protocol: shared/display/protocol.ts).
 *
 * Who gets in:
 *  - the port listens on this PC's own addresses only, and only while a display is paired or the player is adding one;
 *  - `Host` must be this PC (a website that points its own name here is refused), and a page from the web is refused by
 *    its `Origin`. A widget says "null" or "file://", but a hidden frame on any website says "null" too, so that
 *    alone opens nothing:
 *  - without a key a display gets a four-digit number and nothing else, only while Settings is adding displays, and the
 *    player allows it there. No window ever opens because something connected.
 *  - a paired display only reads. Setting the route or a marker needs a switch of its own in Settings, off for every new
 *    display, looked up again for every message. So does the admin map list, which is there for an admin's account only
 *    (everyone.ts).
 * Another program running as the same Windows user could read this app's files anyway; this does not protect against it.
 *
 * No Electron import: tested with real sockets in test/display.
 */
import { randomInt } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { ACTS, ACT_TEXT_MAX, ASKS, DISPLAY_PATH, DISPLAY_PORT, isGated, isSee, readMessage, SEES, TEXT_MAX, type DisplayState, type OwnFrame, type ToDisplay } from '../../../shared/display/protocol';
import type { Socket } from 'node:net';
import type { DisplayActs } from './acts';
import type { Answer, DisplayAnswers } from './answers';
import type { DisplayEveryone } from './everyone';
import type { DisplayStore, Permission } from './store';

export type LinkDeps = {
  store: DisplayStore;
  answers: Pick<DisplayAnswers, 'ask'>;
  /** Without it no display can do anything. */
  acts?: Pick<DisplayActs, 'read' | 'act'>;
  /** The admin map list; without it nobody gets it. */
  everyone?: Pick<DisplayEveryone, 'account' | 'admin' | 'look' | 'read'>;
  /** Whole state of the player's own telemetry. */
  whole: () => OwnFrame | null;
  /** Follow it: called with true while a display shows something. Frames come in through `push`. */
  follow: (on: boolean) => void;
  appVersion: string;
  changed?: () => void;
  warn?: (m: string) => void;
  port?: number;
  pairMs?: number;
};

export const MAX_WAITING = 6;
export const MAX_LINKS = 24;
/** Without a key, counted apart: they never take a paired display's place. */
export const MAX_STRANGERS = 24;
const HELLO_MS = 5000;
export const PAIR_MS = 5 * 60_000;
/** A figure is about twenty files. */
const MESSAGES_PER_10S = 120;
/** More than this unsent: the display is behind and gets the newest state later instead of a queue. */
const BEHIND_BYTES = 256 * 1024;
/** Files that a display does not take in are not piled up here: 503, and it asks again. */
export const UNSENT_MAX = 16 * 1024 * 1024;
export const MAX_ASKS = 32;
const BEAT_MS = 20_000;
const CLOSE_MS = 2000;
const RETRY_MS = 5000;

type Link = { ws: WebSocket; id: number; name: string; code: string; display: string | null; shown: boolean; owed: boolean; alive: boolean; count: number; since: number; asks: number; /** what it was last told it may see */ sees: string; /** its Origin is "null", as a hidden frame of any website says too */ vague: boolean; hello: NodeJS.Timeout | null };

const ORIGINS = new Set([undefined, 'null', 'file://']);
/** Only a page of this PC's own, asking for this PC by its own name. */
export function mayConnect(req: Pick<IncomingMessage, 'headers' | 'url'>, port: number): boolean {
  const { host, origin } = req.headers;
  return req.url === DISPLAY_PATH && [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`].includes(String(host).toLowerCase()) && ORIGINS.has(origin);
}

export class DisplayLink {
  #d: LinkDeps;
  #on = false;
  #servers: Server[] = [];
  #sockets = new Set<Socket>();
  #wss: WebSocketServer | null = null;
  #links = new Set<Link>();
  #next = 1;
  #pairUntil: NodeJS.Timeout | null = null;
  #beat: NodeJS.Timeout | null = null;
  #problem = '';
  /** What could not be written, each until it is: by display, '' for a new one. */
  #unsaved = new Map<string, string>();
  /** Permissions taken away that the file does not know of yet, by display and permission. */
  #unwritten = new Map<string, { id: string; what: Permission }>();
  #again: NodeJS.Timeout | null = null;
  #opening: Promise<void> = Promise.resolve();
  #following = false;

  constructor(d: LinkDeps) {
    this.#d = d;
  }

  get port(): number {
    return this.#d.port ?? DISPLAY_PORT;
  }
  get listening(): boolean {
    return this.#servers.length > 0;
  }

  setOn(on: boolean): Promise<void> {
    this.#on = on;
    this.#unsaved.delete('');
    if (!on) this.#endPairing();
    if (!on && this.#unwritten.size) this.#writeRevoked(); // the app may be closing
    return this.#sync();
  }
  stop(): Promise<void> {
    return this.setOn(false);
  }

  state(): DisplayState {
    const links = [...this.#links];
    return {
      on: this.#on, problem: this.#problem || ([...this.#unsaved.values()][0] ?? ''), pairing: !!this.#pairUntil, admin: this.#d.everyone?.admin === true,
      waiting: links.filter((l) => l.code).map(({ id, name, code }) => ({ id, name, code })),
      displays: this.#d.store.list.map(({ id, name, addedAt, acts }) => ({ id, name, addedAt, acts: acts === true, everyone: this.#everyoneOn(id), connected: links.some((l) => l.display === id) })),
    };
  }

  /** The player opens or ends "Add a display". It ends by itself after a while. */
  async pair(on: boolean): Promise<void> {
    this.#unsaved.delete('');
    if (!on || !this.#on) {
      this.#endPairing();
    } else {
      if (this.#pairUntil) clearTimeout(this.#pairUntil);
      this.#pairUntil = setTimeout(() => void this.pair(false), this.#d.pairMs ?? PAIR_MS);
      this.#pairUntil.unref?.();
    }
    await this.#sync();
    this.#d.changed?.();
  }

  /** The player has compared the number and lets this one in. */
  allow(id: number): boolean {
    const l = [...this.#links].find((x) => x.id === id && x.code);
    if (!l || !this.#pairUntil) return false;
    let added: { id: string; key: string };
    try {
      added = this.#d.store.add(l.name);
      this.#written('');
    } catch (err) {
      this.#unsaved.set('', 'The display could not be saved. Try again.');
      this.#d.warn?.(`Could not save the display: ${(err as Error).message}`);
      return false;
    }
    this.#send(l, { t: 'key', key: added.key });
    this.#welcome(l, added.id);
    return true;
  }

  async remove(display: string): Promise<void> {
    // out first, whatever becomes of the file
    for (const l of [...this.#links]) if (l.display === display) this.#refuse(l, 'removed');
    try {
      this.#d.store.remove(display);
      this.#written(display);
    } catch (err) {
      this.#unsaved.set(display, 'The display could not be removed. Try again.');
      this.#d.warn?.(`Could not remove the display: ${(err as Error).message}`);
    }
    await this.#sync();
    this.#d.changed?.();
  }

  /** The player lets this display set the route and own markers, or see the admin list, or no longer. */
  setMay(display: string, what: Permission, on: boolean): void {
    if (what === 'everyone' && on && !this.#d.everyone?.admin) return;
    try {
      this.#d.store.setMay(display, what, on, this.#d.everyone?.account ?? '');
      this.#written(display);
    } catch (err) {
      this.#unsaved.set(display, 'The change could not be saved. Try again.');
      // taken away at once all the same (store.ts), and written as soon as it can be
      if (!on) this.#unwritten.set(`${what} ${display}`, { id: display, what });
      this.#retry();
      this.#d.warn?.(`Could not save what a display may do: ${(err as Error).message}`);
    }
    for (const l of this.#links) if (l.display === display) this.#tell(l);
    this.#d.changed?.();
  }

  /** Another account is signed in: what the last one switched on for its admin list is off, and stays off. Signed out, nothing is shown anyway. */
  accountChanged(): void {
    if (this.#d.everyone?.account) for (const { id, everyone } of this.#d.store.list) if (everyone && !this.#everyoneOn(id)) this.setMay(id, 'everyone', false);
    this.roleChanged();
  }
  /** Another account, or the server has said something else about its role: displays that this changes anything for are told. */
  roleChanged(): void {
    for (const l of this.#links) if (l.display && l.sees !== this.#sees(l).join()) this.#tell(l);
    this.#d.changed?.();
  }
  #tell(l: Link): void {
    this.#send(l, { t: 'may', acts: this.#acts(l), ...this.#saw(l) });
  }

  /** A save went through: `key`'s own trouble is over, and the file has every permission as it is now. */
  #written(key: string): void {
    this.#unsaved.delete(key);
    for (const { id } of this.#unwritten.values()) this.#unsaved.delete(id);
    this.#unwritten.clear();
  }
  #writeRevoked(): void {
    const [first] = this.#unwritten.values();
    try {
      if (first) this.#d.store.setMay(first.id, first.what, false);
      this.#written(first?.id ?? '');
      this.#d.changed?.();
    } catch {
      this.#retry();
    }
  }
  #retry(): void {
    if (!this.#unwritten.size || this.#again) return;
    this.#again = setTimeout(() => {
      this.#again = null;
      if (this.#unwritten.size) this.#writeRevoked();
    }, RETRY_MS);
    this.#again.unref?.();
  }

  #may(l: Link): boolean {
    return this.#on && l.ws.readyState === l.ws.OPEN && !!this.#d.acts && !!l.display && this.#d.store.list.some((d) => d.id === l.display && d.acts === true);
  }
  #acts(l: Link) {
    return this.#may(l) ? ACTS : [];
  }
  /** Switched on for this display by the account that is signed in now. */
  #everyoneOn(display: string): boolean {
    return this.#d.store.seesEveryone(display, this.#d.everyone?.account ?? null);
  }
  #wants(l: Link): boolean {
    return !!l.display && this.#everyoneOn(l.display);
  }
  #sees(l: Link) {
    return this.#on && l.ws.readyState === l.ws.OPEN && this.#d.everyone?.admin && this.#wants(l) ? SEES : [];
  }
  /** For a message: nothing at all to a display that sees nothing more, as before there was such a thing. */
  #saw(l: Link) {
    const sees = this.#sees(l);
    l.sees = sees.join();
    return sees.length ? { sees } : {};
  }

  /** A change of the player's own telemetry, for every display that is on screen. */
  push(f: OwnFrame): void {
    let text = '';
    for (const l of this.#links) {
      if (!l.display || !l.shown) continue;
      if (l.ws.bufferedAmount > BEHIND_BYTES) {
        l.owed = true;
        continue;
      }
      if (l.owed) {
        l.owed = false;
        const whole = this.#d.whole();
        if (whole) this.#send(l, whole);
      } else l.ws.send((text ||= JSON.stringify(f)));
    }
  }

  // --- the port --------------------------------------------------------------------------------------------------

  /** Open while it is needed, one change after the other. */
  #sync(): Promise<void> {
    return (this.#opening = this.#opening.then(async () => {
      const want = this.#on && (!!this.#pairUntil || this.#d.store.list.length > 0);
      if (want && !this.listening) await this.#open();
      else if (!want && this.listening) await this.#close();
      if (!want) this.#problem = '';
    }));
  }

  async #open(): Promise<void> {
    const wss = new WebSocketServer({ noServer: true, maxPayload: ACT_TEXT_MAX, perMessageDeflate: false });
    const problems: string[] = [];
    // "localhost" is either of the two, and Chromium tries both
    for (const host of ['127.0.0.1', '::1']) {
      const s = createServer((_q, r) => r.writeHead(404, { connection: 'close' }).end());
      s.headersTimeout = 5000;
      s.maxConnections = 64;
      s.on('connection', (socket) => {
        this.#sockets.add(socket);
        socket.once('close', () => this.#sockets.delete(socket));
      });
      s.on('upgrade', (req, socket, head) => {
        socket.on('error', () => undefined);
        if (!mayConnect(req, this.port)) {
          socket.once('finish', () => socket.destroy()); // also when the other end never closes its half
          return void socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        }
        wss.handleUpgrade(req, socket, head, (ws) => this.#accept(ws, req.headers.origin === 'null'));
      });
      const code = await new Promise<string>((done) => {
        s.once('error', (e: NodeJS.ErrnoException) => done(e.code ?? 'error'));
        s.listen({ host, port: this.port, exclusive: true }, () => done(''));
      });
      if (!code) {
        s.on('error', () => undefined);
        this.#servers.push(s);
      } else if (host === '127.0.0.1' || code === 'EADDRINUSE') problems.push(code); // a PC without IPv6 is fine
    }
    this.#wss = wss;
    // half of "localhost" in somebody else's hands: a display could end up with them
    if (problems.length) {
      await this.#close();
      this.#problem = problems.includes('EADDRINUSE') ? `Another program uses port ${this.port}.` : `Port ${this.port} could not be opened.`;
      this.#d.warn?.(`Display link not open: ${problems.join(', ')}`);
      return;
    }
    this.#problem = '';
    this.#beat = setInterval(() => this.#checkAlive(), BEAT_MS);
    this.#beat.unref?.();
  }

  async #close(): Promise<void> {
    if (this.#beat) clearInterval(this.#beat);
    this.#beat = null;
    for (const l of [...this.#links]) l.ws.terminate();
    const servers = this.#servers;
    this.#servers = [];
    this.#wss?.close();
    this.#wss = null;
    const closed = Promise.all(servers.map((s) => new Promise<void>((done) => s.close(() => done()))));
    for (const s of this.#sockets) s.destroy();
    let late: NodeJS.Timeout | undefined;
    await Promise.race([closed, new Promise<void>((done) => (late = setTimeout(done, CLOSE_MS)))]);
    clearTimeout(late);
  }

  // --- a display -------------------------------------------------------------------------------------------------

  /** Room for a new one without a key: the longest silent one goes, those that only say "null" first. */
  #makeRoom(): void {
    const strangers = [...this.#links].filter((l) => !l.display);
    if (strangers.length < MAX_STRANGERS) return;
    const silent = strangers.filter((l) => !l.code);
    this.#drop(silent.find((l) => l.vague) ?? silent[0] ?? strangers[0]);
  }
  #drop(l: Link): void {
    if (l.hello) clearTimeout(l.hello);
    this.#links.delete(l);
    l.ws.terminate();
  }

  #accept(ws: WebSocket, vague: boolean): void {
    this.#makeRoom();
    const l: Link = { ws, id: this.#next++, name: '', code: '', display: null, shown: false, owed: false, alive: true, count: 0, since: Date.now(), asks: 0, sees: '', vague, hello: null };
    this.#links.add(l);
    l.hello = setTimeout(() => ws.terminate(), HELLO_MS);
    ws.on('error', () => undefined);
    ws.on('pong', () => (l.alive = true));
    ws.on('message', (data, binary) => {
      const now = Date.now();
      if (now - l.since > 10_000) {
        l.since = now;
        l.count = 0;
      }
      const text = binary || ++l.count > MESSAGES_PER_10S ? '' : String(data);
      const m = text.length > (l.display ? ACT_TEXT_MAX : TEXT_MAX) ? null : readMessage(text);
      if (!m) return ws.terminate();
      if (m.t === 'hello') this.#hello(l, m.key, m.name);
      else if (!l.display) ws.terminate(); // nothing before the key
      else if (m.t === 'show') this.#show(l, m.on);
      else if (m.t === 'do') void this.#answer(l, m.id, async () => (this.#may(l) ? this.#d.acts!.act(m.what, m.value, () => this.#may(l)) : { status: 403 }));
      else void this.#answer(l, m.id, async () => {
        if (isSee(m.what)) {
          const a: Answer = this.#sees(l).length ? await this.#d.everyone!.read() : { status: 403 };
          return this.#sees(l).length ? a : { status: a.status === 401 ? 401 : 403 };
        }
        if (!isGated(m.what)) return this.#d.answers.ask(m.what, m.tag, m.who, m.file);
        const a: Answer = this.#may(l) ? await this.#d.acts!.read(m.what) : { status: 403 };
        return this.#may(l) ? a : { status: 403 };
      });
    });
    ws.on('close', () => {
      if (l.hello) clearTimeout(l.hello);
      this.#links.delete(l);
      this.#follow();
      this.#d.changed?.();
    });
  }

  #hello(l: Link, key: string, name: string): void {
    if (l.display || l.code) return l.ws.terminate();
    if (l.hello) clearTimeout(l.hello);
    l.hello = null;
    l.name = name || 'Display';
    const known = this.#d.store.find(key);
    if (known) return [...this.#links].filter((x) => x.display).length >= MAX_LINKS ? this.#refuse(l, 'busy') : this.#welcome(l, known.id);
    // a key that is not in the list any more: the display forgets it
    if (key) return this.#refuse(l, 'removed');
    if (!this.#pairUntil) return this.#refuse(l, 'pair');
    let waiting = [...this.#links].filter((x) => x.code);
    if (waiting.length >= MAX_WAITING) {
      // a hidden frame of a website cannot keep a real display out
      const out = l.vague ? undefined : waiting.find((x) => x.vague);
      if (!out) return this.#refuse(l, 'busy');
      this.#drop(out);
      waiting = waiting.filter((x) => x !== out);
    }
    do l.code = String(randomInt(1000, 10_000));
    while (waiting.some((x) => x.code === l.code));
    this.#send(l, { t: 'code', code: l.code });
    this.#d.changed?.();
  }

  #welcome(l: Link, display: string): void {
    l.code = '';
    l.display = display;
    this.#send(l, { t: 'ok', app: this.#d.appVersion, asks: ASKS, acts: this.#acts(l), ...this.#saw(l) });
    if (this.#wants(l)) void this.#d.everyone?.look();
    this.#d.changed?.();
  }

  #refuse(l: Link, why: 'pair' | 'busy' | 'removed'): void {
    l.display = null;
    l.shown = false;
    this.#send(l, { t: 'no', why });
    l.ws.close(4001, why);
    setTimeout(() => l.ws.terminate(), 1000).unref?.();
    this.#follow();
  }

  #show(l: Link, on: boolean): void {
    const before = l.shown;
    l.shown = on;
    this.#follow();
    if (on && !before) {
      const whole = this.#d.whole();
      if (whole) this.#send(l, whole);
    }
  }

  async #answer(l: Link, id: number, get: () => Promise<Answer>): Promise<void> {
    const full = () => l.ws.bufferedAmount > UNSENT_MAX;
    if (l.asks >= MAX_ASKS || full()) return this.#send(l, { t: 're', id, status: 503 });
    l.asks++;
    const a = await get().catch((): Answer => ({ status: 502 })).finally(() => l.asks--);
    if (!l.display || l.ws.readyState !== l.ws.OPEN) return; // removed meanwhile
    if (full()) return this.#send(l, { t: 're', id, status: 503 });
    if (!a.bytes) return this.#send(l, { t: 're', id, status: a.status, ...(a.body === undefined ? {} : { body: a.body }) });
    const head = Buffer.alloc(4);
    head.writeUInt32BE(id);
    l.ws.send(Buffer.concat([head, a.bytes]));
  }

  #send(l: Link, m: ToDisplay): void {
    if (l.ws.readyState === l.ws.OPEN) l.ws.send(JSON.stringify(m));
  }

  /** Nothing is collected for nobody. */
  #follow(): void {
    const want = [...this.#links].some((l) => l.display && l.shown);
    if (want === this.#following) return;
    this.#following = want;
    this.#d.follow(want);
  }

  #endPairing(): void {
    if (this.#pairUntil) clearTimeout(this.#pairUntil);
    this.#pairUntil = null;
    for (const l of [...this.#links]) if (l.code) (l.code = ''), this.#refuse(l, 'pair');
  }

  #checkAlive(): void {
    if ([...this.#links].some((l) => this.#wants(l))) void this.#d.everyone?.look();
    for (const l of this.#links) {
      if (!l.alive) l.ws.terminate();
      l.alive = false;
      l.ws.ping();
    }
  }
}
