/**
 * Which groups the Body cams show: the party and any of the orgs, together. Nothing picked is "All". Pure.
 * A group is 'party' or 'org:TAG'; 'all' and 'orgs' are tabs that stand for several.
 */
import type { Source } from './feed';

export const PARTY = 'party';
const orgKey = (tag: string) => `org:${tag}`;
const ordered = (set: Set<string>, orgs: string[]) => [PARTY, ...orgs.map(orgKey)].filter((k) => set.has(k));

/** What counts of the saved choice right now: an org you left and a party you are not in do not. */
export function effective(picked: string[], orgs: string[], inParty: boolean | undefined): string[] {
  const set = new Set(picked);
  if (inParty === false) set.delete(PARTY);
  return ordered(set, orgs);
}

/** A click on a tab. From "All" it shows that group alone; after that it adds it or takes it away. */
export function pick(picked: string[], tab: string, orgs: string[]): string[] {
  if (tab === 'all') return [];
  const set = new Set(picked);
  const keys = tab === 'orgs' ? orgs.map(orgKey) : [tab];
  const there = keys.every((k) => set.has(k));
  for (const k of keys) there ? set.delete(k) : set.add(k);
  return ordered(set, orgs);
}

/** The tabs that are marked. */
export function marked(picked: string[], orgs: string[]): string[] {
  if (!picked.length) return ['all'];
  return orgs.length > 1 && orgs.every((tag) => picked.includes(orgKey(tag))) ? [...picked, 'orgs'] : picked;
}

/** The party first: where somebody is in two groups, its entry is the one that stays. */
export function sourcesOf(picked: string[], orgs: string[]): Source[] {
  const all = !picked.length;
  return [
    ...(all || picked.includes(PARTY) ? [{ kind: 'party' } as Source] : []),
    ...orgs.filter((tag) => all || picked.includes(orgKey(tag))).map((tag): Source => ({ kind: 'org', tag })),
  ];
}

/** The saved choice; `old` is what an earlier version kept (one tab). Never picked: "All". */
export function saved(now: string | null, old: string | null, orgs: string[]): string[] {
  if (now !== null) {
    try {
      const list = JSON.parse(now);
      if (Array.isArray(list)) return list.filter((k): k is string => typeof k === 'string');
    } catch {
      return [];
    }
    return [];
  }
  if (old === 'all') return orgs.map(orgKey);
  return old === PARTY || old?.startsWith('org:') ? [old] : [];
}
