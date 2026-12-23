/**
 * The search, without anything that draws it: the answer of GET /api/search/all, the state of a search box (debounce,
 * late answers, keyboard), and the few words both clients write. No imports and no framework on purpose: the original is
 * in the website (utils/search/), the desktop app keeps a copy (shared/search/). Change both together.
 */

// ---- the answer (format v1; change only through the lead) ----

export const SEARCH_KINDS = ['ship', 'location', 'weapon', 'ship-weapon', 'material', 'armour', 'npc', 'item', 'blueprint', 'mission', 'player', 'org', 'event'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
/** wiki = everything except people and events. */
export type SearchGroup = 'wiki' | 'people' | 'events';

export interface SearchResult {
  /** unique in one answer, for list keys only; may hold a game code: never shown */
  id: string;
  kind: SearchKind;
  group: SearchGroup;
  name: string;
  fact: string;
  picture: { url: string; fit: 'contain' | 'cover' | 'face' } | null;
  /** path on voidlog.gg */
  page: string;
  /** what to highlight in name: [start, length] */
  mark: Array<[number, number]>;
  variants?: number;
  /** events only, ISO 8601 UTC */
  at?: string;
}

export interface SearchKindTotal { kind: SearchKind; label: string; total: number; more: boolean }

export interface SearchAnswer {
  v: 1;
  q: string;
  /** only small typos matched: say so */
  similar: boolean;
  kinds: SearchKindTotal[];
  /** best first */
  results: SearchResult[];
  /** kinds whose source did not answer in time */
  missing: SearchKind[];
}

export interface SearchQuery {
  q: string;
  group?: SearchGroup;
  kind?: SearchKind;
  limit?: number;
  per?: number;
  page?: number;
  /** item | material, comma separated: the kinds the caller has pages for (utils/search/searchKinds.ts) */
  with?: string;
}

export const MIN_CHARS = 2;
export const MAX_CHARS = 60;
export const DEBOUNCE_MS = 250;
/** How long Enter waits for the answer to what is typed. */
export const ENTER_WAIT_MS = 1000;
export const PAGE_SIZE = 24;

/** The search as the server understands it. */
export const cleanQuery = (q: unknown): string => (typeof q === 'string' ? q.trim().slice(0, MAX_CHARS).trim() : '');
export const isSearchable = (q: string): boolean => cleanQuery(q).length >= MIN_CHARS;

/** Only the parameters that are set, so no "undefined" reaches the server. */
export function queryParams(query: SearchQuery): Record<string, string | number> {
  const out: Record<string, string | number> = { q: cleanQuery(query.q) };
  for (const key of ['group', 'kind', 'limit', 'per', 'page', 'with'] as const) {
    const value = query[key];
    if (value !== undefined && value !== '') out[key] = value;
  }
  return out;
}

export const isKind = (v: unknown): v is SearchKind => (SEARCH_KINDS as readonly unknown[]).includes(v);

/** A path on this site and nothing else: it is opened, in the app too. */
const isPage = (page: unknown): page is string => typeof page === 'string' && /^\/(?![/\\])/.test(page);

/**
 * The answer, or null when it is something else (an older server, an error page). Rows this client cannot draw or open
 * (a kind added later, no page) are left out.
 */
export function readAnswer(raw: unknown): SearchAnswer | null {
  const a = raw as SearchAnswer | null;
  if (!a || typeof a !== 'object' || a.v !== 1 || !Array.isArray(a.results) || !Array.isArray(a.kinds)) return null;
  return {
    v: 1,
    q: typeof a.q === 'string' ? a.q : '',
    similar: a.similar === true,
    kinds: a.kinds.filter((k) => isKind(k?.kind)),
    results: a.results.filter((r) => isKind(r?.kind) && !!r.name && isPage(r.page)),
    missing: Array.isArray(a.missing) ? a.missing.filter(isKind) : [],
  };
}

// ---- how the results are laid out ----

export interface ResultGroup extends SearchKindTotal { results: SearchResult[] }

/** By kind, in the answer's order of kinds; inside a kind best first. */
export function groupResults(answer: SearchAnswer | null, without?: SearchResult | null): ResultGroup[] {
  if (!answer) return [];
  return answer.kinds
    .map((k) => ({ ...k, results: answer.results.filter((r) => r.kind === k.kind && r !== without) }))
    .filter((g) => g.results.length > 0);
}

/** The rows of a drop-down from top to bottom: the order the arrow keys walk. */
export const orderedResults = (answer: SearchAnswer | null): SearchResult[] => groupResults(answer).flatMap((g) => g.results);

/** The one shown large on /search. An event is never it. */
export function bestMatch(answer: SearchAnswer | null): SearchResult | null {
  const first = answer?.results[0];
  return first && first.kind !== 'event' ? first : null;
}

/** A drop-down: the best match first and large, then the groups without it. Not large when only similar names matched. */
export function dropdownLayout(answer: SearchAnswer | null): { best: SearchResult | null; groups: ResultGroup[] } {
  const best = answer && !answer.similar ? bestMatch(answer) : null;
  return { best, groups: groupResults(answer, best) };
}

/** The arrow-key order of a drop-down. */
export function dropdownRows(answer: SearchAnswer | null): SearchResult[] {
  const { best, groups } = dropdownLayout(answer);
  return [...(best ? [best] : []), ...groups.flatMap((g) => g.results)];
}

/** Arrow keys. -1 is the input itself; from the last row on it goes back there. `count` includes a last "All results" row. */
export function moveSelection(selected: number, step: 1 | -1, count: number): number {
  if (count <= 0) return -1;
  return ((selected + 1 + step + (count + 1)) % (count + 1)) - 1;
}

// ---- words ----

export const KIND_ICON: Record<SearchKind, string> = {
  ship: 'lucide:rocket', location: 'lucide:map-pin', weapon: 'lucide:swords', 'ship-weapon': 'lucide:crosshair',
  material: 'lucide:gem', armour: 'lucide:shield', npc: 'lucide:bot', item: 'lucide:package', blueprint: 'lucide:scroll-text',
  mission: 'lucide:clipboard-list', player: 'lucide:user', org: 'lucide:users', event: 'lucide:activity',
};
/** One of them, for the tag over the best match. */
export const KIND_ONE: Record<SearchKind, string> = {
  ship: 'Ship', location: 'Location', weapon: 'Personal weapon', 'ship-weapon': 'Ship weapon', material: 'Material', armour: 'Armour',
  npc: 'NPC', item: 'Item', blueprint: 'Blueprint', mission: 'Mission', player: 'Player', org: 'Org', event: 'Event',
};

/** For lines about a kind that has no results, so no label came with the answer. */
export const KIND_PLURAL: Record<SearchKind, string> = {
  ship: 'Ships', location: 'Locations', weapon: 'Personal weapons', 'ship-weapon': 'Ship weapons', material: 'Materials',
  armour: 'Armour', npc: 'NPCs', item: 'Items', blueprint: 'Blueprints', mission: 'Missions', player: 'Players',
  org: 'Orgs', event: 'Events',
};

export const totalText = (k: { total: number; more: boolean }): string => `${k.total}${k.more ? '+' : ''}`;

export function variantsText(result: Pick<SearchResult, 'kind' | 'variants'>): string {
  const n = result.variants ?? 0;
  if (n < 1) return '';
  const word = result.kind === 'armour' ? 'colour' : 'skin';
  return `+${n} ${word}${n === 1 ? '' : 's'}`;
}

/** An event's time, in the reader's own time zone. */
export function eventTimeText(at: string | undefined, timeZone?: string): string {
  const d = new Date(at ?? '');
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone });
}

