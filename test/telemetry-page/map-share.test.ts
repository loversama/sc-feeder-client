/** The map sharing rule and the one-time question about it. Made-up org tags. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerMapSharePrompt, emptyMapSharePromptState, mapSharePromptDue, readMapSharePromptState, sharesLocationTelemetry, MAP_SHARE_PROMPT_LATER_MS } from '../../shared/map-share-prompt';

const side = (orgs: string[] = [], party = false) => ({ orgs, party });
const settings = (location = side(), telemetry: { all: boolean; orgs: string[]; party: boolean } = { all: true, orgs: [], party: false }) => ({ telemetry, location, availableOrgs: ['ORGA', 'ORGB'] });

test('on the map only where Location and travel is ticked AND live telemetry goes ("all" counts)', () => {
  assert.equal(sharesLocationTelemetry(null), false);
  assert.equal(sharesLocationTelemetry(settings()), false, 'live telemetry alone (the default) puts nobody on the map');
  assert.equal(sharesLocationTelemetry(settings(side(['ORGA']))), true, 'location ticked, live telemetry at "all"');
  assert.equal(sharesLocationTelemetry(settings(side(['ORGA']), { all: false, orgs: ['ORGB'], party: false })), false, 'location to A, live telemetry only to B');
  assert.equal(sharesLocationTelemetry(settings(side([], true), { all: false, orgs: [], party: true })), true);
  assert.equal(sharesLocationTelemetry(settings(side([], true), { all: false, orgs: ['ORGA'], party: false })), false);
});

test('asked once telemetry is live, in an org, sharing location with nobody; never turns anything on', () => {
  const s0 = emptyMapSharePromptState();
  const now = 1_800_000_000_000;
  assert.equal(mapSharePromptDue(s0, settings(), now), true);
  assert.equal(mapSharePromptDue(s0, null, now), false, 'sharing not known (signed out, offline)');
  assert.equal(mapSharePromptDue(s0, { ...settings(), availableOrgs: [] }, now), false, 'in no org');
  assert.equal(mapSharePromptDue(s0, settings(side(['ORGA'])), now), false, 'already shares location somewhere');
  assert.equal(mapSharePromptDue(s0, settings(side([], true)), now), true, 'the party (on by default) is not an org');
  const s = settings();
  answerMapSharePrompt(s0, 'choose', now);
  assert.deepEqual(s, settings(), 'answering changes no setting');
});

test('"Not now": not for 7 days; after a second, never; "Choose…": never again', () => {
  const now = 1_800_000_000_000;
  const once = answerMapSharePrompt(emptyMapSharePromptState(), 'later', now);
  assert.equal(mapSharePromptDue(once, settings(), now + MAP_SHARE_PROMPT_LATER_MS - 1), false);
  assert.equal(mapSharePromptDue(once, settings(), now + MAP_SHARE_PROMPT_LATER_MS), true);
  const twice = answerMapSharePrompt(once, 'later', now + MAP_SHARE_PROMPT_LATER_MS);
  assert.equal(mapSharePromptDue(twice, settings(), now + 100 * MAP_SHARE_PROMPT_LATER_MS), false);
  const chosen = answerMapSharePrompt(emptyMapSharePromptState(), 'choose', now);
  assert.equal(mapSharePromptDue(chosen, settings(), now + 100 * MAP_SHARE_PROMPT_LATER_MS), false);
  assert.deepEqual(readMapSharePromptState({ notNow: 'x', nextAt: -5, chosen: 'yes' }), emptyMapSharePromptState(), 'a damaged value is "never asked"');
  assert.deepEqual(readMapSharePromptState(readMapSharePromptState(twice)), twice);
});
