/**
 * Who is in the party, as far as the player's OWN Game.log says. Pure; fed line by line.
 * The names stay on this PC: nothing from here is ever sent anywhere or written to our log file.
 * Line shapes as the server reads them for the in-game party.
 */
export type PartyEvent = { id: number; kind: 'joined' | 'left'; name: string; at: number };
export type LogParty = {
  /** Other members the log names (never the player). */
  names: string[];
  /** Lower-cased names the log says have left, until they are named again. */
  left: string[];
  /** How many other members the game marks (party markers); may be more than it names. */
  marked: number;
  /** "X joined" / "X left" lines of this party, oldest first. */
  events: PartyEvent[];
  /** When the player created this party (ms); absent otherwise, and once a member has left it. */
  created?: number;
};

export const EMPTY_LOG_PARTY: LogParty = { names: [], left: [], marked: 0, events: [] };

const TS = /^<(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)>/;
const NOTICE = /<SHUDEvent_OnNotification> Added notification "(.*)$/;
const NOTICE_END = /^(.*?):?\s*" \[\d+\] to queue/;
const MARKER = /<CPartyMarkerComponent RWES> Streamed in party marker id \d+\. TrackedEntityId: (\d+)/;
const SELF_ID = /<SubscribeToPlayerSocial> Subscribing to player (\d+) social topics/;
const LOGIN = /<AccountLoginCharacterStatus_Character>.*?\bname (\S+) -/;
/** A member's marker and the line naming them are written within this of each other. */
const PAIR_MS = 1500;
/**
 * Whose invite a "You have joined party" took, as the server decides it (inviters() in game-party.ts): exactly one
 * inviter within INVITE_MS, or when there was none, exactly one within LATE_INVITE_MS (accepted late). A used invite
 * is spent; an old one from before a party the player left does not count.
 */
const INVITE_MS = 120_000;
const LATE_INVITE_MS = 15 * 60_000;
/** Markers written just before "You have joined party" belong to the new party. */
const EARLY_MS = 5000;
const MAX_MEMBERS = 100;

