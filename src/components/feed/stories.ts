/**
 * The feed's stories, each made once. A story is made again when something it is made from changed: the event
 * itself (replaced, merged or edited), a name looked up later, a place learned later, or whose feed this is.
 */
import { computed } from 'vue';
import type { KillEvent } from '../../../shared/types';
import { placesRevision } from '../../../shared/places';
import { bumpStory, eventStory, type StoryOptions } from './from-event';
import { keptPer } from './kept';

/** `names`: the lists `options` reads names from. */
export function feedStories(options: StoryOptions, names: () => ReadonlyMap<string, unknown>[]) {
  const stamp = (e: KillEvent) => `${placesRevision()} ${JSON.stringify(e)}`;
  return computed(() => {
    for (const list of names()) void list.size; // replaced, filled or emptied: start again
    void options.me;
    return {
      bump: keptPer((e: KillEvent) => bumpStory(e, options), stamp),
      other: keptPer((e: KillEvent) => eventStory(e, options), stamp),
    };
  });
}
