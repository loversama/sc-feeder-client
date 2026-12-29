/**
 * TEST BUILDS ONLY. Does anything in telemetry follow the camera key? Around each press of F4 in the game the frames
 * just before are compared with those a moment after, and the same at random moments without a press, as a control.
 * Written down are only field paths, their kind, and old and new for yes/no, choices and whole numbers up to 64: no
 * text, place, id or name, whatever the frame holds. The raw frames are held for a second or two and never written.
 */
import fsp from 'node:fs/promises';
import protobuf from 'protobufjs';

type Kind = 'flag' | 'choice' | 'whole' | 'number' | 'text' | 'bytes';
/** `v`: what is compared (held in memory only); `n`: what may be written, for the kinds that have one. */
type Value = { kind: Kind; v: string; n?: number };
type State = Map<string, Map<string, Value>>;
export type Change = { path: string; kind: Kind; from?: number | string; to?: number | string };

const SMALL = 64;
/** Whole numbers of ours that are really choices. */
const CHOICES = new Set(['phase', 'operator', 'stage']);
export const BEFORE_MS = 1200;
export const AFTER_FROM_MS = 800;
export const AFTER_MS = 2000;
/** Presses closer than this blur each other: neither is counted. */
const APART_MS = BEFORE_MS + AFTER_MS;

const printable = (b: Uint8Array) => b.every((c) => c >= 0x20 && c !== 0x7f);

/** The fields of one message, or null when the bytes are not one. */
function wire(buf: Uint8Array): Array<{ id: number; type: number; v: string; n: number; bytes: Uint8Array | null }> | null {
  const r = protobuf.Reader.create(buf);
  const out = [];
  try {
    while (r.pos < r.len) {
      const tag = r.uint32();
      const id = tag >>> 3, type = tag & 7;
      if (!id || id > 10_000) return null;
      let v = '', n = 0, bytes: Uint8Array | null = null;
      if (type === 0) {
        v = String(r.uint64());
        n = Number(v.startsWith('-') ? Infinity : v);
        // protobufjs hands a Long back when it has the long package
        if (!Number.isFinite(n)) n = Infinity;
      } else if (type === 1 || type === 5) {
        const size = type === 1 ? 8 : 4;
        if (r.pos + size > r.len) return null;
        v = Buffer.from(r.buf.subarray(r.pos, r.pos + size)).toString('hex');
        r.pos += size;
      } else if (type === 2) {
        const size = r.uint32();
        if (r.pos + size > r.len) return null;
        bytes = r.buf.subarray(r.pos, r.pos + size);
        r.pos += size;
      } else return null;
      out.push({ id, type, v, n, bytes });
    }
  } catch {
    return null;
  }
  return out;
}

function walk(buf: Uint8Array, types: protobuf.Type[], path: string, into: State, depth = 0): void {
  const fields = wire(buf);
  if (!fields || depth > 8) return;
  const here = new Map<string, Value>();
  into.set(path, here);
  const count = new Map<number, number>();
  for (const f of fields) {
    const nth = count.get(f.id) ?? 0;
    count.set(f.id, nth + 1);
    const known = types.map((t) => t.fieldsById[f.id]).filter(Boolean).map((k) => k.resolve());
    const name = (known[0]?.name ?? `#${f.id}`) + (nth ? `[${nth}]` : '');
    const inner = path ? `${path}.${name}` : name;
    const messages = known.map((k) => k.resolvedType).filter((t): t is protobuf.Type => t instanceof protobuf.Type);
    if (messages.length && f.bytes) walk(f.bytes, messages, inner, into, depth + 1);
    else if (known.length) {
      // of what we know only yes/no and choices; numbers and texts are none of the probe's business
      const k = known[0];
      const kind: Kind | null = k.type === 'bool' ? 'flag' : k.resolvedType instanceof protobuf.Enum || CHOICES.has(k.name) ? 'choice' : null;
      if (kind && f.type === 0) here.set(name, { kind, v: f.v, n: f.n });
    } else if (f.type === 0) here.set(name, f.n <= SMALL ? { kind: 'whole', v: f.v, n: f.n } : { kind: 'whole', v: f.v });
    else if (f.type !== 2) here.set(name, { kind: 'number', v: f.v });
    else if (printable(f.bytes!)) here.set(name, { kind: 'text', v: Buffer.from(f.bytes!).toString('base64') });
    else if (wire(f.bytes!)) walk(f.bytes!, [], inner, into, depth + 1);
    else here.set(name, { kind: 'bytes', v: Buffer.from(f.bytes!).toString('base64') });
  }
}

