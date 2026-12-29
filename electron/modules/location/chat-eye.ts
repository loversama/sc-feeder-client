/**
 * The look for the game's chat box, on the reading thread: the picture before our Enter and the one after it stay here,
 * only yes or no and the places learned leave. No Electron or native import.
 */
import { ChatBox, type ChatLessons, type ChatPicture } from '../../../shared/location/chat-box';

/** The whole of the game's window, or why not: the chat box can stand anywhere. */
export type Look = () => ChatPicture | 'away' | 'unreadable' | null;
export type ChatAsk =
  /** `kept`: what an earlier run learned. */
  | { chat: 'before'; kept: ChatLessons | null }
  | { chat: 'look' }
  | { chat: 'lesson' }
  | { chat: 'missed' };
/** `edges`: after a lesson, how many edge points have lasted through every lesson so far. */
export type ChatReply = { ok: boolean; learned: boolean; kept: ChatLessons; edges?: number };

export function chatEye(look: Look): (ask: ChatAsk) => ChatReply {
  const box = new ChatBox();
  let before: ChatPicture | null = null;
  let after: ChatPicture | null = null;
  let loaded = false;
  const picture = () => {
    const seen = look();
    return seen && typeof seen === 'object' ? seen : null;
  };
  return (ask) => {
    let ok = true;
    let edges: number | undefined;
    if (ask.chat === 'before') {
      if (!loaded) box.load(ask.kept);
      loaded = true;
      after = null;
      before = picture();
      ok = !!before;
    } else if (ask.chat === 'look') {
      const now = before && picture();
      after = now || after;
      // not learned yet: the picture is kept for the lesson, and the answer is yes
      ok = !before || !box.knows(before) || (!!now && box.judge(before, now) === 'seen');
    } else if (ask.chat === 'lesson') {
      // asked a moment after the answer: the box is shut again
      if (before && after) edges = box.learn(before, after, picture());
      before = after = null;
    } else {
      box.missed();
      before = after = null;
    }
    return { ok, learned: before && ask.chat === 'before' ? box.knows(before) : box.learned, kept: box.save(), edges };
  };
}
