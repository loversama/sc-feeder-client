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
  // for the heart's moving line, which builds its own drawing
  appendChild() {}, append() {}, remove() {}, replaceChildren() {},
  ownerDocument: { createElementNS: () => node('svg'), createElement: () => node('i') },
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
  patchProp: (el, key, _was, value) => void ((key === 'onClick' || key === 'aria-selected') && (el[key] = value)),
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
const answers = { api: null as unknown, frame: mine as unknown, worn: null as unknown, drawn: 0 };
let onKit: (k: unknown) => void = () => {};
let onCams: (w: unknown) => void = () => {};
// a picture of the person opened, for whoever asks for the cameras
const theirCam = { status: 'ready', people: [{ userId: 'them', org: 'TESTORG', username: 'Test_Ava', ship: '', ageMs: 1000, listedAt: Date.now(), image: 'data:image/png;base64,AA==', canLive: false, vitals: null }], self: null, stale: false };
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
g.createImageBitmap = async () => ({ width: 16, height: 9, close() {} });
g.document = { createElement: (tag: string) => node(tag), createElementNS: (_: string, tag: string) => node(tag), visibilityState: 'visible', addEventListener() {}, removeEventListener() {}, body: node('body'), querySelector: () => null };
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
      get: async () => answers.frame,
      lastWorn: async () => answers.worn,
      gear: async () => (answers.drawn++, null),
      onKit: (cb: typeof onKit) => ((onKit = cb), () => {}),
      onCams: (cb: typeof onCams) => ((onCams = cb), () => {}),
      cams: (on: boolean) => void (on && setImmediate(() => onCams(theirCam))),
      onPerson: (cb: typeof onPerson) => ((onPerson = cb), () => {}),
      kit: async () => ({ slots: { helmet: { cls: 'x', name: 'MINE-HELMET', lost: false } }, helmetAt: 'head', handFrom: null, lost: false, fullAt: null }),
      people: async () => [],
      popoutState: async () => ({ open: false, onTop: false }),
      // the body cam wall's way to the server: nobody there
      sitePage: async () => true,
      wall: { open: async () => ({ connected: false, selfId: null }), close() {}, get: async () => answers.api, bytes: async () => null, emit: async () => null, self: async () => null, onEvent: () => () => {} },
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
  assert.match(flying, /Flight No ship/);
  assert.match(flying, /Their events run along here\./);
});

