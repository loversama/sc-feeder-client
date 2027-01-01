/**
 * Browser preview of the whole Settings window with a fake IPC bridge, so every category can be
 * screenshotted and tested without the main process. Not shipped.
 *   ?gameparty=on|off   a server with the in-game party switch (absent: an older server)
 *   ?sharingorgs=0|3
 *   ?guest=1   signed out      ?show=sharing&highlight=location   as another window asking (settings:show)      ?bodycam=1   body-cam on, shared with an org, live view allowed
 * The bridge records every call in window.__calls; saves merge like the real IPC.
 */
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import ElementPlus from 'element-plus';
import 'element-plus/dist/index.css';
import * as ElementPlusIconsVue from '@element-plus/icons-vue';
import './settings-window.css';
import SettingsWindow from '../../src/components/SettingsWindow.vue';
import { PARTY_OVERLAY_DEFAULTS } from '../../electron/modules/overlay/party-overlay-settings';
import { displayInfo } from '../../electron/modules/linux-display';

const q = new URLSearchParams(location.search);
const guest = q.get('guest') === '1';
const bodycamOn = q.get('bodycam') === '1';
/** ?pending=1   a body cam switch-off the server has not confirmed */
/** ?linux=xwayland | wayland (native, VOIDLOG_WAYLAND=1) | notfound (the game was not found under Wine) */
const linux = q.get('linux');
const linuxRoot = '/home/player/Games/star-citizen/drive_c/Program Files/Roberts Space Industries/StarCitizen';
const minutesAgo = (m: number) => Date.now() - m * 60_000;

