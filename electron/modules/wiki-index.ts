/**
 * Which gear, ships and NPCs have a page on the website: the site's own list (`GET /wiki-index`), fetched at most once a day and kept.
 * Without it nothing is a link. A class is a link only when it is listed: there is no guessing and no near match.
 */
import fs from 'node:fs';
import path from 'node:path';

const DAY = 24 * 60 * 60_000;
/** After a failed fetch, so an offline PC is not asked on every change of gear. */
const AGAIN = 10 * 60_000;

type Lists = { armour: Record<string, string>; weapons: Record<string, string>; ships: Record<string, string>; npcs: Record<string, string> };
/** A name to look up: a ship or item class, or an NPC's name as shown. */
export type Ask = { kind: 'ship' | 'npc' | 'item'; id: string };

/** AI ship instances carry the faction after the class: "DRAK_Cutter_PU_AI_CRIM_…" is a DRAK_Cutter. */
const AI_SUFFIX = /_(?:pu_)?ai(?:_[a-z0-9]+)*$/;
const INSTANCE = /_\d{6,}$/;
type Kept = Lists & { at: number };

const PAGES = [['armour', '/armour/'], ['weapons', '/weapon/']] as const;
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
  const lists = (x: any): Lists => ({ armour: strings(x?.armour), weapons: strings(x?.weapons), ships: strings(x?.ships), npcs: strings(x?.npcs) });
  try {
    const read = JSON.parse(fs.readFileSync(d.file, 'utf8'));
    // a list kept by an older version has no ships yet: it is old at once
    kept = { at: read.ships ? Number(read.at) || 0 : 0, ...lists(read) };
  } catch {
    // none yet
  }
  let going: Promise<void> | null = null;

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

  return {
    /** The site path of each of these names that has a page, as the website links them: exact ids only. Keyed `kind:id`. */
    async pages(asks: readonly unknown[]): Promise<Record<string, string>> {
      await ready();
      const out: Record<string, string> = {};
      for (const a of asks.slice(0, 64) as Ask[]) {
        if (!a || typeof a.id !== 'string') continue;
        const key = a.id.trim().replace(INSTANCE, '').toLowerCase();
        let page: string | null = null;
        if (a.kind === 'ship') {
          const id = own(kept?.ships, key) ?? own(kept?.ships, key.replace(AI_SUFFIX, ''));
          if (id) page = `/ship/${encodeURIComponent(id)}`;
        } else if (a.kind === 'npc') {
          const slug = own(kept?.npcs, a.id.trim().toLowerCase());
          if (slug) page = `/npc/${slug}`;
        } else if (a.kind === 'item') {
          for (const [list, base] of [['weapons', '/weapon/'], ['armour', '/armour/']] as const) {
            const id = own(kept?.[list], key);
            if (id && !page) page = base + encodeURIComponent(id);
          }
        }
        if (page) out[`${a.kind}:${a.id}`] = page;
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
        for (const [list, page] of PAGES) {
          if (kept && Object.prototype.hasOwnProperty.call(kept[list], key)) out[cls] = page + encodeURIComponent(kept[list][key]);
        }
      }
      return out;
    },
  };
}

/** The only paths the gear list may open. */
export const isGearPage = (p: unknown): p is string => typeof p === 'string' && /^\/(armour|weapon)\/[A-Za-z0-9_.%-]{1,120}$/.test(p) && !p.includes('..');
