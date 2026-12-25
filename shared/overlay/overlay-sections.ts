/**
 * Multi-org overlay helpers shared by the feed (main process) and the overlay window (renderer).
 * Pure functions, unit-tested in test/overlay.
 */
import type { OverlayLayout, OverlayRoster } from './overlay-resolve';
import type { OrgChoice } from './org-tag';

/** Most org rooms the server lets one socket follow (MAX_ORGS_PER_SOCKET on the server). */
export const MAX_OVERLAY_ORGS = 10;

/** How long after Star Citizen is detected the overlay keeps a "waiting" hint while we are not live yet. */
export const WAITING_CARD_MS = 30_000;

export type OverlaySource = { scope: 'org' | 'party'; id: string; label: string };

/** One subscribed room: an org (multi-org mode has several) or the party. Member ids are room-scoped. */
export type OverlaySectionState = {
  source: OverlaySource;
  roster: OverlayRoster | null;
  layout: OverlayLayout | null;
  selfId: string | null;
  /**
   * Viewer-scoped cross-room ids from the server ({ room member id: vid }), multi-org only. The same member
   * has the same vid in every section of this viewer; used to list them once.
   */
  vids?: Record<string, string> | null;
};

/**
 * The orgs to show: every verified org except the ones the user unticked, in the user's org order
 * (main org first), at most MAX_OVERLAY_ORGS. Orgs joined later are on until unticked.
 */
export function selectedOrgTags(orgs: OrgChoice[], unticked: string[], max = MAX_OVERLAY_ORGS): string[] {
  const off = new Set(unticked.map((t) => t.toUpperCase()));
  return orgs.map((o) => o.tag).filter((t) => !off.has(t)).slice(0, max);
}

/** The unticked list after (un)ticking one org; tags that are no longer the user's orgs are kept (harmless). */
export function toggleOrg(unticked: string[], tag: string, on: boolean): string[] {
  const rest = unticked.filter((t) => t !== tag);
  return on ? rest : [...rest, tag];
}

const onlineCount = (members: { status: string }[]) => members.filter((m) => m.status !== 'offline').length;

/**
 * Sections as drawn: a member who is in several shown orgs appears once, in the first section. The player
 * (each section's `selfId`) is the exception: listed in every shown org they belong to, marked as you.
 * Member ids differ per room, so the match uses the server's viewer-scoped `vids` (no vid = never merged).
 * `online` is the org's real online total; `shownOnline` counts the OTHER members left in that section.
 */
export function mergeSections(sections: OverlaySectionState[]): Array<OverlaySectionState & { online: number; shownOnline: number }> {
  const seen = new Set<string>();
  return sections.map((s) => {
    if (!s.roster) return { ...s, online: 0, shownOnline: 0 };
    const members = s.roster.members.filter((m) => {
      if (s.selfId && m.userId === s.selfId) return true; // the player: in every shown org, marked as you
      const vid = s.vids?.[m.userId];
      if (!vid) return true;
      if (seen.has(vid)) return false;
      seen.add(vid);
      return true;
    });
    const others = members.filter((m) => !s.selfId || m.userId !== s.selfId);
    return { ...s, roster: { ...s.roster, members }, online: onlineCount(s.roster.members), shownOnline: onlineCount(others) };
  });
}

/** How long another org stays on screen after its last other member went offline (no flicker on relogs). */
export const EMPTY_ORG_GRACE_MS = 90_000;

/**
 * Per org section key (`org:<tag>`): 'on' while another member is online there, else the time (ms) the
 * section was first found empty again (the grace runs from then). Orgs never shown are absent.
 */
export type OrgSeenMap = Record<string, number | 'on'>;

const sectionKey = (s: OverlaySectionState) => `${s.source.scope}:${s.source.id}`;

/**
 * Which org sections to draw (multi-org mode), then `mergeSections` over the kept ones:
 * - the first section (the main org, or the first ticked org when the main one is unticked) always, with
 *   the player in it, even when nobody else is online;
 * - another org only while at least one OTHER member of it is online and not already listed in a section
 *   above (a shared member is listed once, so an org whose only online member is shown above stays hidden);
 * - once its last other member goes offline it stays for `graceMs` (relogs and short drops do not flicker),
 *   but an org that was never on screen gets no grace;
 * - `showEmpty` (Settings: "Show orgs with nobody online") keeps every ticked org.
 * A single section passes through unchanged. Below a party section (`party`: who of each org is shown up there,
 * and who else was online last time) the main org is like the others, one without anybody left has no section, and
 * there is no grace for people who only moved up into the party. Pure: `seen` is the caller's memory, returned
 * updated; `nextCheckAt` is when a hidden-by-grace decision changes without any new data (null = never).
 */
