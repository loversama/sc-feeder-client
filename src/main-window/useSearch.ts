/** Search box logic: debounce, newest answer wins, results mapped to pages of the site. */
import { computed, onBeforeUnmount, reactive, ref } from 'vue';

export type Group = 'events' | 'users' | 'organizations';
export type Result = { title: string; note: string; image: string; path: string };
export type Found = Record<Group, Result[]>;
export const GROUPS: { key: Group; label: string }[] = [
  { key: 'users', label: 'Players' },
  { key: 'organizations', label: 'Organizations' },
  { key: 'events', label: 'Events' },
];
export const MIN_CHARS = 3;
/** The website's search page has the rest: ships, places, gear, contracts. */
export const allResultsPath = (query: string) => `/search?q=${encodeURIComponent(query.trim())}`;
/** "21 Dec, 12:57" in your own time; '' without a usable time. */
export const eventTime = (x: unknown): string => {
  const at = new Date(typeof x === 'string' ? x : NaN);
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const str = (x: unknown) => (typeof x === 'string' ? x : '');
const http = (x: unknown) => (/^https?:\/\//.test(str(x)) ? str(x) : '');

export function mapResults(items: unknown): Found {
  const out: Found = { events: [], users: [], organizations: [] };
  for (const i of Array.isArray(items) ? items : []) {
    const title = str(i?.label);
    const id = String(i?.value ?? i?.id ?? '');
    if (!title && !id) continue;
    if (i.type === 'user' || i.type === 'player') {
      const shown = str(i.displayName).trim();
      const org = i.organizationName ? `${i.organizationName}${i.organizationSid ? ` [${i.organizationSid}]` : ''}` : '';
      out.users.push({ title, note: [shown.toLowerCase() === title.toLowerCase() ? '' : shown, org].filter(Boolean).join(' · '), image: http(i.pfpUrl), path: `/user/${encodeURIComponent(title || id)}` });
    }
    else if (i.type === 'organization' && id) out.organizations.push({ title: title || id, note: `${Number(i.memberCount) || 0} members`, image: http(i.iconUrl), path: `/orgs/${encodeURIComponent(id)}` });
    else if (i.type === 'event' && id) out.events.push({ title: title || 'Event', note: [eventTime(i.timestamp), i.participants ? `${str(i.participants.attacker) || '?'} and ${str(i.participants.victim) || '?'}` : ''].filter(Boolean).join(' · '), image: '', path: `/event/${encodeURIComponent(id)}` });
  }
  return out;
}

export function useSearch(openPath: (p: string) => void) {
  const query = ref('');
  const open = ref(false);
  const group = ref<Group | 'all'>('all');
  const status = ref<'searching' | 'done' | 'failed'>('done');
  const found = reactive<Found>({ events: [], users: [], organizations: [] });
  const index = ref(-1);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  /** In the order they are drawn, for the arrow keys: "All results" first. */
  const order = computed(() => [allResultsPath(query.value), ...GROUPS.filter((g) => group.value === 'all' || group.value === g.key).flatMap((g) => (group.value === 'all' ? found[g.key].slice(0, 5) : found[g.key])).map((r) => r.path)]);
  const selected = computed(() => order.value[index.value] ?? '');

  const run = async () => {
    const mine = ++seq;
    const q = query.value.trim();
    status.value = 'searching';
    const r = (await window.logMonitorApi.invoke('search-api:query', q).catch(() => null)) as { success?: boolean; data?: unknown } | null;
    if (mine !== seq) return;
    Object.assign(found, mapResults(r?.success ? r.data : []));
    status.value = r?.success ? 'done' : 'failed';
    index.value = -1;
  };
  const close = () => {
    clearTimeout(timer);
    seq++;
    open.value = false;
    index.value = -1;
  };
  const clear = () => {
    query.value = '';
    close();
    Object.assign(found, mapResults([]));
  };
  const input = () => {
    clearTimeout(timer);
    if (query.value.trim().length < MIN_CHARS) return close();
    if (!open.value) Object.assign(found, mapResults([]));
    open.value = true;
    status.value = 'searching';
    timer = setTimeout(run, 300);
  };
  const go = (path: string) => {
    clear();
    openPath(path);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return clear();
    if (!open.value) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      index.value = Math.max(-1, Math.min(order.value.length - 1, index.value + (e.key === 'ArrowDown' ? 1 : -1)));
    } else if (e.key === 'Enter') go(selected.value || allResultsPath(query.value));
  };
  onBeforeUnmount(() => clearTimeout(timer));
  return { query, open, group, status, found, selected, input, key, go, close, clear, run };
}