test('a person picked with a tab about everybody pinned is shown, and Back returns to the tab', async () => {
  for (const [view, mark] of [['org', 'overview-org'], ['party', 'overview-party'], ['cams', 'Body cams']]) {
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

const tab = (p: { root: N }, label: string) => find(p.root, (n) => n.tag === 'button' && textOf(n).trim() === label)!;
const click = async (p: { root: N }, label: string) => ((tab(p, label).onClick as () => void)(), await settle());
const selected = (p: { root: N }) => ['Auto', 'Pilot', 'Crew', 'On foot', 'Org', 'Party'].filter((l) => tab(p, l)['aria-selected'] === true);

test('with someone opened the tabs switch their view, and Back returns to the list, not to your own page', async () => {
  const p = await mount('org', true, frame(ship));
  try {
    // Auto to begin with, and the rail says what is being shown
    assert.deepEqual(selected(p), ['Auto']);
    await click(p, 'Crew');
    await click(p, 'On foot');
    assert.deepEqual(selected(p), ['On foot']);
    assert.match(textOf(p.root), /Test_Ava/);
    await click(p, 'Back');
    assert.deepEqual(selected(p), ['Org']);
    assert.equal(store.get('telemetry.view'), 'org');
    assert.doesNotMatch(textOf(p.root), /Test_Ava/);
    assert.match(textOf(p.root), /Needs help/);
  } finally {
    p.done();
  }
});

test('signed out, the Party page asks you to sign in', async () => {
  answers.api = { status: 401, body: null };
  try {
    assert.match(await page('party', false), /Sign in to see your party/);
  } finally {
    answers.api = null;
  }
});

const theirs = { slots: { core: { cls: 'y', name: 'THEIR-CORE', lost: false } }, helmetAt: 'head', handFrom: null, lost: false, fullAt: null, injuries: {} };

test('their On foot page has their gear when they share it, and never yours', async () => {
  const shared = await page('foot', true, { ...frame(), kit: theirs });
  assert.match(shared, /Gear/);
  assert.match(shared, /THEIR-CORE/);
  assert.match(shared, /Timeline/);
  assert.doesNotMatch(shared, /MINE-|Last worn/);
  // not shared: the grey shape says so, and there is no list
  const not = await page('foot', true, frame());
  assert.match(not, /Gear not known/);
  assert.doesNotMatch(not.replace('Gear not known', ''), /THEIR-|MINE-|Gear/);
});

test('a hurt limb shows when nothing worn is known, on their page and on yours', async () => {
  // no figure can be drawn here: the list beside it says it (the coloured limb is in the preview's pictures)
  const hurt = { slots: {}, helmetAt: 'head', handFrom: null, lost: false, fullAt: null, injuries: { armL: { tier: 2, at: '' } } };
  const shared = await page('foot', true, { ...frame(), kit: hurt });
  assert.match(shared, /Left arm/);
  answers.frame = mine;
  const p = await mount('foot', false);
  try {
    onKit(hurt);
    await settle();
    assert.match(textOf(p.root), /Left arm/);
  } finally {
    onKit({ ...hurt, injuries: {} });
    p.done();
  }
});

test('your own On foot page with the game closed shows what you wore last, until there is something else', async () => {
  const worn = { at: Date.now(), kit: { ...theirs, slots: { core: { cls: 'z', name: 'KEPT-CORE', lost: false } } } };
  answers.frame = { ...mine, status: 'waiting_for_game', snapshot: {}, events: [], local: null, setup: { gameRunning: false } };
  answers.worn = worn;
  const p = await mount('foot', false);
  try {
    assert.match(textOf(p.root), /Last worn \d\d:\d\d/);
    assert.match(textOf(p.root), /KEPT-CORE/);
    // the account changes: the app forgets it and says so
    answers.worn = null;
    onKit({ ...theirs, slots: {} });
    await settle();
    assert.doesNotMatch(textOf(p.root), /KEPT-CORE|Last worn/);
  } finally {
    p.done();
    answers.frame = mine;
    answers.worn = null;
  }
});

test('a figure that could not be drawn is tried again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = await mount('foot', false);
  try {
    const first = answers.drawn;
    assert.ok(first > 0);
    assert.match(textOf(p.root), /Female/, 'the figure panel stays, with the drawn person in it');
    t.mock.timers.tick(29_000);
    await settle();
    assert.equal(answers.drawn, first);
    t.mock.timers.tick(1_000);
    await settle();
    assert.ok(answers.drawn > first);
  } finally {
    p.done();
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

test("in somebody's own row on the Crew view their camera's picture stands, not \"No signal\"", async () => {
  const p = await mount('crew', true, frame(ship));
  try {
    assert.match(textOf(p.root), /Test_Ava/);
    assert.doesNotMatch(textOf(p.root), /no signal/i);
  } finally {
    p.done();
  }
});

test('the docked page rests while its content is in a window of its own, and shows somebody opened from the feed', async () => {
  const api = g.window.voidlogTelemetry;
  const was = api.popoutState;
  let subscribed: boolean[] = [];
  api.popoutState = async () => ({ open: true, onTop: false });
  api.subscribe = (v: boolean) => void subscribed.push(v);
  api.unsubscribe = () => void subscribed.push(false);
  try {
    const resting = await mount('pilot', false);
    assert.match(textOf(resting.root), /open in its own window/);
    assert.doesNotMatch(textOf(resting.root), /MINE-PLACE|Flight/);
    assert.equal(subscribed.at(-1), false, 'no more updates are asked for');
    resting.done();
    const theirs = await page('pilot', true, frame(ship));
    assert.match(theirs, /Test_Ava/);
    assert.doesNotMatch(theirs, /open in its own window/);
  } finally {
    api.popoutState = was;
    delete api.subscribe;
    delete api.unsubscribe;
  }
});
