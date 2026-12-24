/** The people of the Crew panel as the body cam parts take them: rows the wall knows, and their pictures. */
import { shallowReactive, watch } from 'vue';
import type { Cam } from '../cams/rules/cams';
import { fromRow } from '../cams/rules/room';
import type { Mate } from '../cams/rules/tiles';
import type { Mate as CrewMate } from '../crew-mates';

export function wallMate(x: CrewMate): Mate {
  // the seat as the Crew panel says it
  const row = { ...x.row, id: x.id, name: x.name, seat: x.seat, role: x.seat };
  return { row, person: fromRow(row, false) };
}

function blobOf(url: string): Blob {
  const comma = url.indexOf(',');
  const bytes = Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: url.slice(5, url.indexOf(';')) });
}

/** The cam pictures as the wall takes them; `live` gives the running picture of the one opened. */
export function useCrewCams(mates: () => CrewMate[], live: () => { id: string; image: string } | null = () => null) {
  const cams = shallowReactive(new Map<string, Cam>());
  const seen = new Map<string, string>();
  let seq = 0;
  watch(() => mates().map((x) => [x.id, live()?.id === x.id ? live()!.image : x.image, x.at] as const), (list) => {
    for (const id of seen.keys()) if (!list.some((x) => x[0] === id)) (seen.delete(id), cams.delete(id));
    for (const [id, url, at] of list) {
      if (!url) {
        cams.delete(id);
        seen.delete(id);
      } else if (seen.get(id) !== url) {
        seen.set(id, url);
        const running = live()?.id === id;
        try {
          cams.set(id, { kind: running ? 'live' : 'still', at: running ? Date.now() : (at ?? Date.now()), blob: blobOf(url), seq: ++seq });
        } catch {
          /* not a picture we can read */
        }
      }
    }
  }, { immediate: true });
  return cams;
}
