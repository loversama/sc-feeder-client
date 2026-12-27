/**
 * Party / org overlay data feed (main process).
 *
 * The party and the orgs have a switch each and share one socket: with both on, one subscribe asks for the orgs and
 * `party: true`. The party is kept apart (`partySection`, `view`), `sections` are the orgs.
 *
 * Holds the overlay subscription on the authenticated /client socket (OVERLAY-SPEC.md):
 *  - subscribes with `overlay_subscribe` whenever the link (re)authenticates and the feature is on.
 *    The org overlay first asks for the user's verified orgs (`overlay_orgs`) and subscribes to all of them
 *    minus the ones unticked in Settings (`{ scope: 'org', tags }`, max 10): one section per org;
 *  - keeps the latest roster / layout from the ack and from `overlay_roster` / `overlay_layout` /
 *    `overlay_party` pushes (older layout versions are ignored), and `overlay_revoked` (org access lost);
 *  - member ids are opaque, room-scoped ids from the server; `selfId` (from the ack) is ours.
 *  - `overlay_party_available`: a party appeared for us (the in-game party, formed from the game logs) while we
 *    showed none or another one: subscribe again, and the server puts us in its room.
 *    The party invite code is only sent to the owner, never in room broadcasts.
 *  - hands the overlay window at most one state per `minPushMs` (default 250 ms = 4 Hz), trailing.
 *
 * Electron-free (the link, settings and push are injected) so it is unit-tested in test/overlay.
 */
import type { OverlayLayout, OverlayRoster } from '../../../shared/overlay/overlay-resolve';
import type { PartyOverlaySettings } from './party-overlay-settings';
import { sanitizeOrgChoices, type OrgChoice } from '../../../shared/overlay/org-tag';
import { selectedOrgTags, type OverlaySectionState } from '../../../shared/overlay/overlay-sections';
import { partyView, type PartyView } from '../../../shared/overlay/party-view';
import type { LogParty } from '../../../shared/overlay/log-party';

/** How long a party stays on screen without the server (a reconnect does not make it blink). */
export const PARTY_HOLD_MS = 60_000;

export type FeedLink = {
  readonly authenticated: boolean;
  sendWithAck(event: string, payload: unknown, onAck?: (ack: any | undefined) => void): boolean;
  onServer(event: string, fn: (...args: any[]) => void): void;
  on(event: 'authenticated' | 'unauthenticated', fn: () => void): unknown;
};

export type FeedStatus = 'off' | 'connecting' | 'live' | 'signed-out' | 'no-access' | 'no-party' | 'no-source' | 'error';

export type PartyOverlayState = {
  status: FeedStatus;
  message?: string;
  /** One per subscribed org, in the user's org order. */
  sections: OverlaySectionState[];
  /** The user's verified orgs as last fetched (null = not known: offline / older server). */
  orgs: OrgChoice[] | null;
  /** The party's room on the server (null: none, or the party overlay is off). */
  partySection: OverlaySectionState | null;
  /** What the party section shows; null = no party section. Made new for every push. */
  view: PartyView | null;
  /** The server confirms the party section now (false while it is only held over a gap). */
  partyLive?: boolean;
  /** The fields below mirror the first org section. */
  source: { scope: 'org' | 'party'; id: string; label: string } | null;
  roster: OverlayRoster | null;
  layout: OverlayLayout | null;
  party: PartyInfo | null;
  /** Our opaque member id in the subscribed room (for the YOU marker and owner checks). */
  selfId: string | null;
  compact: boolean;
};

/** A party as the server sends it. `code`, `selfId`, `isOwner` only come in replies meant for us. */
export type PartyInfo = {
  id: string;
  name: string;
  /**
   * 'game': the party the player is in inside Star Citizen, found from both players' logs. Nobody owns it (ownerId
   * ''), it has no code, and it is changed in the game; leaving it hides it from VOIDLOG until the next in-game party.
   * 'code': a VOIDLOG party joined with an invite code. Absent from servers before the in-game party.
   */
  source?: 'game' | 'code';
  ownerId: string;
  members: { userId: string; name: string }[];
  max?: number;
  code?: string;
  selfId?: string;
  isOwner?: boolean;
};

