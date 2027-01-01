/**
 * The player's kit, live: follows the current Game.log, feeds it to KitReader and tells whoever listens when the
 * gear changes. Everything stays on this PC.
 *
 * It reads the file itself, on a short timer. The log watcher waits for the file to stop growing, and the game can
 * write without a pause for seconds, so a figure fed from it would lag.
 */
import fs from 'node:fs/promises';
import { InjuryReader, type Injuries } from '../../shared/telemetry/injuries';
import { KitReader, kitView, type KitView } from '../../shared/telemetry/kit';

/** What the page is given: the gear, and the injuries the game reported lately. */
export type LiveKit = KitView & { injuries: Injuries };

/** One look at the file: a change reaches the page within about this. */
const POLL_MS = 500;
const PIECE = 4 * 1024 * 1024;
const HEAD = 96; // the first line carries the time the log was started

export class KitStore {
  private readonly reader = new KitReader();
  private readonly hurt: InjuryReader;
  private path = '';
  private followed = '';
  private offset = 0;
  private written = 0;
  private head = Buffer.alloc(0);
  /** The start of a line whose end has not been written yet. */
  private rest = Buffer.alloc(0);
  private timer: NodeJS.Timeout | null = null;
  private chain: Promise<void> = Promise.resolve();
  /** Counts follow() and stop(): a read that began before either of them must add nothing after it. */
  private run = 0;
  private current: LiveKit;
  private sent: string;
  private readonly listeners = new Set<(kit: LiveKit) => void>();

  constructor(private readonly nameOf: (cls: string) => string, private readonly pollMs = POLL_MS, private readonly note: (line: string) => void = () => {}, now: () => number = Date.now) {
    this.hurt = new InjuryReader(now);
    this.current = this.view();
    this.sent = JSON.stringify(this.current);
  }

  /** The Game.log followed last, also after stop(); '' = none yet. */
  get logPath(): string {
    return this.followed;
  }

  /** When the log was last written, as of the latest look; 0 = none. */
  get seenAt(): number {
    return this.written;
  }

  get kit(): LiveKit {
    return this.current;
  }

  /** The player's own maximum health, from each telemetry report that has it (shared/telemetry/injuries.ts). */
  health(max: number): void {
    const was = this.hurt.hurt;
    if (this.hurt.health(max) || was !== this.hurt.hurt) this.publish();
    this.tell();
  }

  private tell(): void {
    const line = this.hurt.unexplained();
    if (line && this.path) this.note(line); // without a log being read there is nothing to miss
  }

  onChange(cb: (kit: LiveKit) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Read this Game.log from its start and keep following it. Another path is another channel: nothing carries over. */
  follow(path: string): Promise<void> {
    this.stop();
    this.path = this.followed = path;
    this.timer = setInterval(() => void this.poll(), this.pollMs);
    this.timer.unref?.();
    return this.poll();
  }

  /** Stop following; the kit is then not known. */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.run++;
    this.path = '';
    this.restart();
    this.publish();
  }

  poll(): Promise<void> {
    this.chain = this.chain.then(() => this.read()).catch(() => undefined); // a locked file: the next look retries
    return this.chain;
  }

  private restart(): void {
    this.offset = 0;
    this.written = 0;
    this.head = Buffer.alloc(0);
    this.rest = Buffer.alloc(0);
    this.reader.reset();
    this.hurt.reset();
  }

  private async read(): Promise<void> {
    const { path, run } = this;
    if (!path) return;
    const stale = () => run !== this.run; // asked after every await, before anything is changed
    // Most looks find nothing new: one stat, nothing opened.
    let file: fs.FileHandle;
    let size: number;
    try {
      const stat = await fs.stat(path);
      size = stat.size;
      if (!stale()) this.written = stat.mtimeMs;
      if (stale()) return;
      if (size === this.offset) return this.publish(); // an injury report may have run out
      file = await fs.open(path, 'r');
    } catch {
      if (!stale() && this.offset) { this.restart(); this.publish(); }
      return;
    }
    try {
      if (stale()) return;
      const head = Buffer.alloc(Math.min(HEAD, size));
      await file.read(head, 0, head.length, 0);
      if (stale()) return;
      // A new game start replaces the log, and the new one can already be longer than the old.
      if (size < this.offset || !head.subarray(0, this.head.length).equals(this.head)) this.restart();
      this.head = head;
      let at = this.offset;
      while (at < size) {
        const piece = Buffer.alloc(Math.min(PIECE, size - at));
        const { bytesRead } = await file.read(piece, 0, piece.length, at);
        if (stale() || !bytesRead) return;
        this.lines(piece.subarray(0, bytesRead));
        this.offset = at += bytesRead;
      }
      this.publish();
    } finally {
      await file.close();
    }
  }

  private lines(piece: Buffer): void {
    const bytes = this.rest.length ? Buffer.concat([this.rest, piece]) : piece;
    const end = bytes.lastIndexOf(10);
    this.rest = Buffer.from(bytes.subarray(end + 1));
    if (end < 0) return;
    for (const line of bytes.toString('utf8', 0, end).split('\n')) {
      const wasLost = this.reader.kit.lost;
      this.reader.line(line);
      this.hurt.line(line);
      if (!wasLost && this.reader.kit.lost) this.hurt.clear(); // the player's own body list: they died
    }
  }

  private view(): LiveKit {
    return { ...kitView(this.reader.kit, this.nameOf), injuries: this.hurt.current() };
  }

  private publish(): void {
    this.tell();
    const next = this.view();
    const text = JSON.stringify(next);
    if (text === this.sent) return;
    this.sent = text;
    this.current = next;
    for (const cb of this.listeners) cb(next);
  }
}
