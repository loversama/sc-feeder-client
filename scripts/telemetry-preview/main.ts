/**
 * ?scene=flight|quantum|foot|damaged|dead|nogame|…  &view=pilot|crew|…  &play=20 (frames a second)
 * Body cams (view=cams): &cams=ready|empty|signed-out|disabled|no-orgs|offline  &camlive=live|stall|ended|connecting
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
  g.strokeStyle = 'rgba(255,255,255,.25)';
  g.strokeRect(110, 50, 100, 80);
  g.fillStyle = 'rgba(255,255,255,.7)';
  g.font = '600 15px sans-serif';
  g.fillText(label, 14, 160);
  return c.toDataURL('image/jpeg', 0.7);
};
const camMode = q.get('cams') ?? 'ready';
const at = Date.now();
const camPeople =
  camMode === 'ready'
    ? [
        { userId: 'c1', org: 'TESTORG', username: 'Test_Ava', ship: 'Cutlass Black', ageMs: 3000, listedAt: at, image: shot('TEST CAM 1', 200), canLive: true },
        { userId: 'c2', org: 'TESTORG', username: 'Test_Bo', ship: '', ageMs: 12_000, listedAt: at, image: shot('TEST CAM 2', 20), canLive: false },
        { userId: 'c3', org: 'WINGS', username: 'Test_Cy', ship: 'Gladius', ageMs: 41_000, listedAt: at, image: shot('TEST CAM 3', 120), canLive: true },
        { userId: 'c4', org: 'WINGS', username: 'Test_Dee', ship: 'Prospector', ageMs: 7000, listedAt: at, image: null, canLive: true },
      ]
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
(window as any).__camCalls = [] as string[];

window.voidlogTelemetry = {
  cams: (v: boolean) => {
    (window as any).__camCalls.push(`cams:${v}`);
    if (v) setTimeout(() => onCams(camWall as any), 50);
    if (v && camLiveMode) setTimeout(() => startLive('c1'), 80);
  },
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