export type FeedDeps = {
  link: FeedLink;
  getSettings: () => PartyOverlaySettings;
  isSignedIn: () => boolean;
  push: (state: PartyOverlayState) => void;
  minPushMs?: number;
  log?: (level: 'info' | 'warn' | 'debug', msg: string) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  now?: () => number;
  /** What the player's own log says about the party (null: the game is not running). Never leaves this PC. */
  logParty?: () => LogParty | null;
  /** Something else reads the party's roster (the compass markers), whether or not the party overlay shows it. */
  partyRead?: () => boolean;
  /** The same for the orgs' rosters, with the org overlay off. */
  orgRead?: () => boolean;
};

const MESSAGES: Partial<Record<FeedStatus | 'rate-limited', string>> = {
  'signed-out': 'Sign in to VOIDLOG.GG',
  'no-access': 'Verified org members only',
  'rate-limited': 'Too many requests, try again shortly',
  'no-party': 'Not in a party',
  'no-source': 'Pick an org or party in Settings',
};
const NO_ORGS_SELECTED = 'No orgs selected. Tick one in Settings';
const NO_VERIFIED_ORGS = 'No verified org membership. Verify your RSI profile on voidlog.gg';
const ORGS_UNKNOWN = 'Could not load your orgs';

const EMPTY = { sections: [] as OverlaySectionState[], source: null, roster: null, layout: null, selfId: null };

/*
 * An answer or push that lacks what names or fills a room is left aside, and what was last good stays.
 */
const named = (source: any) => typeof source?.id === 'string' && typeof source?.label === 'string';
const listed = (roster: any) => !roster || Array.isArray(roster.members);

/** Top-level mirror fields from the first section. */
function mirror(sections: OverlaySectionState[]) {
  const f = sections[0];
  return { sections, source: f?.source ?? null, roster: f?.roster ?? null, layout: f?.layout ?? null, selfId: f?.selfId ?? null };
}

export class PartyOverlayFeed {
  private state: PartyOverlayState;
  private seq = 0;
  private lastPush = 0;
  private pushTimer: unknown = null;
  private noticeTimer: unknown = null;
  private holdTimer: unknown = null;
  /** When each notice was first put up. */
  private readonly noticeSeen = new Map<number, number>();
  private readonly d: Required<Omit<FeedDeps, 'log'>> & Pick<FeedDeps, 'log'>;

  constructor(deps: FeedDeps) {
    this.d = {
      minPushMs: 250,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (t) => clearTimeout(t as NodeJS.Timeout),
      now: Date.now,
      logParty: () => null,
      partyRead: () => false,
      orgRead: () => false,
      ...deps,
    };
    this.state = { status: 'off', ...EMPTY, orgs: null, party: null, partySection: null, view: null, compact: deps.getSettings().partyOverlayCompact };
    const { link } = this.d;
    link.on('authenticated', () => this.resubscribe({ refetchOrgs: true }));
    link.on('unauthenticated', () => {
      if (!this.enabled()) return;
      this.holdParty();
      this.set({ status: 'connecting', message: undefined });
    });
    link.onServer('overlay_roster', (r: OverlayRoster) => this.onRoster(r));
    link.onServer('overlay_layout', (l: OverlayLayout) => this.onLayout(l));
    link.onServer('overlay_party', (p: PartyInfo | null) => this.onParty(p));
    link.onServer('overlay_party_available', (a: { id?: unknown } | undefined) => this.onPartyAvailable(a));
    link.onServer('overlay_vids', (v: { scope?: string; id?: string; vids?: Record<string, string> } | undefined) => this.onVids(v));
    link.onServer('overlay_revoked', (r: { scope?: string; id?: string } | undefined) => this.onRevoked(r));
  }

