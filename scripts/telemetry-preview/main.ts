/**
 * ?scene=flight|quantum|foot|damaged|dead|nogame|…  &view=pilot|crew|…  &play=20 (frames a second)
 * Body cams (view=cams): &cams=ready|empty|signed-out|disabled|no-orgs|offline &n=1|4|10 &dead=1 &downed=1
 *   &camlive=live|stall|ended|connecting
 * Org / Party (view=org|party): &roster=ready|empty|signed-out|no-orgs|no-access|no-party|offline|server-error|stale &orgs=1
 * (made-up players; the pictures are drawn here, never real ones)
 */
import { createApp, h } from 'vue';
import '../../src/style.css';
import type { VoidlogTelemetryApi } from '../../src/types/telemetry-page';
import { startScene } from './scenes';

const q = new URLSearchParams(location.search);
localStorage.clear();
if (q.get('view')) localStorage.setItem('telemetry.view', q.get('view')!);
const { feed } = startScene(q.get('scene') ?? 'flight', { play: Number(q.get('play')) || undefined });
let onFrame: Parameters<VoidlogTelemetryApi['onFrame']>[0] = () => {};
let onCams: (w: any) => void = () => {};
const people = q.get('people') ? [{ userId: 'u1', username: 'TestPilot', org: 'TESTORG', ship: 'Cutlass Black', receivedAt: new Date().toISOString() }] : [];
// ---- body cams (made-up) ----
const shot = (label: string, hue: number) => {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 180;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 320, 180);
  grd.addColorStop(0, `hsl(${hue} 45% 22%)`);
  grd.addColorStop(1, `hsl(${hue + 40} 40% 8%)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, 320, 180);
  // a made-up cockpit-ish scene: horizon, a frame and a few lights (no text: the card burns in its own)
  g.fillStyle = 'rgba(255,255,255,.08)';
  g.fillRect(0, 110 + (label.length % 5) * 4, 320, 70);
  g.strokeStyle = 'rgba(255,255,255,.35)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 180); g.lineTo(70, 95); g.lineTo(250, 95); g.lineTo(320, 180);
  g.stroke();
  g.fillStyle = 'rgba(255,220,160,.8)';
  for (let i = 0; i < 4; i++) g.fillRect(120 + i * 22, 140, 8, 4);
  return c.toDataURL('image/jpeg', 0.7);
};
const camMode = q.get('cams') ?? 'ready';
const at = Date.now();
// ?n=1|4|10 cams (default 4); ?dead=1 / ?downed=1 put Test_Bo / Test_Cy in that state; Test_Dee shares no vitals
const camN = Number(q.get('n')) || 4;
const NAMES = ['Test_Ava', 'Test_Bo', 'Test_Cy', 'Test_Dee', 'Test_Eli', 'Test_Fen', 'Test_Gus', 'Test_Hal', 'Test_Ivy', 'Test_Jo', 'Test_Kit', 'Test_Lux'];
const SHIPS = ['Cutlass Black', '', 'Gladius', 'Prospector', 'Arrow', '', 'Vulture', 'C2 Hercules', '', 'Cutlass Black', 'Avenger Titan', ''];
const vit = (i: number) => {
  if (i === 3) return null;
  const condition = q.get('dead') && i === 1 ? 'dead' : q.get('downed') && i === 2 ? 'downed' : 'ok';
  return {
    condition, conditionAt: null, health: condition === 'dead' ? 0 : condition === 'downed' ? 14 : 100 - i * 7, oxygen: 100 - i * 3,
    heartRate: condition === 'dead' ? null : condition === 'downed' ? 148 : 68 + i * 6, status: SHIPS[i] ? 'In ship' : 'On foot', ship: SHIPS[i], role: SHIPS[i] ? (i % 2 ? 'Turret' : 'Pilot') : '', signal: 'ok',
  } as any;
};
const camPeople =
  camMode === 'ready'
    ? Array.from({ length: camN }, (_, i) => ({
        userId: `c${i + 1}`, org: i % 3 ? 'WINGS' : 'TESTORG', username: NAMES[i % NAMES.length], ship: SHIPS[i % SHIPS.length], ageMs: 3000 + i * 4000, listedAt: at,
        image: i === 3 && camN === 4 ? null : shot(`TEST CAM ${i + 1}`, (i * 47) % 360), canLive: i !== 1, vitals: vit(i),
      }))
    : [];
const camWall = { status: (camMode === 'empty' ? 'ready' : camMode) as any, people: camPeople, self: { sharing: true, live: q.get('selflive') === '1', viewers: 2, stoppedOnWebsite: false }, stale: false };
const camLiveMode = q.get('camlive');
let sendLive: (l: any) => void = () => {};
let liveTimer: ReturnType<typeof setInterval> | null = null;
const startLive = (userId: string) => {
  if (liveTimer) clearInterval(liveTimer);
  if (camLiveMode === 'connecting') return sendLive({ userId, status: 'connecting', image: null, lastFrameAt: null, message: '' });
  if (camLiveMode === 'ended') return sendLive({ userId, status: 'ended', image: null, lastFrameAt: null, message: 'They stopped sharing.' });
  let n = 0;
  const push = () => sendLive({ userId, status: 'live', image: shot(`LIVE ${++n}`, 260), lastFrameAt: camLiveMode === 'stall' ? Date.now() - 10_000 : Date.now(), message: '' });
  push();
  if (camLiveMode !== 'stall') liveTimer = setInterval(push, 500);
};
// ---- org / party (made-up) ----
const rosterMode = q.get('roster') ?? 'ready';
let onRoster: (r: any) => void = () => {};
const rosterOf = (kind: 'org' | 'party', tag: string) => {
  const shown = rosterMode === 'ready' || rosterMode === 'stale';
  const card = (i: number, x: object = {}) => ({ id: `${kind}${i}`, name: NAMES[i], canOpen: kind === 'org', live: true, condition: 'ok', status: SHIPS[i] ? 'In ship' : 'On foot', ship: SHIPS[i], role: SHIPS[i] ? (i % 2 ? 'Turret' : 'Pilot') : '', health: 100 - i * 9, oxygen: 100 - i * 4, heartRate: kind === 'org' ? 70 + i * 5 : null, hull: SHIPS[i] ? 96 - i * 8 : null, shields: SHIPS[i] ? 88 - i * 11 : null, signal: 'ok', ...x });
  const people = kind === 'org'
    ? [card(0), card(1, { condition: 'downed', health: null, heartRate: 148 }), card(2), card(3, { signal: 'warn' }), card(4), card(5, { condition: 'dead', health: 0 }), card(6)]
    : [card(0), card(2), card(1), card(8, { live: false, status: '', health: null, oxygen: null })];
  const orgs = kind === 'org' ? [{ tag: 'TESTORG', name: 'Test Organization' }, { tag: 'WINGS', name: 'Made-up Wings' }].slice(0, Number(q.get('orgs')) || 2) : [];
  const bare = ['signed-out', 'no-orgs', 'no-party'].includes(rosterMode);
  const org = orgs.find((o) => o.tag === tag) ?? orgs[0];
  return { kind, status: rosterMode === 'empty' || rosterMode === 'ready' ? 'ready' : rosterMode === 'stale' ? 'offline' : rosterMode, httpStatus: rosterMode === 'server-error' ? 503 : undefined, orgs: bare ? [] : orgs, tag: bare ? '' : (org?.tag ?? ''), title: bare ? '' : (org?.name ?? 'Test party'), people: shown ? people : [], stale: rosterMode === 'stale' };
};
(window as any).__camCalls = [] as string[];

window.voidlogTelemetry = {
  cams: (v: boolean) => {
    (window as any).__camCalls.push(`cams:${v}`);
    if (v) setTimeout(() => onCams(camWall as any), 50);
    if (v && camLiveMode) setTimeout(() => startLive('c1'), 80);
  },
  roster: (kind, tag) => void (kind && setTimeout(() => onRoster(rosterOf(kind, tag)), 30)),
  onRoster: (cb: any) => ((onRoster = cb), () => {}),
  onCams: (cb: any) => ((onCams = cb), () => {}),
  onCamLive: (cb: any) => ((sendLive = cb), () => {}),
  camWatch: async (userId: string) => startLive(userId),
  camUnwatch: async () => {
    if (liveTimer) clearInterval(liveTimer);
    sendLive(null);
  },
  get: async () => structuredClone(feed.snapshot()),
  subscribe: (v) => feed.subscribe(1, (f) => onFrame(structuredClone(f)), v),
  unsubscribe: () => feed.unsubscribe(1),
  onFrame: (cb) => ((onFrame = cb), () => {}),
  open: async () => true,
  takePending: async () => null,
  onShow: () => () => {},
  live: async () => true,
  onLive: () => () => {},
  people: async () => people,
  watch: async () => {},
  onPerson: () => () => {},
  popout: async () => true,
  popoutState: async () => ({ open: false, onTop: false }),
  setOnTop: async (on) => on,
  onPopoutChanged: () => () => {},
};
(window as any).logMonitorApi = { invoke: async () => ({ ok: true }) };
(window as any).__feed = feed;

const { default: TelemetryPage } = await import('../../src/telemetry/TelemetryPage.vue');
createApp({ render: () => h('div', { style: 'height:100vh' }, [h(TelemetryPage, { active: true })]) }).mount('#app');
document.documentElement.dataset.ready = '1';
