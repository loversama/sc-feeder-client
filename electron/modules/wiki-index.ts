/**
 * Which names have a page on the website. Gear, ships, NPCs and places: the site's own list (`GET /wiki-index`),
 * fetched at most once a day and kept. Organisations: the public directory, once a day. Missions: asked once per id.
 * Players: asked once per handle in the site's search, unless the caller saw their profile (`proven`).
 * Without an answer nothing is a link. A name is a link only by its exact id: no guessing and no near match.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isWikiPage } from '../../shared/main-view';

const DAY = 24 * 60 * 60_000;
/** After a failed fetch, so an offline PC is not asked on every change of gear. */
const AGAIN = 10 * 60_000;

type Lists = { armour: Record<string, string>; weapons: Record<string, string>; ships: Record<string, string>; npcs: Record<string, string>; places: Record<string, string>; items: Record<string, string>; blueprints: Record<string, string> };
/**
 * A name to look up: a ship or item class, an NPC's name as shown, a place id (shared/places), a mission or blueprint
 * id from the server, an organisation's SID, or a player handle the caller knows is real.
 */
export type Ask = { kind: 'ship' | 'npc' | 'item' | 'place' | 'mission' | 'blueprint' | 'blueprintName' | 'org' | 'player'; id: string; proven?: boolean };

/** AI ship instances carry the faction after the class: "DRAK_Cutter_PU_AI_CRIM_…" is a DRAK_Cutter. */
const AI_SUFFIX = /_(?:pu_)?ai(?:_[a-z0-9]+)*$/;
const INSTANCE = /_\d{6,}$/;
type Kept = Lists & { at: number };

/**
 * The gear kinds, one row each: the index's list and the address its ids live under. A kind the site adds to its
 * index later (`items`, for /item/) is linked without a new app version.
 */
const GEAR = [['weapons', '/weapon/'], ['armour', '/armour/'], ['items', '/item/']] as const;
/** The site sends ids either as a list (armour) or keyed in lower case (weapons): both become lower case -> as written. */
const strings = (v: unknown): Record<string, string> =>
  Object.fromEntries(
    (Array.isArray(v) ? v.map((id) => [typeof id === 'string' ? id.toLowerCase() : '', id]) : Object.entries(v && typeof v === 'object' ? v : {})).filter(
      (e): e is [string, string] => typeof e[1] === 'string',
    ),
  );