/** What differs between two stretches of frames; each message as it last was in its stretch. */
export function compare(before: Uint8Array[], after: Uint8Array[], types: protobuf.Type[]): Change[] {
  const read = (frames: Uint8Array[]) => {
    const state: State = new Map();
    for (const f of frames) walk(f, types, '', state);
    return state;
  };
  const a = read(before), b = read(after);
  const out: Change[] = [];
  for (const [path, was] of a) {
    const is = b.get(path);
    if (!is) continue; // not sent in this stretch says nothing
    for (const name of new Set([...was.keys(), ...is.keys()])) {
      const x = was.get(name), y = is.get(name);
      if (x && y && x.v === y.v) continue;
      const kind = (x ?? y)!.kind;
      const shown = kind === 'flag' || kind === 'choice' || kind === 'whole';
      // the game leaves a no and a zero out
      const say = (s: Value | undefined) => (s ? (s.n ?? '>64') : 0);
      out.push({ path: path ? `${path}.${name}` : name, kind, ...(shown ? { from: say(x), to: say(y) } : {}) });
    }
  }
  return out;
}

type Row = { kind: Kind; presses: number; controls: number; seen: string[] };
type Moment = { press: boolean; at: number; before: Uint8Array[]; after: Uint8Array[] };

export class CameraProbe {
  #ring: Array<{ at: number; raw: Uint8Array }> = [];
  #open: Moment | null = null;
  #controls: number[] = [];
  #lastPress = -Infinity;
  #report = { presses: 0, controls: 0, fields: {} as Record<string, Row>, each: [] as Array<{ press: number; changed: string[] }> };

  constructor(private readonly types: protobuf.Type[], private readonly write: (json: string) => void, private readonly random: () => number = Math.random) {}

  /** The camera key went down with the game in front. */
  press(now: number): void {
    const blurred = now - this.#lastPress < APART_MS;
    this.#lastPress = now;
    this.#controls = this.#controls.filter((t) => t > now + APART_MS);
    this.#open = blurred ? null : { press: true, at: now, before: this.#ring.filter((f) => f.at >= now - BEFORE_MS).map((f) => f.raw), after: [] };
    if (!blurred && this.#report.controls < 40) this.#controls = [0, 1].map((i) => now + 5000 + i * 5000 + Math.floor(this.random() * 2000));
  }

  /** One raw frame of the game's stream. */
  frame(raw: Uint8Array, now: number): void {
    const m = this.#open;
    if (m) {
      if (now >= m.at + AFTER_FROM_MS && now <= m.at + AFTER_MS) m.after.push(raw);
      else if (now > m.at + AFTER_MS) this.#close();
    }
    if (!this.#open && this.#controls.length && now >= this.#controls[0]) {
      this.#controls.shift();
      this.#open = { press: false, at: now, before: this.#ring.map((f) => f.raw), after: [] };
    }
    this.#ring.push({ at: now, raw });
    while (this.#ring[0].at < now - BEFORE_MS) this.#ring.shift();
  }

  #close(): void {
    const m = this.#open!;
    this.#open = null;
    if (!m.before.length || !m.after.length) return;
    const r = this.#report;
    const changes = compare(m.before, m.after, this.types);
    if (m.press) r.presses++;
    else r.controls++;
    for (const c of changes) {
      if (!r.fields[c.path] && Object.keys(r.fields).length >= 500) continue;
      const row = (r.fields[c.path] ??= { kind: c.kind, presses: 0, controls: 0, seen: [] });
      row[m.press ? 'presses' : 'controls']++;
      if (m.press && c.from !== undefined && row.seen.length < 30) row.seen.push(`${c.from}>${c.to}`);
    }
    if (m.press && r.each.length < 60) r.each.push({ press: r.presses, changed: changes.map((c) => c.path) });
    // what follows the key stands at the top
    const fields = Object.fromEntries(Object.entries(r.fields).sort(([, x], [, y]) => y.presses / (r.presses || 1) - y.controls / (r.controls || 1) - (x.presses / (r.presses || 1) - x.controls / (r.controls || 1))));
    this.write(JSON.stringify({ presses: r.presses, controls: r.controls, fields, each: r.each }, null, 1));
  }
}

const VK_F4 = 0x73;

export type ProbeDeps = {
  /** where the report goes */
  file: string;
  types: protobuf.Type[];
  /** the service's raw frames */
  service: { onRaw: ((raw: Uint8Array, now: number) => void) | null };
  keys: { down(vk: number): boolean } | null;
  gameInFront(): boolean;
  every?: (fn: () => void, ms: number) => unknown;
};

/** Nothing at all in a released build (the recorder's own switch for test builds), or where keys cannot be read. */
export function startCameraProbe(testBuild: boolean, d: ProbeDeps): CameraProbe | null {
  if (!testBuild || !d.keys) return null;
  const probe = new CameraProbe(d.types, (json) => void fsp.writeFile(d.file, json).catch(() => {}));
  d.service.onRaw = (raw, now) => probe.frame(raw, now);
  let held = false;
  (d.every ?? ((fn, ms) => setInterval(fn, ms).unref()))(() => {
    const down = d.keys!.down(VK_F4);
    if (down && !held && d.gameInFront()) probe.press(Date.now());
    held = down;
  }, 50);
  return probe;
}
