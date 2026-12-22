/**
 * The whole Telemetry page with somebody else open: it speaks of them, never of "you", and shows nothing of your own.
 * Rendered for real into a tree of plain objects (no DOM): built by person-page.vite.ts, run with node --test.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRenderer, h, nextTick } from 'vue';

type N = { tag: string; text: string; kids: N[]; up: N | null; [k: string]: unknown };
const node = (tag: string, text = ''): N => ({
  tag, text, kids: [], up: null,
  clientWidth: 1280, clientHeight: 720, offsetWidth: 1280, offsetHeight: 720,
  style: {}, classList: { add() {}, remove() {}, contains: () => false },
  addEventListener() {}, removeEventListener() {}, setAttribute() {}, contains: () => false,
  getBoundingClientRect: () => ({ top: 0, left: 0, right: 1280, bottom: 720, width: 1280, height: 720 }),
  getContext: () => null,
});
const take = (n: N) => n.up && (n.up.kids.splice(n.up.kids.indexOf(n), 1), (n.up = null));
const renderer = createRenderer<N, N>({
  insert: (el, parent, anchor) => {
    take(el);
    el.up = parent;
    parent.kids.splice(anchor ? parent.kids.indexOf(anchor) : parent.kids.length, 0, el);
  },
  remove: (el) => void take(el),
  createElement: (tag) => node(tag),
  createText: (t) => node('#text', t),
  createComment: () => node('#comment'),
  setText: (n, t) => (n.text = t),
  setElementText: (el, t) => {
    el.kids = [];
    el.text = t;
  },
  parentNode: (n) => n.up,
  nextSibling: (n) => n.up?.kids[n.up.kids.indexOf(n) + 1] ?? null,
  // clicks are all a test needs of the properties
  patchProp: (el, key, _was, value) => void (key === 'onClick' && (el.onClick = value)),
  querySelector: () => g.document.body,
  insertStaticContent: (html, parent, anchor) => {
    const n = node('#static', html.replace(/<[^>]*>/g, ' '));
    n.up = parent;
    parent.kids.splice(anchor ? parent.kids.indexOf(anchor) : parent.kids.length, 0, n);
    return [n, n];
  },
});
const textOf = (n: N): string => [n.tag === '#comment' ? '' : n.text, ...n.kids.map(textOf)].filter(Boolean).join(' ');

const store = new Map<string, string>();
let onPerson: (f: unknown) => void = () => {};
const at = new Date().toISOString();
// everything of your own carries a mark that must not turn up on somebody else's page
const mine = {
  status: 'streaming', at: Date.now(), lastFrameAt: Date.now(), fps: 10, channel: 'LIVE',
  snapshot: { actor: { state: { uec_balance: 7654321 }, vitals: {} } },
  events: [{ id: 'm', type: 'mine_thing', at, severity: 'alert', summary: 'MINE-EVENT' }],
  trend: [],
  local: {
    where: { path: [{ name: 'Stanton' }, { name: 'MINE-PLACE' }], law: '', armistice: false },
    crime: 4, contract: { title: 'MINE-CONTRACT', from: '', step: 'MINE-STEP', done: 0, total: 1, endsAt: null }, lastShip: null, trip: { stage: 'travelling', destination: 'MINE-DEST' },
  },
  setup: {},
};
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
g.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {}, body: node('body'), querySelector: () => null };
g.ResizeObserver = class { observe() {} disconnect() {} };
g.IntersectionObserver = class { observe() {} disconnect() {} };
g.Image = class { src = ''; decode = async () => {}; };
g.requestAnimationFrame = () => 0;
g.cancelAnimationFrame = () => {};
g.window = {
  matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
  addEventListener() {}, removeEventListener() {},
  voidlogTelemetry: new Proxy(
    {
      get: async () => mine,
      onPerson: (cb: typeof onPerson) => ((onPerson = cb), () => {}),
      kit: async () => ({ slots: { helmet: { cls: 'x', name: 'MINE-HELMET', lost: false } }, helmetAt: 'head', handFrom: null, lost: false, fullAt: null }),
      people: async () => [],
      popoutState: async () => ({ open: false, onTop: false }),
      // the body cam wall's way to the server: nobody there
      wall: { open: async () => ({ connected: false, selfId: null }), close() {}, get: async () => null, bytes: async () => null, emit: async () => null, self: async () => null, onEvent: () => () => {} },
    } as Record<string, unknown>,
    // whatever else the page calls: nothing to answer
    { get: (t, k: string) => t[k] ?? (k.startsWith('on') ? () => () => {} : async () => null) },
  ),
};

const { sharedSnapshot } = await import('../telemetry/shared-frame');
const { default: TelemetryPage } = await import('../../src/telemetry/TelemetryPage.vue');
const person = { userId: 'them', username: 'Test_Ava', org: 'TESTORG', ship: '', receivedAt: at };
const ship = { state: { class_name: 'AEGS_Gladius', name: 'AEGS_Gladius', health: 0.9, shields: { level: 1, faces: [1] } } };
const frame = (vehicle?: unknown) => ({
  ok: true, person,
  live: { userId: 'them', username: 'Test_Ava', clientId: '', capturedAt: at, receivedAt: at, snapshot: { actor: { state: {}, vitals: {} }, ...(vehicle ? { vehicle } : {}) } },
  events: [],
});
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
  await nextTick();
};

async function mount(view: string, open: boolean, answer?: unknown) {
  store.clear();
  store.set('telemetry.view', view);
  const root = node('root');
  const app = renderer.createApp({ render: () => h(TelemetryPage, { active: true, openPlayer: open ? person : null }) });
  const warned: string[] = [];
  app.config.warnHandler = (m) => void warned.push(m);
  app.mount(root);
  await settle();
  if (answer) onPerson(answer);
  await settle();
  return { root, done: () => (app.unmount(), assert.deepEqual(warned, [])) };
}
async function page(view: string, open: boolean, answer?: unknown): Promise<string> {
  const p = await mount(view, open, answer);
  const text = textOf(p.root);
  p.done();
  return text;
}
const find = (n: N, ok: (n: N) => boolean): N | undefined => (ok(n) ? n : n.kids.map((k) => find(k, ok)).find(Boolean));

const YOU = /\b(you|your|yours|you're)\b/i;
const VIEWS = ['auto', 'pilot', 'crew', 'foot', 'minimal', 'log', 'org', 'party', 'cams'];
const STATES: Record<string, unknown> = {
  'in a ship': frame(ship),
  'on foot': frame(),
  waiting: undefined,
  gone: { ok: false, reason: 'not-live', person },
  'gone from the party': { ok: false, reason: 'not-live', person: { ...person, org: '' } },
  denied: { ok: false, reason: 'no-access', person },
  offline: { ok: false, reason: 'offline', person },
};

test("somebody else's page never says \"you\" and shows nothing of yours", async () => {
  for (const [state, answer] of Object.entries(STATES))
    for (const view of VIEWS) {
      const text = await page(view, true, answer);
      const where = `${state}, ${view} view`;
      assert.match(text, /Test_Ava/, where);
      assert.doesNotMatch(text, YOU, where);
      assert.doesNotMatch(text, /MINE-|7,654,321|7654321|CrimeStat \d/, where);
    }
});

test('the checks above see the page: your own has your words and your things', async () => {
  const text = await page('pilot', false);
  assert.match(text, /MINE-PLACE/);
  assert.match(text, /7,654,321/);
  assert.match(text, /MINE-EVENT/);
  const flying = await page('pilot', true, frame());
  assert.match(flying, /No flight data right now\./);
  assert.match(flying, /Their events run along here\./);
});

test('a person picked with a tab about everybody pinned is shown, and Back returns to the tab', async () => {
  for (const [view, mark] of [['org', 'roster-org'], ['party', 'roster-party'], ['cams', 'Body cams']]) {
    const p = await mount(view, true, frame(ship));
    // unmounted even when a check fails: the page's timers would keep the test process alive
    try {
      assert.match(textOf(p.root), /Their events run along here\./, view);
      assert.ok(!textOf(p.root).includes(mark), view);
      (find(p.root, (n) => n.tag === 'button' && textOf(n).trim() === 'Back')!.onClick as () => void)();
      await settle();
      const back = textOf(p.root);
      assert.ok(!back.includes('Test_Ava'), view);
      // the wall is the page again: none of the instruments
      assert.doesNotMatch(back, /Vitals|Flight/, view);
    } finally {
      p.done();
    }
  }
});

test('numbers from somebody else\'s row are never shown with all their decimals', async () => {
  // the recorded session, with the tail a float has on the wire on everything that is not a whole number
  const long = (x: any): any =>
    typeof x === 'number' ? (Number.isInteger(x) ? x : x + 0.000207946777344) : Array.isArray(x) ? x.map(long) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, long(v)])) : x;
  const snapshot = long(sharedSnapshot());
  snapshot.actor.vitals.heart_rate = 62.552207946777344;
  const answer = { ok: true, person, live: { userId: 'them', username: 'Test_Ava', clientId: '', capturedAt: at, receivedAt: new Date().toISOString(), snapshot }, events: [] };
  const seen: string[] = [];
  for (const view of VIEWS) {
    const text = await page(view, true, answer);
    assert.doesNotMatch(text, /\d\.\d{3,}/, view);
    seen.push(text);
  }
  assert.match(seen.join(' '), /63 bpm/);
});
