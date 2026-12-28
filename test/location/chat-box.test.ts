import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatBox, DOUBTS, LESSONS, type ChatPicture } from '../../shared/location/chat-box';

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
  for (let n = 0; n < DOUBTS; n++) assert.equal(b.judge(picture(60 + n, false), picture(70 + n, false)), 'not seen');
  assert.equal(b.judge(picture(80, false), picture(81, false)), 'unsure');
});