const invokeFixtures: Record<string, unknown> = {
  'displays:state': { on: true, problem: '', pairing: false, admin: true, waiting: [], displays: [{ id: 'd1', name: 'iCUE XENEON EDGE', addedAt: 1798700000000, connected: true, acts: true, everyone: true }, { id: 'd2', name: 'Desk display', addedAt: 1798700000000, connected: false, acts: false, everyone: false }] },
  'channels:get': {
    mode: 'root',
    root: 'C:/Program Files/Roberts Space Industries/StarCitizen',
    logPath: 'C:/Program Files/Roberts Space Industries/StarCitizen/LIVE/Game.log',
    active: 'LIVE',
    channels: [
      { name: 'LIVE', dir: '', logPath: '', hasLog: true, mtimeMs: minutesAgo(2), size: 1, active: true },
      { name: 'PTU', dir: '', logPath: '', hasLog: true, mtimeMs: minutesAgo(60 * 50), size: 1, active: false },
      { name: 'TECH-PREVIEW', dir: '', logPath: '', hasLog: false, mtimeMs: 0, size: 0, active: false },
    ],
  },
  ...(linux === 'notfound' ? { 'channels:get': { mode: 'single', root: '', logPath: `${linuxRoot}/LIVE/Game.log`, active: null, channels: [], notFound: true } } : {}),
  'telemetry:get-settings': { telemetryEnabled: true, telemetryShare: true, telemetryShareBalance: false, overlayEnabled: false, overlayAlwaysShow: false, overlayHotkey: 'CommandOrControl+Alt+O', logDiffEnabled: true, telemetryRecord: true },
  'telemetry:user-cfg-status': {
    path: 'C:/Games/StarCitizen/LIVE/user.cfg', exists: true, enabled: true,
    channels: [
      { channel: 'LIVE', active: true, path: 'C:/Program Files/Roberts Space Industries/StarCitizen/LIVE/user.cfg', exists: true, enabled: true },
      { channel: 'PTU', active: false, path: 'C:/Program Files/Roberts Space Industries/StarCitizen/PTU/user.cfg', exists: false, enabled: false },
    ],
  },
  'telemetry:get-state': {
    telemetry: { status: 'connected', address: '127.0.0.1:2942', fps: 30, frames: 18234, lastError: null, logHints: { cfgEnabled: true }, schemaBuild: '5.0.205.12345' },
    gameRunning: true, gameDetection: { via: 'process check', message: null },
    sharing: { counters: { telemetrySnapshots: 1840, telemetryEvents: 92 }, serverConnected: true },
    recording: { active: true, file: 'C:/Users/Player/AppData/Roaming/voidlog/telemetry/2026-12-20_19-02.log' },
    logDiff: { current: { build: { fileVersion: '5.0.205' }, lines: 48211, signatures: 612 }, baseline: { build: { fileVersion: '5.0.204' }, source: 'previous Game.log' }, counts: { added: 14, notSeen: 3, common: 595 }, lostPatterns: [] },
  },
  'party-overlay:get-settings': { ...PARTY_OVERLAY_DEFAULTS },
  'party-overlay:displays': [
    { id: 2528732444, label: 'DELL U2723QE', width: 2560, height: 1440, primary: true },
    { id: 2779098405, label: 'XENEON EDGE', width: 2560, height: 720, primary: false },
  ],
  'party-overlay:status': {
    status: 'live', message: null, source: { scope: 'org', id: 'VOID', label: '[VOID] Voidrunners' }, party: null, selfId: null, online: 3,
    sections: [{ source: { scope: 'org', id: 'VOID', label: '[VOID] Voidrunners' }, online: 3 }],
  },
  'party-overlay:orgs': [
    { tag: 'VOID', name: 'Voidrunners', primary: true },
    { tag: 'WING', name: 'Wingmen', primary: false },
  ],
  'bodycam:get': bodycamOn
    ? { settings: { enabled: true, orgs: ['VOID'], intervalSec: 5, allowLive: true }, online: true, server: { ok: true, enabled: true, availableOrgs: ['VOID', 'WING'] }, offNotConfirmed: q.get('pending') === '1', status: { state: 'sharing', lastSentAt: Date.now() - 4000, framesSent: 212, lastBytes: 48000 }, live: { state: 'idle', viewers: 0, framesSent: 0 }, gameRunning: true }
    : { settings: { enabled: false, orgs: [], intervalSec: 5, allowLive: false }, server: { ok: true, enabled: true, availableOrgs: ['VOID', 'WING'] } },
  'updates:get': { state: 'latest', checkedAt: Date.now() - 10 * 60_000 },
  'app:display-info': linux
    ? displayInfo('linux', { WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0', ...(linux === 'wayland' ? { VOIDLOG_WAYLAND: '1' } : {}) }, linux === 'wayland' ? ['voidlog'] : ['voidlog', '--ozone-platform=x11'])
    : displayInfo('win32', {}, []),
  'updates:releases': q.get('releases') === 'none' ? null : [
    { version: '0.3.17-alpha', publishedAt: '2026-12-19T12:00:00Z', lines: [{ kind: 'heading', text: 'Map' }, { kind: 'item', text: 'A made-up change to the map.' }, { kind: 'text', text: 'What you share stays as you set it.' }] },
    { version: '0.3.16-alpha', publishedAt: '2026-12-18T12:00:00Z', lines: [{ kind: 'item', text: 'An older made-up change.' }] },
  ],
  'get-startup-status': { enabled: true },
  'window-places:get': true,
  'window-places:set': true,
};

const sharing = {
  ...(q.get('gameparty') ? { gameParty: q.get('gameparty') === 'on' } : {}),
  // ?sharingorgs=0|3 : only the party, or three orgs, one with a long tag
  availableOrgs: q.get('sharingorgs') === '0' ? [] : q.get('sharingorgs') === '3' ? ['VOID', 'WING', 'EXTRAORDINARILY'] : ['VOID', 'WING'],
  gear: { orgs: [], party: true },
  telemetry: { orgs: ['VOID'], party: true, all: false },
  location: { orgs: ['VOID'], party: false },
  contracts: { orgs: [], party: false },
  status: { orgs: ['VOID'], party: true },
  spending: { orgs: [], party: false },
  bodycam: { enabled: true, orgs: [], allowLive: false, party: false, partyLive: false },
};

const direct: Record<string, unknown> = {
  getLogPath: 'C:/Program Files/Roberts Space Industries/StarCitizen/LIVE',
  getLastLoggedInUser: 'Test_Pilot',
  getNotificationSettings: true,
  getFetchProfileData: true,
  getSoundEffects: true,
  getApiSettings: { offlineMode: false },
  getCsvLogPath: 'C:/Users/Player/Documents/Kill-Log.csv',
  getLaunchOnStartup: true,
  getAppVersion: '0.3.17-alpha',
  getGuestModeStatus: guest,
  authGetStatus: { isAuthenticated: !guest, username: guest ? null : 'Test_Pilot' },
  getProfile: guest ? null : { username: 'Test_Pilot', rsiHandle: 'Test_Pilot', rsiMoniker: 'Test Pilot', avatar: '', roles: ['user'] },
  getLocationState: {
    currentLocation: 'Stanton_ArcCorp_Area18',
    historyCount: 3,
    locationHistory: [
      { timestamp: new Date(minutesAgo(30)).toISOString(), location: 'Stanton_Crusader_Orison', source: 'zone' },
      { timestamp: new Date(minutesAgo(12)).toISOString(), location: 'Stanton_Quantum', source: 'quantum' },
      { timestamp: new Date(minutesAgo(2)).toISOString(), location: 'Stanton_ArcCorp_Area18', source: 'zone' },
    ],
  },
  resolveEntity: null,
  checkLogBackupsAvailable: { available: true, fileCount: 42, newFileCount: 3, backupsPath: 'C:/StarCitizen/LIVE/logbackups' },
  getBackupScanStatus: { status: 'idle', currentFile: '', currentFileIndex: 0, totalFiles: 0, bytesProcessed: 0, totalBytes: 0, newFiles: 0, skippedFiles: 0 },
  getSoundPreferences: { enabled: true, eventSounds: { crash: { type: 'custom', path: 'C:/Sounds/my-crash-sound.wav', volume: 0.7 } } },
  getSharing: { ok: !guest, reason: guest ? 'signed-out' : undefined, sharing },
  setSharing: { ok: true, sharing },
  stopSharing: { ok: true, sharing },
  getResourcePath: '',
};

const calls: Array<{ channel: string; arg: unknown }> = [];
(window as any).__calls = calls;
const target: Record<string, unknown> = {
  // As the app's handler: answers with what it saved.
  setNotificationSettings: async (value: boolean) => {
    calls.push({ channel: 'setNotificationSettings', arg: value });
    return value;
  },
  // Saves merge like the server does, so a switch stays where it was put.
  setSharing: async (patch: Record<string, unknown>) => {
    // as the real bridge: what cannot be copied to the main process (a reactive list) never leaves the page
    patch = structuredClone(patch);
    calls.push({ channel: 'setSharing', arg: patch });
    // one level deeper too: a party box names no orgs, and the server keeps them
    for (const [key, v] of Object.entries(patch)) (sharing as any)[key] = typeof v === 'object' ? { ...(sharing as any)[key], ...(v as object) } : v;
    return { ok: true, sharing: { ...sharing } };
  },
  invoke: async (channel: string, arg?: unknown) => {
    arg = structuredClone(arg);
    calls.push({ channel, arg });
    if (channel === 'party-overlay:set-settings' || channel === 'telemetry:set-settings') {
      const key = channel === 'telemetry:set-settings' ? 'telemetry:get-settings' : 'party-overlay:get-settings';
      invokeFixtures[key] = { ...(invokeFixtures[key] as object), ...(arg as object) };
      return invokeFixtures[key];
    }
    if (channel === 'bodycam:set-settings') {
      const b = invokeFixtures['bodycam:get'] as any;
      b.settings = { ...b.settings, ...(arg as object) };
      return b;
    }
    return invokeFixtures[channel] ?? null;
  },
};
// Every other bridge method: onX subscribes (returns an unsubscribe), anything else answers from `direct`.
(window as any).logMonitorApi = new Proxy(target, {
  get(t, name: string) {
    if (name in t) return t[name];
    if (/^on[A-Z]/.test(name)) return () => () => undefined;
    if (/^remove/.test(name)) return () => undefined;
    return async (arg?: unknown) => {
      arg = structuredClone(arg);
      calls.push({ channel: name, arg });
      if (/^set/.test(name) && !(name in direct)) return true;
      return direct[name] ?? null;
    };
  },
});

// settings:show from another window (the map's question): ?show=<category>&highlight=<column>.
(window as any).ipcRenderer = {
  on: (channel: string, fn: (e: unknown, a: unknown) => void) => {
    if (channel === 'settings:show' && q.get('show')) setTimeout(() => fn(null, { category: q.get('show'), highlight: q.get('highlight') ?? '' }), 300);
  },
  off: () => undefined,
};

const app = createApp(SettingsWindow);
for (const [key, component] of Object.entries(ElementPlusIconsVue)) app.component(key, component);
app.use(createPinia()).use(ElementPlus).mount('#app');
