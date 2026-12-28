/** The real party overlay entry with a made-up bridge: window.__run(people) pushes state like the main process. */
import { partyView } from '../../shared/overlay/party-view';
import { previewRoster } from '../../scripts/overlay-preview/fixtures';

let onState: (s: any) => void = () => {};
let onLive: (l: any) => void = () => {};
(window as any).__heights = 0;
(window as any).partyOverlayApi = {
  onState: (cb: typeof onState) => ((onState = cb), () => {}),
  onLive: (cb: typeof onLive) => ((onLive = cb), () => {}),
  reportHeight: () => (window as any).__heights++,
};
const names = ['Test_Me', 'Test_Ava', 'Test_Bo', 'Test_Cy', 'Test_Dee'];
let timers: ReturnType<typeof setInterval>[] = [];
(window as any).__run = (people: number, hz = 4, effects = 'on') => {
  timers.forEach(clearInterval);
  let n = 0;
  const push = () => {
    n++;
    const members = names.slice(0, people).map((name, i) => ({ userId: i ? `u${i}` : 'me', name, status: 'ship', health: 90 - ((n + i * 7) % 30), o2: 100, shipKey: '1', crewRole: i ? 'TURRET' : 'PILOT' }));
    const section = { source: { scope: 'party', id: 'g1', label: 'Party' }, selfId: 'me', layout: null, roster: { scope: 'party', id: 'g1', generatedAt: new Date().toISOString(), ships: [{ ...previewRoster.ships[0], key: '1', hull: 90 - (n % 40) }], members } } as any;
    onState({ status: 'live', partySection: section, view: partyView(section, null, [], Date.now()), orgOn: false, sections: [], source: null, roster: null, layout: null, selfId: 'me', compact: false, effects });
  };
  push();
  if (hz) timers = [setInterval(push, 1000 / hz), setInterval(() => onLive({ own: null, trips: {} }), 500)];
};
(window as any).__off = () => (timers.forEach(clearInterval), onState({ status: 'off' }));
void import('../../src/party-overlay-main');
