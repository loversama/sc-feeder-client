import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alsoOf, compareVersions, linesOf, releaseFor, releaseMarkdown, RELEASES, topicsOf, whatsNewDue, withOwnNotes, type Release } from '../../shared/whats-new';
import { noteLines } from '../../shared/release-notes';

const words = (r: Release) => [
  ...(r.themes ? [r.themes.title, r.themes.text, r.themes.more ?? '', ...r.themes.choices.map((c) => c.name)] : []),
  ...r.topics.flatMap((t) => [t.title, t.text, t.more ?? '']),
  ...r.also.map((a) => a.text),
];

test('versions: the ending does not count, no version is older than all', () => {
  assert.equal(compareVersions('0.5.0-alpha', 'v0.5.0'), 0);
  assert.ok(compareVersions('0.4.10', '0.4.9') > 0);
  assert.ok(compareVersions('', '0.0.1') < 0);
});
test('once per version, and only for a version that has news', () => {
  assert.equal(whatsNewDue('0.5.0-alpha', ''), true, 'an update from a version that kept nothing');
  assert.equal(whatsNewDue('0.5.0-alpha', '0.5.0-alpha'), false);
  assert.equal(whatsNewDue('0.5.0', '0.6.0'), false, 'an older version put back');
  assert.equal(whatsNewDue('0.4.8-alpha', ''), false, 'no notes, no page');
  assert.equal(releaseFor('0.4.8'), null);
});
test('a topic that is off stands nowhere', () => {
  const r = structuredClone(RELEASES[0]);
  for (const t of r.topics) t.on = false;
  for (const a of r.also) a.on = false;
  if (r.themes) r.themes.on = false;
  assert.deepEqual([topicsOf(r), alsoOf(r), linesOf(r)], [[], [], []]);
  r.topics[0].on = true;
  assert.deepEqual(linesOf(r).map((l) => l.text), [r.topics[0].title, r.topics[0].text, ...(r.topics[0].more ? [r.topics[0].more] : [])]);
});
test('the GitHub text reads back as the list in the settings', () => {
  for (const r of RELEASES) assert.deepEqual(noteLines(releaseMarkdown(r)), linesOf(r));
});
test('settings: own words for a version that has them, GitHub for the others, no version that is not installed', () => {
  const git = [
    { version: '0.5.0-alpha', publishedAt: '2026-12-31', lines: [{ kind: 'text' as const, text: 'old words' }] },
    { version: '0.4.8-alpha', publishedAt: '2026-12-27', lines: [{ kind: 'text' as const, text: 'as published' }] },
  ];
  const all = withOwnNotes(git, '0.5.0-alpha');
  assert.deepEqual(all.map((n) => [n.version, n.publishedAt]), [['0.5.0-alpha', '2026-12-31'], ['0.4.8-alpha', '2026-12-27']]);
  assert.deepEqual(all[0].lines, linesOf(RELEASES.find((r) => r.version === '0.5.0')!));
  assert.equal(all[1].lines[0].text, 'as published');
  assert.deepEqual(withOwnNotes([], '0.5.0-alpha').map((n) => n.version), ['0.5.0-alpha'], 'without a connection');
  assert.deepEqual(withOwnNotes([git[1]], '0.4.8-alpha').map((n) => n.version), ['0.4.8-alpha']);
});
test('words for players: short, no internals, no faults, no admin features, no emoji', () => {
  for (const r of RELEASES)
    for (const w of words(r)) {
      assert.doesNotMatch(w, /\b(bugs?|fix(ed|es)?|crash\w*|errors?|broken|admins?|server|database|api|cache|refactor\w*|ipc)\b/i, w);
      assert.doesNotMatch(w, /\p{Extended_Pictographic}|[\u2013\u2014]/u, w);
      assert.ok(w.length <= 90, `${w.length} characters: ${w}`);
    }
});
test('pictures: plain file names, each choice once, the first choice exists', () => {
  for (const r of RELEASES) {
    const files = [...r.topics.flatMap((t) => t.pictures), ...(r.themes?.choices.map((c) => c.picture) ?? [])];
    for (const f of files) assert.match(f, /^[a-z0-9-]+(\.[0-9a-f]{8})?\.webp$/);
    assert.equal(new Set(files).size, files.length);
    if (r.themes) assert.ok(r.themes.choices.some((c) => c.id === r.themes!.first));
  }
});