export function createWikiIndex(d: { base: string; file: string; warn: (msg: string) => void; fetch?: typeof fetch; now?: () => number }) {
  const ask = d.fetch ?? fetch;
  const now = d.now ?? Date.now;
  let kept: Kept | null = null;
  let tried = -Infinity;
  const lists = (x: any): Lists => ({ armour: strings(x?.armour), weapons: strings(x?.weapons), ships: strings(x?.ships), npcs: strings(x?.npcs), places: strings(x?.places), items: strings(x?.items), blueprints: strings(x?.blueprints) });
  try {
    const read = JSON.parse(fs.readFileSync(d.file, 'utf8'));
    // a list kept by an older version has no ships yet: it is old at once
    kept = { at: read.ships ? Number(read.at) || 0 : 0, ...lists(read) };
  } catch {
    // none yet
  }
  let going: Promise<void> | null = null;

  async function json(url: string): Promise<any> {
    const res = await ask(url, { signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  /** Lower-cased SID -> the SID as written, of every organisation in the directory. */
  let orgs: { at: number; tags: Map<string, string> } | null = null;
  let orgsTried = -Infinity;
  let orgsGoing: Promise<void> | null = null;
  async function refreshOrgs(): Promise<void> {
    orgsTried = now();
    try {
      const tags = new Map<string, string>();
      for (let offset = 0; offset < 5000; offset += 100) {
        const body = await json(`${d.base}/api/leaderboard/orgs?limit=100&offset=${offset}`);
        const rows: any[] = Array.isArray(body?.data) ? body.data : [];
        for (const r of rows) if (typeof r?.orgTag === 'string') tags.set(r.orgTag.toLowerCase(), r.orgTag);
        if (rows.length < 100 || offset + 100 >= Number(body?.total)) break;
      }
      if (tags.size) orgs = { at: now(), tags };
    } catch (err) {
      d.warn(`Organisation list not fetched: ${(err as Error).message}`);
    }
  }
  async function orgsReady(): Promise<void> {
    if ((!orgs || now() - orgs.at >= DAY) && now() - orgsTried >= AGAIN) orgsGoing ??= refreshOrgs().finally(() => (orgsGoing = null));
    if (!orgs) await orgsGoing;
  }

  /** Mission ids the website has a page for (true) or not. A failed question is asked again later. */
  const missions = new Map<string, boolean>();
  async function hasMission(id: string): Promise<boolean> {
    const known = missions.get(id);
    if (known !== undefined) return known;
    try {
      const has = !!(await json(`${d.base}/api/contracts/${encodeURIComponent(id)}`))?.contractId;
      missions.set(id, has);
      return has;
    } catch (err) {
      d.warn(`Mission page not checked: ${(err as Error).message}`);
      return false;
    }
  }

  async function refresh(): Promise<void> {
    tried = now();
    try {
      const res = await ask(`${d.base}/wiki-index`, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      const got = lists(body);
      // an answer with neither list is not the index: keep what is here
      if (!Object.keys(got.armour).length && !Object.keys(got.weapons).length) throw new Error('empty index');
      kept = { at: now(), ...got };
      fs.mkdirSync(path.dirname(d.file), { recursive: true });
      fs.writeFileSync(d.file, JSON.stringify(kept));
    } catch (err) {
      d.warn(`Wiki index not fetched: ${(err as Error).message}`);
    }
  }

  async function ready(): Promise<void> {
    if ((!kept || now() - kept.at >= DAY) && now() - tried >= AGAIN) going ??= refresh().finally(() => (going = null));
    // an old list serves while the new one comes
    if (!kept) await going;
  }
  const own = (o: Record<string, string> | undefined, k: string) => (o && k && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);

  /**
   * Handles with a profile (true) or without. The search only reads; opening the profile address itself would make
   * the server fetch and keep a player, which drawing a feed must not do.
   */
  const players = new Map<string, boolean>();
  let lookups: number[] = [];
  async function hasProfile(handle: string): Promise<boolean> {
    const key = handle.toLowerCase();
    const known = players.get(key);
    if (known !== undefined) return known;
    // the website counts requests: a long feed of strangers is looked up over several minutes
    lookups = lookups.filter((t) => now() - t < 60_000);
    if (lookups.length >= 30) return false;
    lookups.push(now());
    try {
      const found: unknown = await json(`${d.base}/api/search?term=${encodeURIComponent(handle)}`);
      if (!Array.isArray(found)) return false;
      // a name RSI did not know is kept too, without a public name or picture
      const has = found.some((r) => r?.type === 'user' && typeof r.value === 'string' && r.value.toLowerCase() === key && !!(r.displayName || r.pfpUrl));
      players.set(key, has);
      return has;
    } catch {
      return false;
    }
  }

  return {
    /** The site path of each of these names that has a page, as the website links them: exact ids only. Keyed `kind:id`. */
    async pages(asks: readonly unknown[]): Promise<Record<string, string>> {
      const list = (asks.slice(0, 500) as Ask[]).filter((a) => !!a && typeof a.id === 'string');
      if (list.some((a) => ['ship', 'npc', 'item', 'place', 'blueprintName'].includes(a.kind))) await ready();
      if (list.some((a) => a.kind === 'org')) await orgsReady();
      const out: Record<string, string> = {};
      // one question at a time: a feed names few missions, and the website counts requests
      for (const a of list) {
        const id = a.id.trim();
        const key = id.replace(INSTANCE, '').toLowerCase();
        let page: string | null = null;
        if (a.kind === 'ship') {
          const found = own(kept?.ships, key) ?? own(kept?.ships, key.replace(AI_SUFFIX, ''));
          if (found) page = `/ship/${encodeURIComponent(found)}`;
        } else if (a.kind === 'npc') {
          const slug = own(kept?.npcs, id.toLowerCase());
          if (slug) page = `/npc/${slug}`;
        } else if (a.kind === 'item') {
          for (const [from, base] of GEAR) {
            const found = own(kept?.[from], key);
            if (found && !page) page = base + encodeURIComponent(found);
          }
        } else if (a.kind === 'place') {
          const record = own(kept?.places, id);
          if (record) page = `/location/${encodeURIComponent(record)}`;
        } else if (a.kind === 'org') {
          const sid = orgs?.tags.get(id.toLowerCase());
          if (sid) page = `/orgs/${encodeURIComponent(sid)}`;
        } else if (a.kind === 'mission') {
          if (/^[\w-]{1,80}$/.test(id) && (await hasMission(id))) page = `/mission/${id}`;
        } else if (a.kind === 'blueprint') {
          if (/^[\w.-]{1,120}$/.test(id)) page = `/blueprint/${id}`;
        } else if (a.kind === 'blueprintName') {
          // a blueprint the game named without its key: only a name the site lists for exactly one
          const found = own(kept?.blueprints, id.toLowerCase().replace(/\s+/g, ' '));
          if (found) page = `/blueprint/${encodeURIComponent(found)}`;
        } else if (a.kind === 'player') {
          // a handle, not an entity of the game ("NPC_Name_1234567")
          if (/^[A-Za-z0-9_-]{3,60}$/.test(id) && !INSTANCE.test(id) && (a.proven === true || (await hasProfile(id)))) page = `/user/${id}`;
        }
        if (page && isWikiPage(page)) out[`${a.kind}:${a.id}`] = page;
      }
      return out;
    },

    /** The site path of each of these classes that has a page. */
    async paths(classes: readonly unknown[]): Promise<Record<string, string>> {
      await ready();
      const out: Record<string, string> = {};
      for (const cls of classes.slice(0, 64)) {
        if (typeof cls !== 'string') continue;
        const key = cls.toLowerCase();
        for (const [list, page] of GEAR) {
          if (!out[cls] && kept && Object.prototype.hasOwnProperty.call(kept[list], key)) out[cls] = page + encodeURIComponent(kept[list][key]);
        }
      }
      return out;
    },
  };
}

/** The only paths the gear list may open. */
export const isGearPage = (p: unknown): p is string => typeof p === 'string' && /^\/(armour|weapon|item)\/[A-Za-z0-9_.%-]{1,120}$/.test(p) && !p.includes('..');
