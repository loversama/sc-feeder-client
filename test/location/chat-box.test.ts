import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatBox, DOUBTS, LESSONS, type ChatPicture } from '../../shared/location/chat-box';
import { chatEye } from '../../electron/modules/location/chat-eye';

const W = 200, H = 100;

/** Made-up pictures: a soft background that differs every time, some moving specks, and the box's frame. */
function picture(seed: number, box: boolean): ChatPicture {
  const data = new Uint8Array(W * H).map((_, i) => 60 + ((i % W) + seed * 7) % 10);
  for (let n = 0; n < 40; n++) data[(seed * 977 + n * 431) % data.length] = 220;
  if (box) for (let x = 20; x < 180; x++) data[60 * W + x] = data[80 * W + x] = 200;
  return { width: W, height: H, data };
}
const learned = () => {
  const b = new ChatBox();
  for (let n = 0; n < LESSONS; n++) b.learn(picture(n * 2, false), picture(n * 2 + 1, true));
  return b;
};

test('says nothing before it has learned from enough answered tries', () => {
  const b = new ChatBox();
  for (let n = 0; n < LESSONS - 1; n++) b.learn(picture(n, false), picture(n + 9, true));
  assert.equal(b.judge(picture(30, false), picture(31, false)), 'unsure');
});

test('the box, and no box, over other scenery', () => {
  const b = learned();
  assert.equal(b.judge(picture(40, false), picture(41, true)), 'seen');
  assert.equal(b.judge(picture(42, false), picture(43, false)), 'not seen');
});

test('half of it, something there before, or another size: unsure', () => {
  const b = learned();
  const half = picture(50, false);
  for (let x = 20; x < 180; x++) half.data[60 * W + x] = 200;
  assert.equal(b.judge(picture(51, false), half), 'unsure');
  assert.equal(b.judge(picture(52, true), picture(53, true)), 'unsure');
  assert.equal(b.judge({ width: 10, height: 10, data: new Uint8Array(100) }, picture(54, false)), 'unsure');
});

test('"not seen" again and again: the lesson is dropped and it says nothing', () => {
  const b = learned();
  // looking often within one try costs nothing: only a try that ends without the box does
  for (let n = 0; n < 20; n++) assert.equal(b.judge(picture(60, false), picture(70, false)), 'not seen');
  assert.ok(b.learned);
  for (let n = 0; n < DOUBTS; n++) b.missed();
  assert.equal(b.judge(picture(80, false), picture(81, false)), 'unsure');
});

test('what is learned is kept as places only, and comes back', () => {
  const kept = JSON.parse(JSON.stringify(learned().save()));
  assert.deepEqual(Object.keys(kept), ['size', 'lessons', 'points']);
  const b = new ChatBox();
  b.load(kept);
  assert.equal(b.judge(picture(90, false), picture(91, true)), 'seen');
  for (const bad of [null, 'x', { size: '1x1', lessons: 3, points: [] }, { size: 2, lessons: 3 }]) {
    const c = new ChatBox();
    c.load(bad);
    assert.ok(!c.learned);
  }
});

/* The look on the reading thread. */
test('the look: picture before, pictures after, one lesson per answered try', () => {
  let next: ReturnType<typeof picture> | 'unreadable' = picture(1, false);
  const eye = chatEye(() => next);
  const lesson = (n: number) => {
    next = picture(n * 2, false);
    assert.ok(eye({ chat: 'before', kept: null }).ok);
    next = picture(n * 2 + 1, true);
    assert.ok(eye({ chat: 'look' }).ok, 'not learned: the answer is yes');
    next = picture(n * 2, false);
    return eye({ chat: 'lesson' });
  };
  for (let n = 0; n < LESSONS; n++) assert.equal(lesson(n).learned, n === LESSONS - 1);
  next = picture(40, false);
  eye({ chat: 'before', kept: null });
  next = picture(41, false);
  assert.equal(eye({ chat: 'look' }).ok, false, 'no box, no yes');
  next = picture(42, true);
  assert.equal(eye({ chat: 'look' }).ok, true);
  next = 'unreadable';
  assert.equal(eye({ chat: 'look' }).ok, false);
  assert.equal(eye({ chat: 'before', kept: null }).ok, false);
  // another resolution: not learned there
  next = { width: 10, height: 10, data: new Uint8Array(100) };
  assert.equal(eye({ chat: 'before', kept: null }).learned, false);
});

test('what is still there once the chat is shut is not the box', () => {
  const b = new ChatBox();
  for (let n = 0; n < LESSONS; n++) b.learn(picture(n, false), picture(n + 9, true), picture(n + 20, true));
  assert.ok(!b.learned);
});
