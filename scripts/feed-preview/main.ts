import { createApp } from 'vue';
import { createPinia } from 'pinia';
import ElementPlus from 'element-plus';
import 'element-plus/dist/index.css';
import * as Icons from '@element-plus/icons-vue';
import '../../src/style.css';

const events = await (await fetch('./events.json')).json();
const pretty = (id: string) => id.replace(/^(ORIG|CRUS|RSI|AEGS|DRAK|ANVL|MISC|GAMA)_/, '').replace(/_/g, ' ');
const api: Record<string, unknown> = {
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
const { default: Root } = view === 'sounds' ? await import('../../src/components/SoundPreferences.vue') : await import('../../src/pages/KillFeedPage.vue');
const app = createApp(Root);
for (const [k, c] of Object.entries(Icons)) app.component(k, c as any);
app.use(createPinia()).use(ElementPlus).mount('#app');