  get current(): PartyOverlayState {
    return this.state;
  }

  private enabled(): boolean {
    return this.orgWanted() || this.partyWanted();
  }

  /** Are the orgs' rooms needed: to be shown, or to be read. */
  private orgWanted(): boolean {
    return this.d.getSettings().partyOverlayEnabled || this.d.orgRead();
  }

  /** Is the party's room needed: to be shown, or to be read. */
  private partyWanted(): boolean {
    return this.d.getSettings().partyOverlayPartyEnabled || this.d.partyRead();
  }

  /** Something outside the feed changed (the own log, the game): make the view again. */
  poke(): void {
    if (this.enabled()) this.schedulePush();
  }

  private holdParty(): void {
    if (!this.state.partySection || this.holdTimer) return;
    this.holdTimer = this.d.setTimer(() => {
      this.holdTimer = null;
      this.set({ partySection: null, party: null });
    }, PARTY_HOLD_MS);
  }

  /** The server said what the party is now (also: none). */
  private setParty(partySection: OverlaySectionState | null, party: PartyInfo | null, more: Partial<PartyOverlayState> = {}): void {
    if (this.holdTimer) this.d.clearTimer(this.holdTimer);
    this.holdTimer = null;
    this.set({ ...more, partySection, party });
  }

  /**
   * Settings changed (or startup): subscribe to what is switched on. The org list is fetched on
   * (re)connect (`refetchOrgs`) or when none is cached; settings saves reuse the cached list, so sliders and
   * checkboxes do not spend the server's `overlay_orgs` rate limit. A failed fetch keeps the cached list.
   */
  resubscribe(opts: { refetchOrgs?: boolean } = {}): void {
    const s = this.d.getSettings();
    const seq = ++this.seq;
    this.state.compact = s.partyOverlayCompact;
    if (!this.enabled()) return this.setParty(null, null, { status: 'off', ...EMPTY, message: undefined });
    if (!this.orgWanted()) this.set({ ...EMPTY });
    if (!this.partyWanted()) this.setParty(null, null);
    if (!this.d.isSignedIn()) return this.setParty(null, null, { status: 'signed-out', ...EMPTY, message: MESSAGES['signed-out'] });
    if (!this.d.link.authenticated) {
      this.holdParty();
      return this.set({ status: 'connecting', message: undefined });
    }
    if (!this.orgWanted()) return this.subscribeParty(seq, true);
    // Orgs: which ones? (all verified ones minus the unticked set)
    const cached = this.state.orgs;
    const list = cached && !opts.refetchOrgs ? Promise.resolve(cached) : this.orgs().then((o) => o ?? cached);
    void list.then((orgs) => {
      if (seq !== this.seq) return;
      if (orgs) this.state.orgs = orgs;
      const cur = this.d.getSettings();
      let tags: string[] = [];
      if (orgs) tags = selectedOrgTags(orgs, cur.partyOverlayOrgsUnticked);
      else if (cur.partyOverlayOrgTag) tags = [cur.partyOverlayOrgTag]; // older server: the 0.3.5 single tag
      if (tags.length) return this.subscribe(seq, orgs ? { scope: 'org', tags } : { scope: 'org', tag: tags[0] }, tags);
      // No org to show: the party does not wait for one.
      if (this.partyWanted()) this.subscribeParty(seq, false);
      if (orgs) return this.set({ status: 'no-source', ...EMPTY, message: orgs.length ? NO_ORGS_SELECTED : NO_VERIFIED_ORGS });
      this.set({ status: this.d.link.authenticated ? 'error' : 'connecting', ...EMPTY, message: this.d.link.authenticated ? ORGS_UNKNOWN : undefined });
    });
  }

