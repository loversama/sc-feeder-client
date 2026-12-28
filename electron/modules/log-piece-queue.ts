/**
 * Game.log pieces on their way to the server. Each is kept until the server says it has stored it, one at a time and in
 * order, so a server update loses none: what was not acknowledged is sent again, under the same number, after signing
 * in anew. Pieces of the running game (they name a channel) go before old logs. A server without acknowledgements is
 * sent to as before. Memory is bounded: the oldest waiting piece goes first. Electron-free.
 */
export type PieceHooks = {
  /** Stored by the server (a server without acknowledgements: handed to the connection). */
  onSent?: () => void;
  /** Given up: it never gets there. */
  onDropped?: () => void;
};
export type PieceAnswer = { ok?: boolean; final?: boolean } | undefined;
export type Piece = { chunk: string; channel?: string; piece?: number };
type Waiting = PieceHooks & { chunk: string; channel?: string; piece: number; unanswered: number };

export const MAX_PIECES = 2000;
export const MAX_CHARS = 64 * 1024 * 1024;
/** Larger text is cut at line ends: the server's connection drops a message over 1 MB. */
export const MAX_PIECE_CHARS = 400_000;
/** Sent this often with the connection up and no answer all the while, a piece is given up, so it holds up nothing. */
export const MAX_UNANSWERED = 8;
const RETRY_MS = 5000;
const MOST_RETRY_MS = 60_000;
/** Between two pieces for a server that doesn't acknowledge. */
const GAP_MS = 50;

export class LogPieceQueue {
  #live: Waiting[] = [];
  #old: Waiting[] = [];
  #chars = 0;
  #busy: Waiting | null = null;
  #turn = 0;
  #refused = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #number = 0;

  constructor(
    private readonly o: {
      /** The server takes uploads now. */
      ready: () => boolean;
      /** It acknowledges stored pieces. */
      acks: () => boolean;
      /** False: not sent. `onAnswer` only for a numbered piece; undefined when none came. */
      send: (piece: Piece, onAnswer?: (answer: PieceAnswer) => void) => boolean;
      retryMs?: number;
      maxPieces?: number;
      maxChars?: number;
    },
  ) {}

  get waiting(): number {
    return this.#live.length + this.#old.length;
  }

  /** Old-log pieces not yet stored. */
  get waitingOld(): number {
    return this.#old.length;
  }

  add(chunk: string, channel?: string, hooks: PieceHooks = {}): void {
    const parts = cut(chunk);
    let dropped = false;
    const onDropped = () => {
      if (!dropped) (dropped = true), hooks.onDropped?.();
    };
    // the text counts as sent with its last part
    parts.forEach((part, i) => this.#add(part, channel, { onDropped, onSent: i === parts.length - 1 ? hooks.onSent : undefined }));
    this.pump();
  }

  #add(chunk: string, channel: string | undefined, hooks: PieceHooks): void {
    // never the same number again, also after the app restarted
    this.#number = Math.max(this.#number + 1, Date.now() * 1000);
    (channel ? this.#live : this.#old).push({ ...hooks, chunk, channel, piece: this.#number, unanswered: 0 });
    this.#chars += chunk.length;
    while (this.waiting > (this.o.maxPieces ?? MAX_PIECES) || this.#chars > (this.o.maxChars ?? MAX_CHARS)) {
      const oldest = this.#old.find((p) => p !== this.#busy) ?? this.#live.find((p) => p !== this.#busy);
      if (!oldest) break;
      this.#remove(oldest).onDropped?.();
    }
  }

  pump(): void {
    if (this.#busy || this.#timer || !this.o.ready()) return;
    const next = this.#live[0] ?? this.#old[0];
    if (!next) return;
    const { chunk, channel, piece } = next;
    if (!this.o.acks()) {
      if (!this.o.send({ chunk, channel })) return;
      this.#remove(next).onSent?.();
      if (this.waiting) this.#later(GAP_MS);
      return;
    }
    const turn = ++this.#turn;
    this.#busy = next;
    if (!this.o.send({ chunk, channel, piece }, (answer) => this.#answered(turn, answer))) this.#busy = null;
  }

  /** The connection is gone: whatever was on its way goes again. That says nothing about the piece. */
  lost(): void {
    this.#turn++;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#busy = null;
  }

  #answered(turn: number, answer: PieceAnswer): void {
    const sent = this.#busy;
    if (turn !== this.#turn || !sent) return;
    this.#busy = null;
    if (answer?.ok || answer?.final) {
      this.#refused = 0;
      this.#remove(sent);
      (answer.ok ? sent.onSent : sent.onDropped)?.();
      this.pump();
      return;
    }
    if (!answer && this.o.ready()) this.#unanswered(sent);
    this.#later(Math.min((this.o.retryMs ?? RETRY_MS) * 2 ** this.#refused++, MOST_RETRY_MS));
  }

  #unanswered(piece: Waiting): void {
    if (++piece.unanswered < MAX_UNANSWERED) return;
    this.#remove(piece).onDropped?.();
  }

  #remove(piece: Waiting): Waiting {
    for (const lane of [this.#live, this.#old]) {
      const i = lane.indexOf(piece);
      if (i >= 0) {
        lane.splice(i, 1);
        this.#chars -= piece.chunk.length;
      }
    }
    return piece;
  }

  #later(ms: number): void {
    this.#timer ??= setTimeout(() => {
      this.#timer = null;
      this.pump();
    }, ms);
  }
}

function cut(text: string): string[] {
  const parts: string[] = [];
  let from = 0;
  while (text.length - from > MAX_PIECE_CHARS) {
    const lineEnd = text.lastIndexOf('\n', from + MAX_PIECE_CHARS - 1);
    const to = lineEnd >= from ? lineEnd + 1 : from + MAX_PIECE_CHARS;
    parts.push(text.slice(from, to));
    from = to;
  }
  parts.push(text.slice(from));
  return parts;
}
