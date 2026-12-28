import { createApp } from 'vue';
import { createPinia } from 'pinia';
import ElementPlus from 'element-plus';
import 'element-plus/dist/index.css';
import * as Icons from '@element-plus/icons-vue';
import './preview.css';

import { summarizeSpending, type Purchase } from '../../shared/spending';

const events: any[] = await fetch('./events.json').then((r) => r.json()).catch(() => []);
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
  // Money in (made up): wallet increases from telemetry, contracts finished just before some, cargo sales.
  // ?income=off: telemetry never streamed (no wallet data).
  const at = (d: number, h = 0) => new Date(now.getTime() - d * 86_400_000 - h * 3_600_000).toISOString();
  const later = (iso: string, s: number) => new Date(Date.parse(iso) + s * 1000).toISOString();
  const contracts = [{ timestamp: at(0, 1), name: 'Hauling: Stanton to Pyro' }, { timestamp: at(2), name: 'Bounty: Medium Threat' }, { timestamp: at(5, 3), name: 'Salvage Rights' }];
  const sales = [{ id: 's1', timestamp: at(1, 2), amount: 186000, quantity: 32, shopName: 'SCShop_Cargo_Office' }, { id: 's2', timestamp: at(0, 3), amount: 22400, quantity: 4, shopName: 'SCShop_Cargo_Office' }];
  const wallet = new URLSearchParams(location.search).get('income') === 'off' ? null : {
    since: at(12),
    changes: [
      { t: later(contracts[0].timestamp, 1.5), delta: 62500 }, { t: later(contracts[1].timestamp, 1.4), delta: 41000 }, { t: later(contracts[2].timestamp, 2), delta: 18750 },
      { t: later(sales[0].timestamp, 4), delta: 186000 }, { t: at(3, 5), delta: 9500 }, { t: at(3, 6), delta: 4200 }, { t: at(7), delta: 120000 },
      { t: at(0, 2), delta: -6400, service: { id: 'v1', ship: 'RSI Constellation', rose: { hull: { from: 0.72, to: 1 }, hydrogen: { from: 0.34, to: 1 }, decoy: { from: 36, to: 48 } } } },
      { t: at(1, 1), delta: -3100, service: { id: 'v2', ship: 'RSI Constellation', rose: {} } },
    ],
  };
  const moneyRows = [
    { id: 's1', timestamp: sales[0].timestamp, killers: [], victims: [], deathType: 'Unknown', eventType: 'shop_transaction', eventDescription: '', isPlayerInvolved: true, eventData: { action: 'sell', commodity: true, confirmed: false, item: 'cargo', itemName: 'Cargo', quantity: 32, unit: 'SCU', price: 186000, currency: 'UEC', shopName: 'SCShop_Cargo_Office' } },
    { id: 't1', timestamp: at(4), killers: [], victims: [], deathType: 'Unknown', eventType: 'funds_transfer', eventDescription: '', isPlayerInvolved: true, eventData: { direction: 'sent', to: 'Test_Friend', amount: 25000, currency: 'UEC' } },
  ];
  const recent = [...all, ...moneyRows].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const summary = summarizeSpending(purchases, now, { sales, wallet, contracts, transfers: [{ id: 't1', timestamp: at(4), amount: 25000 }] });
  const ok = new Set(summary.confirmedIds); // as electron/modules/spending.ts does
  return { summary, recent: recent.map((e) => (ok.has(e.id) ? { ...e, eventData: { ...e.eventData, confirmed: true } } : e)) };
}

let sharing: any = { telemetry: { orgs: ['TESTORG'], party: true, all: false }, bodycam: { enabled: true, orgs: [], allowLive: false }, location: { orgs: ['TESTORG'], party: true }, contracts: { orgs: ['TESTORG'], party: false }, status: { orgs: [], party: false }, spending: { orgs: [], party: false }, availableOrgs: ['TESTORG', 'WINGS'] };
const api: Record<string, unknown> = {
  eventPageLinks: async (asks: Array<{ kind: string; id: string }>) => Object.fromEntries(asks.map((a) => [`${a.kind}:${a.id}`, '/made-up'])),
  invoke: async (c: string) => (c === 'bodycam:get' ? { settings: { enabled: true, orgs: ['TESTORG'] } } : c === 'telemetry:get-settings' ? { telemetryShare: true, telemetryEnabled: true } : null),
  getSharing: async () => ({ ok: true, sharing }),
  setSharing: async (p: any) => ({ ok: true, sharing: (sharing = { ...sharing, ...p }) }),
  getSpending: spending,
  watchSpending: () => {},
  onSpendingChanged: () => () => {},
  answerShipService: async () => true,
  exportSpendingCsv: async (period: string) => ({ path: `C:\\Users\\you\\Documents\\voidlog-money-${period}-2026-12-19.csv` }),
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
const { default: Root } = view === 'stories' ? await import('./StoryPreview.vue') : view === 'sharing' ? await import('../../src/components/SharingSettings.vue') : view === 'spending' ? await import('../../src/pages/SpendingPage.vue') : view === 'sounds' ? await import('../../src/components/SoundPreferences.vue') : await import('../../src/pages/KillFeedPage.vue');
const app = createApp(Root);
for (const [k, c] of Object.entries(Icons)) app.component(k, c as any);
app.use(createPinia()).use(ElementPlus).mount('#app');
