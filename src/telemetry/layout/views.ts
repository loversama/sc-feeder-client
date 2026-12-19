/**
 * The built-in views and their layout for each window size. Drawn as text (see parseLayout): what you
 * see here is what the page looks like. A test checks every one is gap-free and uses known widgets.
 */
import { parseLayout, type LayoutItem, type SizeClass } from './grid';

export type ViewId = 'pilot' | 'crew' | 'foot' | 'minimal' | 'log';
export const VIEWS: Record<ViewId, { label: string; hint: string; icon: string }> = {
  pilot: { label: 'Pilot', hint: 'Flight, shields, fuel and weapons', icon: 'ship' },
  crew: { label: 'Crew', hint: 'Ship state for everyone not flying', icon: 'user' },
  foot: { label: 'On foot', hint: 'Vitals and surroundings', icon: 'pulse' },
  minimal: { label: 'Minimal', hint: 'The dial, speed and vitals', icon: 'target' },
  log: { label: 'Log', hint: 'Timeline, trends and session counts', icon: 'list' },
};
export const VIEW_IDS = Object.keys(VIEWS) as ViewId[];

export const LEGEND: Record<string, string> = {
  S: 'ship', H: 'hull', F: 'flight', U: 'fuel', Y: 'systems', P: 'power', A: 'assists', W: 'weapons',
  C: 'cabin', V: 'vitals', E: 'environment', T: 'timeline', R: 'trends', N: 'session',
};

const r = (line: string, n: number) => Array<string>(n).fill(line);