  /** The party's room alone. `ownStatus`: the party is all there is, so the status is about it. */
  private subscribeParty(seq: number, ownStatus: boolean): void {
    const sent = this.d.link.sendWithAck('overlay_subscribe', { scope: 'party' }, (ack) => {
      if (seq !== this.seq) return;
      const status = (x: FeedStatus): Partial<PartyOverlayState> => (ownStatus ? { status: x, message: MESSAGES[x] } : {});
      if (!ack) return this.set(ownStatus ? { status: 'error', message: 'No answer from VOIDLOG.GG' } : {});
      if (!ack.ok) {
        if (ack.error === 'no-party') return this.setParty(null, null, status('no-party'));
        return this.set(status(ack.error === 'signed-out' ? 'signed-out' : 'error'));
      }
      if (!named(ack.source) || !listed(ack.roster)) return this.d.log?.('warn', 'Overlay: an incomplete answer about the party, left aside');
      this.d.log?.('info', 'Overlay subscribed to the party');
      this.setParty({ source: ack.source, roster: ack.roster ?? null, layout: ack.layout ?? null, selfId: ack.selfId ?? null }, ack.party ?? null, status('live'));
    });
    if (!sent && ownStatus) this.set({ status: 'connecting', message: undefined });
  }

  private subscribe(seq: number, payload: { scope: 'org'; tag?: string; tags?: string[] }, tags: string[]): void {
    const withParty = this.partyWanted();
    const sent = this.d.link.sendWithAck('overlay_subscribe', withParty ? { ...payload, party: true } : payload, (ack) => {
      if (seq !== this.seq) return; // superseded by a newer subscribe
      if (!ack) return this.set({ status: 'error', message: 'No answer from VOIDLOG.GG' });
      // A server from before multi-org (0.3.5) only reads `tag`: show the first selected org instead.
      if (!ack.ok && ack.error === 'bad tag' && payload.tags?.length) return this.subscribe(seq, { scope: 'org', tag: payload.tags[0] }, payload.tags.slice(0, 1));
      if (!ack.ok) {
        const status: FeedStatus = ack.error === 'no-access' || ack.error === 'signed-out' ? ack.error : 'error';
        // Keep header labels for the overlay even though the server sent no source.
        const sections: OverlaySectionState[] = tags.map((t) => ({ source: { scope: 'org', id: t, label: `[${t}]` }, roster: null, layout: null, selfId: null }));
        this.set({ status, ...mirror(sections), roster: null, message: MESSAGES[status] ?? MESSAGES[ack.error as 'rate-limited'] ?? String(ack.error ?? 'Unavailable') });
        // The orgs were refused, not the party.
        if (withParty) this.subscribeParty(seq, false);
        return;
      }
      const all: OverlaySectionState[] = ack.multi
        ? (Array.isArray(ack.sections) ? ack.sections : []).map((x: any) => ({ source: x.source, roster: x.roster ?? null, layout: x.layout ?? null, selfId: x.selfId ?? null, vids: x.vids ?? null }))
        : [{ source: ack.source, roster: ack.roster ?? null, layout: ack.layout ?? null, selfId: ack.selfId ?? null }];
      if (all.some((x) => !named(x.source) || !listed(x.roster))) return void this.d.log?.('warn', 'Overlay: an incomplete answer, left aside');
      const sections = all.filter((x) => x.source.scope !== 'party');
      this.d.log?.('info', `Overlay subscribed to ${all.map((x) => (x.source?.scope === 'party' ? 'the party' : `org ${x.source?.label}`)).join(', ')}`);
      if (ack.refused?.length) this.d.log?.('warn', `Overlay refused: ${ack.refused.map((r: any) => `${r.tag} (${r.error})`).join(', ')}`);
      this.set({ status: 'live', message: undefined, ...mirror(sections) });
      if (!withParty) return;
      // A server that does not know `party: true` answers without the key: ask for the party alone instead would
      // drop the orgs, so it waits for the new server.
      const party = all.find((x) => x.source?.scope === 'party') ?? null;
      this.setParty(party, party ? (ack.party ?? null) : null);
    });
    if (!sent) this.set({ status: 'connecting', message: undefined });
  }

