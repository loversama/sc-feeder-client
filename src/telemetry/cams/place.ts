/**
 * Who has a picture on screen, or the box of one that has just gone (`held`: the box keeps the picture's size, so that
 * nothing moves when a picture is late). Said once by the room, so that the panels in between need not pass it on.
 */
import { inject, type InjectionKey } from 'vue';
import type { Cam, Place } from './rules/cams';

export const PLACES: InjectionKey<ReadonlyMap<string, Place>> = Symbol('cams places');

export function useFilmed(cams: () => ReadonlyMap<string, Cam>) {
  const places = inject(PLACES, new Map<string, Place>());
  return (id: string) => {
    const k = cams().get(id)?.kind;
    return (!!k && k !== 'lost') || places.has(id);
  };
}