const MAPS: Record<ViewId, Record<SizeClass, string[]>> = {
  pilot: {
    narrow: [...r('SSSSSS', 4), ...r('FFFFFF', 4), ...r('HHHUUU', 3), ...r('YYYYYY', 2), ...r('VVVVVV', 2), ...r('WWWWWW', 3), ...r('TTTTTT', 4)],
    small: [...r('SSSSSFFFFFFF', 4), ...r('HHHHHYYYYYYY', 2), ...r('UUUUUVVVVVVV', 2), ...r('WWWWWTTTTTTT', 3)],
    medium: [...r('SSSSFFFFFTTT', 3), 'SSSSYYYYYTTT', 'SSSSYYYYYWWW', ...r('HHHHUUUUUWWW', 2), ...r('VVVVVVVVPPPP', 2)],
    large: [...r('SSSSSSFFFFFFTTTT', 3), 'SSSSSSYYYYYYTTTT', 'SSSSSSYYYYYYWWWW', ...r('HHHHHHUUUUUUWWWW', 2), ...r('VVVVVVRRRRRRPPPP', 2)],
    tall: [...r('SSSSSSSSSSSS', 4), ...r('FFFFFFFFFFFF', 3), ...r('YYYYYYYYYYYY', 2), ...r('UUUUUUVVVVVV', 2), ...r('WWWWWWPPPPPP', 2), ...r('TTTTTTTTTTTT', 3)],
    tower: [...r('SSSSSSSSSSSS', 5), ...r('FFFFFFFFFFFF', 3), ...r('YYYYYYYYYYYY', 2), ...r('UUUUUUVVVVVV', 2), ...r('WWWWWWPPPPPP', 2), ...r('AAAAAARRRRRR', 3), ...r('TTTTTTTTTTTT', 4)],
    ultra: [...r('SSSSSSSFFFFFFFFWWWWTTTTT', 2), ...r('SSSSSSSFFFFFFFFPPPPTTTTT', 2), 'SSSSSSSYYYYYYYYPPPPTTTTT', 'HHHHHHHYYYYYYYYAAAARRRRR', 'HHHHHHHUUUUUUUUAAAARRRRR', 'VVVVVVVVVVVVVVVAAAARRRRR'],
  },
  crew: {
    narrow: [...r('SSSSSS', 4), ...r('HHHHHH', 2), ...r('PPPPPP', 3), ...r('YYYYYY', 2), ...r('VVVVVV', 2), ...r('CCCCCC', 3), ...r('WWWWWW', 3), ...r('TTTTTT', 4)],
    small: [...r('SSSSSPPPPPPP', 3), 'SSSSSYYYYYYY', 'HHHHHYYYYYYY', 'HHHHHVVVVVVV', 'CCCCCVVVVVVV', ...r('CCCCCTTTTTTT', 2), ...r('WWWWWTTTTTTT', 2)],
    medium: [...r('SSSSPPPPPTTT', 3), ...r('SSSSYYYYYTTT', 2), ...r('HHHHWWWWWCCC', 2), ...r('VVVVVVVVVCCC', 2)],
    large: [...r('SSSSSSPPPPPPTTTT', 3), ...r('SSSSSSYYYYYYTTTT', 2), ...r('HHHHHHWWWWWWCCCC', 2), ...r('VVVVVVVVVVVVCCCC', 2)],
    tall: [...r('SSSSSSSSSSSS', 4), ...r('PPPPPPPPPPPP', 2), ...r('YYYYYYYYYYYY', 2), ...r('CCCCCCVVVVVV', 3), ...r('WWWWWWWWWWWW', 2), ...r('TTTTTTTTTTTT', 3)],
    tower: [...r('SSSSSSSSSSSS', 5), ...r('PPPPPPPPPPPP', 2), ...r('YYYYYYYYYYYY', 2), ...r('CCCCCCVVVVVV', 4), ...r('WWWWWWRRRRRR', 3), ...r('TTTTTTTTTTTT', 5)],
    ultra: [...r('SSSSSSSPPPPPPPPWWWWTTTTT', 3), ...r('SSSSSSSYYYYYYYYCCCCTTTTT', 2), 'HHHHHHHUUUUUUUUCCCCRRRRR', 'HHHHHHHVVVVVVVVVVVVRRRRR', 'HHHHHHHVVVVVVVVVVVVRRRRR'],
  },
  foot: {
    narrow: [...r('VVVVVV', 4), ...r('EEEEEE', 3), ...r('TTTTTT', 5), ...r('RRRRRR', 4)],
    small: [...r('VVVVVVVEEEEE', 4), ...r('TTTTTTTRRRRR', 4), ...r('TTTTTTTNNNNN', 2)],
    medium: [...r('VVVVVEEETTTT', 5), ...r('RRRRRRRRTTTT', 2), ...r('NNNNNNNNTTTT', 2)],
    large: [...r('VVVVVVVEEEETTTTT', 5), ...r('RRRRRRRRRRRTTTTT', 2), ...r('NNNNNNNNNNNTTTTT', 2)],
    tall: [...r('VVVVVVVVVVVV', 5), ...r('EEEEEERRRRRR', 3), ...r('NNNNNNNNNNNN', 2), ...r('TTTTTTTTTTTT', 5)],
    tower: [...r('VVVVVVVVVVVV', 5), ...r('EEEEEERRRRRR', 3), ...r('NNNNNNNNNNNN', 2), ...r('TTTTTTTTTTTT', 8)],
    ultra: [...r('VVVVVVVVVEEEEERRRRTTTTTT', 5), ...r('NNNNNNNNNNNNNNRRRRTTTTTT', 3)],
  },
  minimal: {
    narrow: [...r('SSSSSS', 6), ...r('FFFFFF', 4), ...r('VVVVVV', 2)],
    small: [...r('SSSSSSFFFFFF', 5), ...r('VVVVVVVVVVVV', 2)],
    medium: [...r('SSSSSSFFFFFF', 6), ...r('VVVVVVVVVVVV', 2)],
    large: [...r('SSSSSSSSFFFFFFFF', 6), ...r('VVVVVVVVVVVVVVVV', 2)],
    tall: [...r('SSSSSSSSSSSS', 7), ...r('FFFFFFFFFFFF', 4), ...r('VVVVVVVVVVVV', 4)],
    tower: [...r('SSSSSSSSSSSS', 8), ...r('FFFFFFFFFFFF', 4), ...r('VVVVVVVVVVVV', 4)],
    ultra: [...r('SSSSSSSSFFFFFFFFFFVVVVVV', 8)],
  },
  log: {
    narrow: [...r('NNNNNN', 4), ...r('TTTTTT', 7), ...r('RRRRRR', 5)],
    small: [...r('TTTTTTTNNNNN', 4), ...r('TTTTTTTRRRRR', 6)],
    medium: [...r('TTTTTTTNNNNN', 4), ...r('TTTTTTTRRRRR', 5)],
    large: [...r('TTTTTTTTTNNNNNNN', 4), ...r('TTTTTTTTTRRRRRRR', 5)],
    tall: [...r('NNNNNNNNNNNN', 2), ...r('RRRRRRRRRRRR', 3), ...r('TTTTTTTTTTTT', 10)],
    tower: [...r('NNNNNNNNNNNN', 2), ...r('RRRRRRRRRRRR', 3), ...r('TTTTTTTTTTTT', 11)],
    ultra: [...r('TTTTTTTTTTNNNNNNRRRRRRRR', 8)],
  },
};

const cache = new Map<string, LayoutItem[]>();
/** The built-in layout of a view at a window size. A fresh copy: callers may change it. */
export function builtInLayout(view: ViewId, size: SizeClass): LayoutItem[] {
  const key = `${view}/${size}`;
  let l = cache.get(key);
  if (!l) cache.set(key, (l = parseLayout(MAPS[view][size], LEGEND)));
  return l.map((i) => ({ ...i }));
}

/** The view Auto shows for what the player is doing. */
export function autoView(p: { inShip: boolean; role: string }): ViewId {
  if (!p.inShip) return 'foot';
  return p.role === '' || p.role === 'Pilot' ? 'pilot' : 'crew';
}