  /** Ask the server to drop the subscription (feature turned off). */
  unsubscribe(): void {
    this.seq++;
    if (this.d.link.authenticated) this.d.link.sendWithAck('overlay_unsubscribe', {});
    this.setParty(null, null, { status: 'off', ...EMPTY });
  }

  private sectionIndex(scope: string, id: string): number {
    return this.state.sections.findIndex((x) => x.source.scope === scope && x.source.id === id);
  }

  private patchSection(i: number, patch: Partial<OverlaySectionState>): void {
    const sections = this.state.sections.map((x, j) => (j === i ? { ...x, ...patch } : x));
    this.set(mirror(sections));
  }

  /** Is this about the party's room? Then its section is patched. */
  private patchParty(scope: string | undefined, id: string | undefined, patch: Partial<OverlaySectionState>): boolean {
    const p = this.state.partySection;
    if (scope !== 'party') return false;
    if (p && p.source.id === id) this.set({ partySection: { ...p, ...patch } });
    return true;
  }

  private onRoster(r: OverlayRoster): void {
    if (!this.enabled() || !r || !Array.isArray(r.members)) return;
    if (this.patchParty(r.scope, r.id, { roster: r })) return;
    const i = this.sectionIndex(r.scope, r.id);
    if (i >= 0) this.patchSection(i, { roster: r });
  }

  /** Fresh viewer-scoped ids for one room (its member set changed). */
  private onVids(v?: { scope?: string; id?: string; vids?: Record<string, string> }): void {
    if (!this.enabled() || !v?.scope || !v.id || !v.vids || typeof v.vids !== 'object') return;
    const i = this.sectionIndex(v.scope, v.id);
    if (this.patchParty(v.scope, v.id, { vids: v.vids })) return;
    if (i >= 0) this.patchSection(i, { vids: v.vids });
  }

  private onLayout(l: OverlayLayout): void {
    if (!this.enabled() || !l) return;
    if (l.scope === 'party') {
      const cur = this.state.partySection?.layout;
      if (!cur || l.version >= cur.version) this.patchParty(l.scope, l.id, { layout: l });
      return;
    }
    const i = this.sectionIndex(l.scope, l.id);
    if (i < 0) return;
    const cur = this.state.sections[i].layout;
    if (cur && l.version < cur.version) return;
    this.patchSection(i, { layout: l });
  }