export function createLogParty() {
  let self = '';
  let selfId = '';
  const names = new Map<string, string>();
  const left = new Set<string>();
  /** marker entity id -> when it first appeared */
  const markers = new Map<string, number>();
  /** lower-cased name -> the marker written with their "has joined" line */
  const paired = new Map<string, string>();
  let invites: Array<{ name: string; at: number }> = [];
  let events: PartyEvent[] = [];
  let joinedAt = -Infinity;
  let createdAt: number | null = null;
  /** When the player left the last party, until they are in one again. */
  let leftAt: number | null = null;
  let seq = 0;
  let open: { at: number; text: string; lines: number } | null = null;
  let version = 0;

  const clear = () => {
    createdAt = null;
    names.clear();
    left.clear();
    paired.clear();
    markers.clear();
  };
  const add = (name: string): boolean => {
    const k = name.toLowerCase();
    if (!k || k === self || names.size >= MAX_MEMBERS) return false;
    left.delete(k);
    if (names.has(k)) return false;
    names.set(k, name);
    version++;
    return true;
  };
  const event = (kind: PartyEvent['kind'], name: string, at: number) => {
    events = [...events, { id: ++seq, kind, name, at }].slice(-20);
    version++;
  };

  function begin(at: number, inviter: string | null): void {
    const early = [...markers].filter(([, t]) => at - t <= EARLY_MS);
    clear();
    for (const [id, t] of early) markers.set(id, t);
    events = [];
    joinedAt = at;
    leftAt = null;
    invites = invites.filter((i) => i.at > at);
    if (inviter) add(inviter);
    version++;
  }

  function memberLeft(name: string, at: number): void {
    const k = name.toLowerCase();
    if (!k || k === self) return;
    names.delete(k);
    left.add(k);
    createdAt = null;
    // Their marker must not stay behind as "1 more". Which one is theirs is not always known: then any other goes,
    // which can only make the count too low, never too high.
    const theirs = paired.get(k) ?? [...markers.keys()].filter((id) => ![...paired.values()].includes(id)).pop();
    if (theirs) markers.delete(theirs);
    paired.delete(k);
    event('left', name, at);
  }

  function notice(text: string, at: number): void {
    let m: RegExpMatchArray | null;
    if (/^You have joined\n\s*party\b/.test(text)) {
      const before = invites.filter((i) => i.at <= at);
      const fresh = before.filter((i) => at - i.at <= INVITE_MS);
      // the game writes leaving and joining in the same moment
      const since = leftAt !== null && at - leftAt > 1000 ? leftAt : 0;
      const taken = fresh.length ? fresh : before.filter((i) => at - i.at <= LATE_INVITE_MS && i.at >= since);
      const from = new Map(taken.map((i) => [i.name.toLowerCase(), i.name]));
      // exactly one person invited: the log names whom was joined; two different ones: nobody knows
      return begin(at, from.size === 1 ? [...from.values()][0] : null);
    }
    if (/^You have created\nparty/.test(text)) {
      begin(at, null);
      createdAt = at;
      return;
    }
    if (/^You have (?:left|been kicked from) the party\b/.test(text)) {
      clear();
      events = [];
      leftAt = at;
      version++;
      return;
    }
    if (/^Party Disbanded/.test(text)) {
      clear();
      events = []; // the party is over: nobody's row is kept
      leftAt = at;
      version++;
      return;
    }
    if ((m = text.match(/^([^\n]+)\nParty Invite Received/))) {
      invites = [...invites.filter((i) => at - i.at <= LATE_INVITE_MS), { name: m[1].trim(), at }].slice(-20);
      return;
    }
    if ((m = text.match(/\n([^\n]+?) has left the party\./))) return memberLeft(m[1].trim(), at);
    if ((m = text.match(/^New Member Joined\n([^\n]+?) has joined the party\./))) {
      const name = m[1].trim();
      if (!add(name)) return;
      const near = [...markers].filter(([, t]) => Math.abs(t - at) <= PAIR_MS);
      if (near.length === 1) paired.set(name.toLowerCase(), near[0][0]);
      if (at - joinedAt > EARLY_MS) event('joined', name, at);
      return;
    }
    // Already members: one came online, or leads the party now.
    if ((m = text.match(/^(?:Party\n([^\n]+?) connected|New Party Leader\n([^\n]+?) is now party leader)\./))) add((m[1] ?? m[2]).trim());
  }

  return {
    /** A new or replaced Game.log. */
    reset(): void {
      clear();
      invites = [];
      events = [];
      open = null;
      self = '';
      selfId = '';
      joinedAt = -Infinity;
      leftAt = null;
      version++;
    },
    line(line: string): void {
      const ts = line.match(TS)?.[1];
      if (open) {
        const pending = open;
        open = null;
        const body = ts ? line.slice(line.indexOf('>') + 1).replace(/^\s/, '') : line;
        const end = body.match(NOTICE_END);
        if (end) return notice(`${pending.text}\n${end[1]}`, pending.at);
        if (ts && !/^\[|^<|^\s*"/.test(body) && pending.lines < 5) {
          open = { at: pending.at, text: `${pending.text}\n${body}`, lines: pending.lines + 1 };
          return;
        }
      }
      if (!ts) return;
      let m: RegExpMatchArray | null;
      if (line.includes('Added notification "')) {
        if (!(m = line.match(NOTICE))) return;
        const end = m[1].match(NOTICE_END);
        if (end) notice(end[1], Date.parse(ts));
        else open = { at: Date.parse(ts), text: m[1], lines: 1 };
      } else if (line.includes('<CPartyMarkerComponent') && (m = line.match(MARKER))) {
        if (m[1] !== selfId && !markers.has(m[1]) && markers.size < MAX_MEMBERS) {
          markers.set(m[1], Date.parse(ts));
          version++;
        }
      } else if (line.includes('<SubscribeToPlayerSocial>') && (m = line.match(SELF_ID))) {
        selfId = m[1];
        if (markers.delete(selfId)) version++;
      } else if (line.includes('<AccountLoginCharacterStatus_Character>') && (m = line.match(LOGIN))) {
        self = m[1].toLowerCase();
        if (names.delete(self)) version++;
      }
    },
    /** Changes whenever `state()` would differ. */
    version: () => version,
    state: (): LogParty => ({ names: [...names.values()], left: [...left], marked: markers.size, events, ...(createdAt === null ? {} : { created: createdAt }) }),
  };
}
