/** The gear model loader, against a made-up server. The "models" here are a few random bytes. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createGearModels, localGearModels } from '../../electron/modules/gear-models';
import { createWikiIndex, isGearPage } from '../../electron/modules/wiki-index';
import { gearSet, wantedClasses, BODY_CLASS, HEAD_CLASS, STAND_IN, type ServerGearItem } from '../../shared/telemetry/gear-set';

const bytes = (s: string) => new TextEncoder().encode(s);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const file = (mesh: string, body: 'm' | 'f' | 'shared', content: string, variant = 'lod0') => ({
  body,
  variant,
  url: `/api/gear-models/f/${mesh}.${variant}.${sha(content).slice(0, 12)}.bin`,
  type: 'application/octet-stream',
  bytes: content.length,
  sha256: sha(content),
});
const helmet: ServerGearItem = { slot: 'helmet', paint: ['112233'], files: [file('helm', 'm', 'male helmet'), file('helm', 'f', 'female helmet')] };
const rifle: ServerGearItem = { slot: 'primary', files: [file('gun', 'shared', 'a rifle')] };
const body: ServerGearItem = { slot: 'body', files: [file('body_m', 'm', 'bare m'), file('body_f', 'f', 'bare f')] };
const KNOWN: Record<string, ServerGearItem> = { made_up_helmet: helmet, made_up_rifle: rifle, body };
const CONTENT = ['male helmet', 'female helmet', 'a rifle', 'bare m', 'bare f'];
const nameOf = (f: { url: string }) => f.url.split('/').pop()!;

const head: ServerGearItem = { slot: 'body', files: [file('body_m', 'm', 'head m'), file('body_f', 'f', 'head f')] };

function server(change: { status?: number; down?: boolean; content?: (s: string) => string; known?: Record<string, ServerGearItem>; gone?: string[] } = {}) {
  const known = change.known ?? KNOWN;
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    asked.push(url);
    if (change.down) throw new Error('no network');
    if (change.status) return new Response('', { status: change.status });
    const u = new URL(url);
    if (u.pathname.startsWith('/api/gear-models/f/')) {
      const name = u.pathname.split('/').pop()!;
      const content = [...CONTENT, 'head m', 'head f'].find((c) => name.includes(sha(c).slice(0, 12)) && !change.gone?.includes(c));
      return content ? new Response(bytes(change.content?.(content) ?? content)) : new Response('', { status: 404 });
    }
    const classes = u.searchParams.get('classes')!.split(',');
    assert.ok(classes.length <= 32);
    return Response.json({ items: Object.fromEntries(classes.filter((c) => known[c]).map((c) => [c, known[c]])) });
  }) as unknown as typeof fetch;
  return { asked, fetcher };
}

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'gear-'));
const make = (dir: string, s: ReturnType<typeof server>, warnings: string[] = []) =>
  createGearModels({ base: 'https://example.invalid/', dir, warn: (m) => warnings.push(m), fetch: s.fetcher });

test('asks for the bodies and the stand-in too, each class once, and nothing that is not a class', () => {
  assert.deepEqual(wantedClasses(['Made_Up_Helmet', 'made_up_helmet', 'a b', '../x', 5, null]), [BODY_CLASS, HEAD_CLASS, STAND_IN, 'made_up_helmet']);
});

test('the server answer becomes the figure set: shared meshes, bodies apart, odd addresses dropped', () => {
  const odd = { slot: 'core', files: [{ ...file('x', 'm', 'x'), url: '/api/gear-models/f/../../secret' }] };
  const set = gearSet(new Map(Object.entries({ ...KNOWN, odd_core: odd })));
  assert.deepEqual(Object.keys(set.bodies).sort(), ['f', 'm']);
  assert.equal(set.items.made_up_rifle.files.s?.file, nameOf(rifle.files[0]));
  assert.deepEqual(set.items.made_up_helmet.paint, ['112233']);
  assert.deepEqual(set.items.odd_core.files, {});
  assert.equal(set.items[BODY_CLASS], undefined);
});

test('fetches only what is worn, checks each file and keeps it', async () => {
  const dir = await tmp();
  const s = server();
  const gear = make(dir, s);
  const set = await gear.set(['made_up_helmet', 'not_uploaded']);
  assert.deepEqual(Object.keys(set.items), ['made_up_helmet']);
  assert.equal(s.asked.length, 1);
  const name = set.items.made_up_helmet.files.m!.file;
  assert.equal(new TextDecoder().decode((await gear.file(name))!), 'male helmet');
  assert.equal(new TextDecoder().decode((await gear.file(name))!), 'male helmet');
  assert.equal(s.asked.length, 2, 'the second read comes from disk');
  await gear.set(['made_up_helmet', 'not_uploaded']);
  assert.equal(s.asked.length, 2, 'classes are asked once per run');
});

test('a file that is not the expected one is neither given nor kept', async () => {
  const dir = await tmp();
  const warnings: string[] = [];
  const gear = make(dir, server({ content: () => 'something else' }), warnings);
  const set = await gear.set(['made_up_rifle']);
  assert.equal(await gear.file(set.items.made_up_rifle.files.s!.file), null);
  assert.equal(warnings.length, 1);
  assert.deepEqual(await fs.readdir(dir), ['known.json']);
});

test('only files of a set that was asked for, and only names of the server kind', async () => {
  const s = server();
  const gear = make(await tmp(), s);
  assert.equal(await gear.file(nameOf(rifle.files[0])), null);
  assert.equal(await gear.file('../known.json'), null);
  assert.equal(await gear.file('known.json'), null);
  assert.equal(s.asked.length, 0);
});

test('without the server, what was kept still draws; an empty server is asked again', async () => {
  const dir = await tmp();
  const first = make(dir, server());
  const name = (await first.set(['made_up_rifle'])).items.made_up_rifle.files.s!.file;
  await first.file(name);

  const offline = make(dir, server({ down: true }));
  assert.equal((await offline.set(['made_up_rifle'])).items.made_up_rifle.files.s!.file, name);
  assert.ok(await offline.file(name));

  const s = server({ status: 404 });
  const empty = make(await tmp(), s);
  assert.deepEqual(await empty.set(['made_up_rifle']), { items: {}, bodies: {} });
  await empty.set(['made_up_rifle']);
  assert.equal(s.asked.length, 2);
});

test('the development folder gives the worn classes from its manifest', async () => {
  const dir = await tmp();
  const item = { slot: 'helmet', paint: [], files: { m: { file: 'helm.abc123.bin' } } };
  await fs.writeFile(path.join(dir, 'manifest.json'), JSON.stringify({ items: { Made_Up_Helmet: item, other: item }, bodies: {} }));
  await fs.writeFile(path.join(dir, 'helm.abc123.bin'), 'x');
  const gear = localGearModels(dir);
  assert.deepEqual(Object.keys((await gear.set(['made_up_helmet'])).items), ['made_up_helmet']);
  assert.ok(await gear.file('helm.abc123.bin'));
  assert.equal(await gear.file('../manifest.json'), null);
});

test('only the two pages that hold the figure may compile WebAssembly, and no page may evaluate text', async () => {
  const pages = (await fs.readdir('.')).filter((f) => f.endsWith('.html'));
  const allowed: string[] = [];
  for (const page of pages) {
    const html = await fs.readFile(page, 'utf8');
    assert.doesNotMatch(html, /'unsafe-eval'/, page);
    if (html.includes('wasm-unsafe-eval')) allowed.push(page);
  }
  assert.ok(pages.length > 2);
  assert.deepEqual(allowed.sort(), ['telemetry.html', 'web-content.html']);
});

test('a kept file that cannot be decoded is fetched again, once', async () => {
  const dir = await tmp();
  const s = server();
  const gear = make(dir, s);
  const name = (await gear.set(['made_up_rifle'])).items.made_up_rifle.files.s!.file;
  await gear.file(name);
  await fs.writeFile(path.join(dir, name), 'broken');
  assert.equal(new TextDecoder().decode((await gear.file(name, true))!), 'a rifle');
  assert.equal(await gear.file(name, true), null);
});

test('kept files that no item names, or unused for 60 days, are removed', async () => {
  const dir = await tmp();
  let day = 0;
  const gear = createGearModels({ base: 'https://example.invalid', dir, warn: () => {}, fetch: server().fetcher, now: () => Date.now() + day * 86_400_000 });
  const set = await gear.set(['made_up_rifle', 'made_up_helmet']);
  const rifleName = set.items.made_up_rifle.files.s!.file;
  const helmetName = set.items.made_up_helmet.files.m!.file;
  await gear.file(rifleName);
  await gear.file(helmetName);
  await fs.writeFile(path.join(dir, 'gone.lod0.000000000000.bin'), 'x');
  await fs.writeFile(path.join(dir, 'notes.txt'), 'x');
  await gear.tidy();
  assert.deepEqual((await fs.readdir(dir)).sort(), [helmetName, rifleName, 'known.json', 'notes.txt'].sort());
  day = 50;
  await gear.file(rifleName);
  day = 70;
  await gear.tidy();
  assert.deepEqual((await fs.readdir(dir)).sort(), [rifleName, 'known.json', 'notes.txt'].sort());
});

test('wiki links: only listed classes, fetched once a day, kept on disk, and nothing without the list', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-wiki-'));
  const file = path.join(dir, 'wiki-index.json');
  let up = false;
  let asked = 0;
  let time = 1_000_000;
  const fake = (async () => {
    asked++;
    if (!up) return new Response('', { status: 503 });
    return Response.json({ armour: ['Made_Up_Helmet'], weapons: { made_up_rifle: 'made_up_rifle' }, ships: {} });
  }) as unknown as typeof fetch;
  const make = () => createWikiIndex({ base: 'https://example.invalid', file, warn: () => {}, fetch: fake, now: () => time });
  const classes = ['made_up_helmet', 'Made_Up_Rifle', 'made_up_medpen', 7];
  const index = make();
  assert.deepEqual(await index.paths(classes), {});
  assert.deepEqual(await index.paths(classes), {});
  assert.equal(asked, 1, 'a failed fetch is not repeated at once');
  up = true;
  time += 11 * 60_000;
  const want = { made_up_helmet: '/armour/Made_Up_Helmet', Made_Up_Rifle: '/weapon/made_up_rifle' };
  assert.deepEqual(await index.paths(classes), want);
  assert.deepEqual(await make().paths(classes), want);
  assert.equal(asked, 2, 'a kept list is used without asking');
  up = false;
  time += 25 * 60 * 60_000;
  assert.deepEqual(await make().paths(classes), want, 'an old list still serves');
  assert.equal(asked, 3);
  await fs.rm(dir, { recursive: true, force: true });
});

test('wiki links: only a gear page may be opened', () => {
  assert.equal(isGearPage('/weapon/made_up_rifle'), true);
  assert.equal(isGearPage('/armour/made_up_helmet'), true);
  for (const bad of ['/settings', '/weapon/', '/weapon/../settings', '//example.invalid/armour/x', 'https://example.invalid/', '/weapon/a?b=1', 7]) assert.equal(isGearPage(bad), false, String(bad));
});

test('real heads: offered beside the plain bodies, never as an item, so there is one head either way', async () => {
  const s = server({ known: { ...KNOWN, [HEAD_CLASS]: head } });
  const set = await make(await tmp(), s).set(['made_up_helmet']);
  assert.equal(set.heads?.m?.file, nameOf(head.files[0]));
  assert.equal(set.heads?.f?.file, nameOf(head.files[1]));
  // the body is still what it was (its poses are used, and it is what an older app draws)
  assert.equal(set.bodies.m?.file, nameOf(body.files[0]));
  assert.deepEqual(Object.keys(set.items), ['made_up_helmet']);
});

test('no heads in the list: the set is as before, and no warning about it', async () => {
  const warnings: string[] = [];
  const set = await make(await tmp(), server(), warnings).set(['made_up_helmet']);
  assert.equal(set.heads, undefined);
  assert.equal(set.bodies.m?.file, nameOf(body.files[0]));
  assert.ok(!warnings.some((w) => w.includes(HEAD_CLASS)));
});

test('a head listed whose file is missing is not offered, the body stays', async () => {
  const s = server({ known: { ...KNOWN, [HEAD_CLASS]: head }, gone: ['head f'] });
  const set = await make(await tmp(), s).set([]);
  assert.equal(set.heads?.m?.file, nameOf(head.files[0]));
  assert.equal(set.heads?.f, undefined);
  assert.equal(set.bodies.f?.file, nameOf(body.files[1]));
});

test('an older app asks for body only and gets exactly what it got before the heads were listed', () => {
  const answer = (list: Record<string, ServerGearItem>, asked: string[]) => gearSet(new Map(asked.filter((c) => list[c]).map((c) => [c, list[c]])));
  const old = [BODY_CLASS, STAND_IN, 'made_up_helmet'];
  assert.deepEqual(answer({ ...KNOWN, [HEAD_CLASS]: head }, old), answer(KNOWN, old));
});