  /** Room broadcast (no selfId): add ours. */
  private onParty(p: PartyInfo | null): void {
    const cur = this.state.partySection;
    if (!this.enabled() || !cur) return;
    const ownStatus = !this.orgWanted();
    if (!p) return this.setParty(null, null, ownStatus ? { status: 'no-party', message: MESSAGES['no-party'] } : {});
    if (typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.members)) return;
    const selfId = cur.selfId ?? undefined;
    this.setParty({ ...cur, source: { scope: 'party', id: p.id, label: p.name } }, { ...p, selfId });
  }

  /** A party is there for us that we do not show (none, or another one): subscribe again to get into its room. */
  private onPartyAvailable(a?: { id?: unknown }): void {
    if (!this.partyWanted() || !this.d.isSignedIn()) return;
    if (this.state.partySection && this.state.partySection.source.id === a?.id) return;
    this.d.log?.('info', 'Overlay: a party is available, subscribing again');
    this.resubscribe();
  }

  /** The server removed us from an org room (no longer a verified member): drop that section. */
  private onRevoked(r?: { scope?: string; id?: string }): void {
    if (!this.enabled()) return;
    const i = r?.scope && r.id ? this.sectionIndex(r.scope, r.id) : -1;
    const rest = i >= 0 ? this.state.sections.filter((_, j) => j !== i) : [];
    if (rest.length) return this.set(mirror(rest));
    this.set({ status: 'no-access', ...EMPTY, message: MESSAGES['no-access'] });
  }

  private set(patch: Partial<PartyOverlayState>): void {
    this.state = { ...this.state, ...patch };
    this.schedulePush();
  }

  /** Throttle to one push per minPushMs; the last state always goes out (trailing edge). */
  private schedulePush(): void {
    if (this.pushTimer) return;
    const wait = Math.max(0, this.lastPush + this.d.minPushMs - this.d.now());
    if (wait === 0) return this.flushPush();
    this.pushTimer = this.d.setTimer(() => {
      this.pushTimer = null;
      this.flushPush();
    }, wait);
  }

  private flushPush(): void {
    this.lastPush = this.d.now();
    this.state.view = this.d.getSettings().partyOverlayPartyEnabled
      ? partyView(this.state.partySection, this.d.logParty(), this.state.status === 'live' && this.d.getSettings().partyOverlayEnabled ? this.state.sections : [], this.lastPush, this.noticeSeen)
      : null;
    if (this.noticeTimer) this.d.clearTimer(this.noticeTimer);
    const next = Math.min(...(this.state.view?.notices.map((n) => n.until) ?? []));
    this.noticeTimer = Number.isFinite(next)
      ? this.d.setTimer(() => {
          this.noticeTimer = null;
          this.schedulePush();
        }, Math.max(0, next - this.lastPush) + 20)
      : null;
    this.state.partyLive = !!this.state.partySection && !this.holdTimer && this.d.link.authenticated;
    this.d.push(this.state);
  }

  /**
   * Fresh org list for Settings. When it differs from the list the overlay subscribed with (joined or
   * left an org), re-subscribe so a new org shows up without a restart.
   */
  async refreshOrgs(): Promise<OrgChoice[] | null> {
    const before = this.state.orgs?.map((o) => o.tag).join() ?? null;
    const orgs = await this.orgs();
    if (orgs) {
      const s = this.d.getSettings();
      const changed = orgs.map((o) => o.tag).join() !== before;
      this.state.orgs = orgs;
      if (changed && this.orgWanted() && this.state.status !== 'off') this.resubscribe();
    }
    return orgs;
  }

  /**
   * The user's verified orgs (`overlay_orgs`), for the Settings org checklist. Resolves null when offline,
   * on timeout, or when the server does not know the event yet (older server).
   */
  orgs(timeoutMs = 5000): Promise<OrgChoice[] | null> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v: OrgChoice[] | null) => {
        if (done) return;
        done = true;
        this.d.clearTimer(timer);
        resolve(v);
      };
      const timer = this.d.setTimer(() => finish(null), timeoutMs);
      const sent = this.d.link.sendWithAck('overlay_orgs', {}, (ack) => finish(ack?.ok ? sanitizeOrgChoices(ack.orgs) : null));
      if (!sent) finish(null);
    });
  }

  /** Party actions: 'get' reads it, 'leave' hides the in-game party (or leaves an older invite-code one). */
  party(action: 'get' | 'leave'): Promise<any> {
    return new Promise((resolve) => {
      const sent = this.d.link.sendWithAck('overlay_party', { action }, (ack) => {
        resolve(ack ?? { ok: false, error: 'No answer from VOIDLOG.GG' });
        const s = this.d.getSettings();
        if (!ack?.ok || action !== 'leave' || !this.partyWanted()) return;
        // Shown as gone at once; the new subscribe brings whatever party is left.
        this.setParty(null, null, this.orgWanted() ? {} : { status: 'no-party', message: MESSAGES['no-party'] });
        this.resubscribe();
      });
      if (!sent) resolve({ ok: false, error: 'Not connected to VOIDLOG.GG' });
    });
  }
}