export function visibleSections(
  sections: OverlaySectionState[],
  opts: { showEmpty: boolean; now: number; seen: OrgSeenMap; graceMs?: number; party?: { taken: Record<string, string[]>; others: Record<string, string[]> } },
): { sections: ReturnType<typeof mergeSections>; seen: OrgSeenMap; nextCheckAt: number | null; others: Record<string, string[]> } {
  const grace = opts.graceMs ?? EMPTY_ORG_GRACE_MS;
  const seen: OrgSeenMap = {};
  const party = opts.party;
  const othersNow: Record<string, string[]> = {};
  if (!party && (sections.length < 2 || sections.some((s) => s.source.scope !== 'org') || opts.showEmpty)) {
    return { sections: mergeSections(sections), seen: { ...opts.seen }, nextCheckAt: null, others: othersNow };
  }
  const listed = new Set<string>();
  const kept: OverlaySectionState[] = [];
  let nextCheckAt = null as number | null;
  sections.forEach((s, i) => {
    const key = sectionKey(s);
    const up = new Set(party?.taken[key]);
    const all = s.roster?.members ?? [];
    const members = up.size ? all.filter((m) => !up.has(m.userId)) : all;
    const vid = (id: string) => s.vids?.[id];
    const otherIds = members.filter((m) => m.status !== 'offline' && m.userId !== s.selfId && !(vid(m.userId) && listed.has(vid(m.userId)!))).map((m) => m.userId);
    const others = otherIds.length;
    othersNow[key] = otherIds;
    // Everybody else who was here is in the party now (or nobody ever was): nothing to wait for.
    const movedUp = !!party && !others && up.size > 0 && (party.others[key] ?? []).every((id) => up.has(id));
    const prev = opts.seen[key];
    // The grace starts when we first see the org empty, however long ago the last push with someone was.
    const emptySince = prev === 'on' ? opts.now : prev;
    if (others > 0) seen[key] = 'on';
    else if (!movedUp && emptySince !== undefined && opts.now - emptySince < grace) seen[key] = emptySince;
    const mark = seen[key];
    // "Show orgs with nobody online" keeps one that has nobody on, not one whose people are all in the party above.
    const emptied = !others && all.some((m) => up.has(m.userId) && m.userId !== s.selfId && m.status !== 'offline');
    const show = (opts.showEmpty && !emptied) || (!party && i === 0) || mark !== undefined;
    if (!show) return;
    if ((party || i > 0) && typeof mark === 'number') nextCheckAt = Math.min(nextCheckAt ?? Infinity, mark + grace);
    for (const m of members) {
      const v = vid(m.userId);
      if (v) listed.add(v);
    }
    kept.push(up.size && s.roster ? { ...s, roster: { ...s.roster, members } } : s);
  });
  return { sections: mergeSections(kept), seen, nextCheckAt, others: othersNow };
}

/**
 * How the overlay fits the height it has (screen minus the top offset): `compact` rows, and the lowest
 * `collapsed` sections shown as their header row only ("+N more online"). The first (main org) section is
 * never collapsed.
 */
export type FitPlan = { compact: boolean; collapsed: number };

/** The candidate plans in order: full, compact, then compact with 1, 2, ... lowest sections collapsed. */
export function fitPlans(sectionCount: number, userCompact: boolean): FitPlan[] {
  const plans: FitPlan[] = userCompact ? [] : [{ compact: false, collapsed: 0 }];
  for (let c = 0; c < Math.max(1, sectionCount); c++) plans.push({ compact: true, collapsed: c });
  return plans;
}

/**
 * First plan whose measured height fits `maxHeight` (the most collapsed one when none fits). `measure`
 * renders a plan and returns its height (the renderer measures the DOM; tests pass a fake).
 */
export async function planFit(sectionCount: number, userCompact: boolean, maxHeight: number | null | undefined, measure: (p: FitPlan) => Promise<number>): Promise<FitPlan> {
  const plans = fitPlans(sectionCount, userCompact);
  if (!maxHeight || maxHeight <= 0) return plans[0];
  for (const p of plans) if ((await measure(p)) <= maxHeight) return p;
  return plans[plans.length - 1];
}

/** Is section `index` (of `count`) collapsed under `plan`? Never the first one. */
export const isCollapsed = (plan: FitPlan, index: number, count: number) => index > 0 && index >= count - plan.collapsed;

export type OverlayCard ={ title: string; detail?: string; tone: 'info' | 'warn' };

const CARD_TITLES: Record<string, string> = {
  connecting: 'Connecting to VOIDLOG.GG',
  'signed-out': 'Not signed in',
  'no-access': 'No access',
  'no-party': 'Not in a party',
  'no-source': 'Nothing to show',
  error: 'Overlay unavailable',
};

/**
 * Small status card the overlay shows instead of an empty panel:
 * - whenever there is no live roster (connecting, signed out, no orgs selected, not in a party, ...);
 * - for the first WAITING_CARD_MS after Star Citizen is detected while we are not on the roster as
 *   online yet ("Waiting for Star Citizen"). After that the panel shows the roster only.
 * `gameSinceMs` = ms since the game was detected (null when unknown / not running).
 */
export function overlayCard(
  state: { status: string; message?: string; sections?: OverlaySectionState[] },
  gameSinceMs: number | null,
): OverlayCard | null {
  if (state.status === 'off') return null;
  if (state.status !== 'live') {
    const title = CARD_TITLES[state.status] ?? 'Overlay';
    return { title, detail: state.message === title ? undefined : state.message, tone: state.status === 'connecting' ? 'info' : 'warn' };
  }
  const sections = state.sections ?? [];
  const selfOnline = sections.some((s) => !!s.selfId && !!s.roster?.members.some((m) => m.userId === s.selfId && m.status !== 'offline'));
  if (!selfOnline && gameSinceMs !== null && gameSinceMs < WAITING_CARD_MS) {
    return { title: 'Waiting for Star Citizen', detail: 'You show up once the game sends telemetry', tone: 'info' };
  }
  return null;
}
