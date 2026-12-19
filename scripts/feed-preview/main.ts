import { createApp } from 'vue';
import { createPinia } from 'pinia';
import ElementPlus from 'element-plus';
import 'element-plus/dist/index.css';
import * as Icons from '@element-plus/icons-vue';
import './preview.css';

import { summarizeSpending, type Purchase } from '../../shared/spending';

const events: any[] = await (await fetch('./events.json')).json();
const pretty = (id: string) => id.replace(/^(ORIG|CRUS|RSI|AEGS|DRAK|ANVL|MISC|GAMA)_/, '').replace(/_/g, ' ');

/** Spending view: the session's purchases plus invented ones over the two weeks before it. */
async function spending() {
  const now = new Date('2026-12-19T12:00:00Z');
  const extra: Array<[daysAgo: number, item: string, quantity: number, price: number, shop: string]> = [
    [1, 'P4-AR Magazine (40 cap)', 20, 5200, 'SCShop_NewBabbage_KelTo'], [2, 'Drake Cutter', 1, 12400, 'SCShop_Levski_ShipRentals_Teachs'], [4, 'CRUZ Lux', 4, 48, 'SCShop_CargoOfficePyroStation'],
    [4, 'Pembroke Backpack', 1, 9100, 'SCShop_Levski_Refinery_Store'], [6, 'AD5B Ballistic Gatling', 2, 61200, 'SCShop_CrusaderShowroomWeaponry_Orison'], [9, 'ParaMed Medical Device', 1, 4150, 'SCShop_H_Pharmacy_Levski'], [26, 'C.O. Nomad', 1, 1450000, 'SCShop_NewDeal_Interior_Lorville'],
  ];
  const all = [
    ...events.filter((e) => e.eventType === 'shop_transaction'),
    ...extra.map(([d, itemName, quantity, price, shopName], i) => ({ id: `x${i}`, timestamp: new Date(now.getTime() - d * 86_400_000).toISOString(), killers: [], victims: [], deathType: 'Unknown', eventType: 'shop_transaction', eventDescription: '', isPlayerInvolved: true, eventData: { action: i === 1 ? 'rent' : 'buy', itemName, item: itemName, quantity, price, currency: 'UEC', shopName } })),
  ].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const purchases = all.map((e) => ({ id: e.id, timestamp: e.timestamp, ...e.eventData }) as Purchase);
  return { summary: summarizeSpending(purchases, now), recent: all };
}

let sharing: any = { telemetry: { orgs: ['TESTORG'], party: true, all: false }, bodycam: { enabled: true, orgs: [], allowLive: false }, location: { orgs: ['TESTORG'], party: true }, contracts: { orgs: ['TESTORG'], party: false }, status: { orgs: [], party: false }, spending: { orgs: [], party: false }, availableOrgs: ['TESTORG', 'WINGS'] };
const api: Record<string, unknown> = {
  invoke: async (c: string) => (c === 'bodycam:get' ? { settings: { enabled: true, orgs: ['TESTORG'] } } : c === 'telemetry:get-settings' ? { telemetryShare: true, telemetryEnabled: true } : null),
  getSharing: async () => ({ ok: true, sharing }),
  setSharing: async (p: any) => ({ ok: true, sharing: (sharing = { ...sharing, ...p }) }),
  getSpending: spending,
  getGlobalKillEvents: async () => events,
  loadMoreEvents: async () => ({ events: [], hasMore: false, totalLoaded: 0 }),
  searchEvents: async () => ({ events: [], total: 0, hasMore: false }),
  authGetStatus: async () => ({ isAuthenticated: true, username: 'TestPilot' }),
  getDefinitionsVersion: async () => '1',
  getDefinitionsStats: async () => ({ isLoaded: true, version: '1' }),
  onConnectionStatusChanged: (cb: any) => { setTimeout(() => cb(null, 'connected', 0), 50); return () => {}; },
  onLogStatus: (cb: any) => { setTimeout(() => cb(null, 'Monitoring started.'), 50); return () => {}; },
  getLastLoggedInUser: async () => 'TestPilot',
  getEventFilter: async () => 'all',
  getResourcePath: async () => '',
  getDiscoveredCategories: async () => ({}),
  getSelectedCategoryFilters: async () => [],
  getSoundPreferences: async () => null,
  filterNpcs: async () => [],
  resolveEntitiesBatch: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { originalId: id, displayName: pretty(id), isNpc: false, category: 'unknown', matchMethod: 'fallback' }])),
  resolveEntity: async (id: string) => ({ displayName: pretty(id), isNpc: false, category: 'unknown', matchMethod: 'fallback' }),
  ...((window as any).__feedPreviewApi ?? {}),
};
const anything = new Proxy(api, {
  get: (t, k: string) => t[k] ?? (k.startsWith('on') ? () => () => {} : async () => null),
  has: () => true,
});
Object.assign(window, { logMonitorApi: anything, ipcRenderer: { on() {}, off() {}, removeListener() {}, invoke: async () => null, send() {} } });

const view = new URLSearchParams(location.search).get('view');
const { default: Root } = view === 'sharing' ? await import('../../src/components/SharingSettings.vue') : view === 'spending' ? await import('../../src/pages/SpendingPage.vue') : view === 'sounds' ? await import('../../src/components/SoundPreferences.vue') : await import('../../src/pages/KillFeedPage.vue');
const app = createApp(Root);
for (const [k, c] of Object.entries(Icons)) app.component(k, c as any);
app.use(createPinia()).use(ElementPlus).mount('#app');