/** Beside an event: "12 min ago", "3 h ago" for a day, then "22 Dec", with the year when it is another one. */
export function whenText(at: string | undefined, now = Date.now(), timeZone?: string): string {
  const d = new Date(at ?? '');
  if (Number.isNaN(d.getTime())) return '';
  const minutes = Math.max(0, Math.floor((now - d.getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  const year = (t: Date) => t.toLocaleDateString('en-GB', { year: 'numeric', timeZone });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year(d) === year(new Date(now)) ? {} : { year: 'numeric' }), timeZone });
}

/** "9" or "60+": everything the search found. */
export const allTotal = (kinds: SearchKindTotal[]): string => totalText({ total: kinds.reduce((n, k) => n + k.total, 0), more: kinds.some((k) => k.more) });

/** A player's or org's two letters, for when there is no picture. */
export const initials = (name: string): string =>
  name.replace(/[^\p{L}\p{N} _]/gu, '').split(/[ _]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export function missingText(missing: SearchKind[]): string {
  const names = missing.map((k, i) => (i === 0 || k === 'npc' ? KIND_PLURAL[k] : KIND_PLURAL[k].toLowerCase()));
  if (!names.length) return '';
  const last = names.pop()!;
  return `${names.length ? `${names.join(', ')} and ${last}` : last} did not answer`;
}

/** The name in pieces, the matched letters marked. Marks outside the name or on top of each other are tolerated. */
export function nameParts(name: string, mark: Array<[number, number]> = []): Array<{ text: string; on: boolean }> {
  const parts: Array<{ text: string; on: boolean }> = [];
  let at = 0;
  for (const [start, length] of [...mark].sort((a, b) => a[0] - b[0])) {
    const from = Math.max(at, start);
    const to = Math.min(name.length, start + length);
    if (to <= from) continue;
    if (from > at) parts.push({ text: name.slice(at, from), on: false });
    parts.push({ text: name.slice(from, to), on: true });
    at = to;
  }
  if (at < name.length || !parts.length) parts.push({ text: name.slice(at), on: false });
  return parts;
}

// ---- a search box ----

/** idle = nothing typed yet (under 2 characters). */
export type SearchPhase = 'idle' | 'loading' | 'ready' | 'error' | 'offline';

export interface SearchState {
  phase: SearchPhase;
  /** the cleaned text the box is searching for */
  q: string;
  /** the last good answer; while loading it may be for an earlier text (draw it dimmed) */
  answer: SearchAnswer | null;
  /** the picked row, -1 = none. The first one is picked by itself, except when only similar names matched */
  selected: number;
}

export const emptyState = (): SearchState => ({ phase: 'idle', q: '', answer: null, selected: -1 });

/** What a box shows. "nothing found" and "no answer" are never the same. */
export type SearchView = 'hint' | 'searching' | 'results' | 'similar' | 'nothing' | 'error' | 'offline';

export function viewOf(s: SearchState): SearchView {
  if (s.phase === 'idle') return 'hint';
  if (s.phase === 'error' || s.phase === 'offline') return s.phase;
  if (s.phase === 'loading' && !s.answer?.results.length) return 'searching';
  if (!s.answer?.results.length) return 'nothing';
  return s.answer.similar ? 'similar' : 'results';
}

export interface SearchOptions {
  /** asks the server; `signal` is aborted when the answer is no longer wanted */
  fetch: (q: string, signal: AbortSignal) => Promise<unknown>;
  onChange: (state: SearchState) => void;
  delayMs?: number;
  /** end the request after this long (the app: 6000) */
  timeoutMs?: number;
  /** the arrow-key order of what is drawn; the groups one after another unless said otherwise */
  rows?: (answer: SearchAnswer | null) => SearchResult[];
  /** the app says "You are offline" at once */
  isOnline?: () => boolean;
}

export interface SearchBox {
  state: () => SearchState;
  /** every change of the input */
  type: (text: string) => void;
  /** "Try again" */
  retry: () => void;
  move: (step: 1 | -1, count?: number) => void;
  select: (index: number) => void;
  /** the picked row; never one of an older text */
  picked: () => SearchResult | null;
  /**
   * Enter: the row to open, or null = show all results. While the answer to the typed text is still on its way it is
   * waited for (1 s at most) and its first row is the one. Undefined when typing went on meanwhile: do nothing.
   */
  enter: () => Promise<SearchResult | null | undefined>;
  clear: () => void;
  /** when the box leaves the screen */
  stop: () => void;
}

export function createSearch(options: SearchOptions): SearchBox {
  let state = emptyState();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: AbortController | null = null;
  // only the newest request may change anything
  let latest = 0;
  // an Enter that came before the answer
  let waiting: ((row: SearchResult | null | undefined) => void) | null = null;
  const rowsOf = options.rows ?? orderedResults;
  const picked = () => (state.phase === 'ready' ? rowsOf(state.answer)[state.selected] ?? null : null);
  const release = (row: SearchResult | null | undefined) => {
    const done = waiting;
    waiting = null;
    done?.(row);
  };

  const set = (patch: Partial<SearchState>) => {
    state = { ...state, ...patch };
    options.onChange(state);
  };
  const cancel = () => {
    clearTimeout(timer);
    running?.abort();
    running = null;
    latest += 1;
    release(undefined);
  };

  function fail(): void {
    set({ phase: 'error', answer: null, selected: -1 });
    release(null);
  }

  async function ask(q: string): Promise<void> {
    const mine = ++latest;
    const controller = (running = new AbortController());
    let limit: ReturnType<typeof setTimeout> | undefined;
    try {
      const request = options.fetch(q, controller.signal);
      const raw = await (options.timeoutMs
        ? Promise.race([request, new Promise((_, reject) => { limit = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, options.timeoutMs); })])
        : request);
      if (mine !== latest) return;
      const answer = readAnswer(raw);
      if (!answer) return fail();
      set({ phase: 'ready', answer, selected: !answer.similar && rowsOf(answer).length ? 0 : -1 });
      release(picked());
    } catch {
      if (mine === latest) fail();
    } finally {
      clearTimeout(limit);
    }
  }

  function start(q: string, delay: number): void {
    cancel();
    if (options.isOnline && !options.isOnline()) return set({ phase: 'offline', q, answer: null, selected: -1 });
    set({ phase: 'loading', q, selected: -1 });
    timer = setTimeout(() => void ask(q), delay);
  }

  const clear = () => {
    cancel();
    set(emptyState());
  };

  return {
    state: () => state,
    type(text) {
      const q = cleanQuery(text);
      if (q.length < MIN_CHARS) return clear();
      // a space more, or back to what is already asked: nothing new to do
      if (q === state.q && (state.phase === 'loading' || state.phase === 'ready')) return;
      start(q, options.delayMs ?? DEBOUNCE_MS);
    },
    retry() {
      if (state.q) start(state.q, 0);
    },
    move(step, count = rowsOf(state.answer).length) {
      // old rows under a new text are dimmed: they can be neither picked nor opened
      if (state.phase === 'ready') set({ selected: moveSelection(state.selected, step, count) });
    },
    select(index) {
      if (state.phase === 'ready' && index !== state.selected) set({ selected: index });
    },
    picked,
    enter() {
      if (state.phase !== 'loading') return Promise.resolve(picked());
      release(undefined);
      return new Promise((resolve) => {
        const limit = setTimeout(() => release(null), ENTER_WAIT_MS);
        waiting = (row) => {
          clearTimeout(limit);
          resolve(row);
        };
      });
    },
    clear,
    stop: cancel,
  };
}
