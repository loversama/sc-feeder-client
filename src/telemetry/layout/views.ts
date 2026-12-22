/**
 * The built-in views and their layout for each window size. Drawn as text (see parseLayout): what you
 * see here is what the page looks like. A test checks every one is gap-free and uses known widgets.
 */
import { parseLayout, type LayoutItem, type SizeClass } from './grid';

export type ViewId = 'pilot' | 'crew' | 'foot' | 'minimal' | 'log' | 'org' | 'party' | 'cams';
/** About other people: shown without your own game running. */
export const PEOPLE_VIEWS: ReadonlySet<ViewId> = new Set<ViewId>(['org', 'party', 'cams']);
export const VIEWS: Record<ViewId, { label: string; hint: string; icon: string }> = {
  pilot: { label: 'Pilot', hint: 'Flight, shields, fuel and weapons', icon: 'ship' },
  crew: { label: 'Crew', hint: 'Ship state for everyone not flying', icon: 'user' },
  foot: { label: 'On foot', hint: 'Vitals and surroundings', icon: 'pulse' },
  minimal: { label: 'Minimal', hint: 'The dial, speed and vitals', icon: 'target' },
  log: { label: 'Log', hint: 'Timeline, trends and session counts', icon: 'list' },
  org: { label: 'Org', hint: 'Org mates who are live and share their telemetry', icon: 'org' },
  party: { label: 'Party', hint: 'The members of your party, live', icon: 'party' },
  cams: { label: 'Cams', hint: "Body cams: your org mates' shared cameras, live on a click", icon: 'cam' },
};
export const VIEW_IDS = Object.keys(VIEWS) as ViewId[];

export const LEGEND: Record<string, string> = {
  S: 'ship', H: 'hull', F: 'flight', U: 'fuel', Y: 'systems', P: 'power', A: 'assists', W: 'weapons',
  C: 'cabin', V: 'vitals', E: 'environment', T: 'timeline', R: 'trends', N: 'session',
  J: 'footvitals', D: 'crew', Q: 'quantum', L: 'location', K: 'contract', O: 'status', B: 'bodycams', G: 'org', Z: 'party',
};

const r = (line: string, n: number) => Array<string>(n).fill(line);
/** One widget over the whole page. */
const whole = (c: string): Record<SizeClass, string[]> => ({
  narrow: r(c.repeat(6), 14), small: r(c.repeat(12), 11), medium: r(c.repeat(12), 9), large: r(c.repeat(16), 9), tall: r(c.repeat(12), 16), tower: r(c.repeat(12), 19), ultra: r(c.repeat(24), 8),
});

/** Without the 5.0.205 fields: another player's page, or an older game. */
const MAPS: Record<ViewId, Record<SizeClass, string[]>> = {
  pilot: {
    narrow: [...r('SSSSSS', 3), ...r('FFFFFF', 5), ...r('AAAAAA', 4), ...r('UUUUUU', 2), ...r('YYYYYY', 3), ...r('VVVVVV', 2), ...r('WWWWWW', 3), ...r('LLLLLL', 3), ...r('TTTTTT', 4)],
    small: [...r('SSSSSSFFFFFF', 6), ...r('YYYYYYAAAAAA', 3), ...r('WWWWLLLLUUUU', 3), ...r('VVVVVVVVVVVV', 2), ...r('TTTTTTTTTTTT', 3)],
    medium: [...r('SSSSFFFFYYYY', 6), ...r('WWWWAAAATTTT', 3), ...r('LLLLUUUUUUUU', 2), ...r('VVVVVVVVVVVV', 2)],
    large: [...r('SSSSSSFFFFFFYYYY', 4), 'SSSSSSAAAAAAYYYY', 'WWWWWWAAAAAATTTT', 'WWWWWWLLLLLLTTTT', 'UUUUUUUUUUUUTTTT', 'VVVVVVVVVVVVVVVV'],
    tall: [...r('SSSSSSSSSSSS', 5), ...r('FFFFFFFFFFFF', 4), ...r('YYYYYYYYYYYY', 2), ...r('AAAAAAAAAAAA', 3), ...r('UUUUUUVVVVVV', 2), ...r('WWWWWWLLLLLL', 3), ...r('TTTTTTTTTTTT', 5)],
    tower: [...r('SSSSSSFFFFFF', 6), ...r('YYYYYYAAAAAA', 6), ...r('WWWWLLLLUUUU', 4), ...r('VVVVVVVVVVVV', 2), ...r('TTTTTTTTTTTT', 8)],
    ultra: [...r('SSSSSSSFFFFFFFYYYYYTTTTT', 5), ...r('WWWWWWWAAAAAAALLLLLRRRRR', 2), 'VVVVVVVUUUUUUUUUUUURRRRR'],
  },
  crew: {
    narrow: [...r('SSSSSS', 5), ...r('FFFFFF', 5), ...r('DDDDDD', 5), ...r('YYYYYY', 3), ...r('WWWWWW', 3), ...r('LLLLLL', 3), ...r('VVVVVV', 2), ...r('TTTTTT', 4)],
    small: [...r('SSSSSSFFFFFF', 4), ...r('SSSSSSDDDDDD', 2), ...r('YYYYYYDDDDDD', 3), ...r('YYYYYYWWWWWW', 3), ...r('LLLLLLLLLLLL', 2), ...r('VVVVVVVVVVVV', 2), ...r('TTTTTTTTTTTT', 2)],
    medium: [...r('SSSSFFFFFYYY', 3), ...r('SSSSDDDDDYYY', 2), ...r('WWWWDDDDDTTT', 2), ...r('LLLLVVVVVTTT', 2)],
    large: [...r('SSSSSSFFFFFFYYYY', 3), ...r('SSSSSSDDDDDDYYYY', 2), ...r('WWWWWWDDDDDDTTTT', 2), 'LLLLLLLLLLLLTTTT', 'VVVVVVVVVVVVVVVV'],
    tall: [...r('SSSSSSSSSSSS', 4), ...r('FFFFFFFFFFFF', 4), ...r('DDDDDDDDDDDD', 6), ...r('YYYYYYYYYYYY', 3), ...r('WWWWWWLLLLLL', 2), ...r('VVVVVVVVVVVV', 2), ...r('TTTTTTTTTTTT', 3)],
    tower: [...r('SSSSSSSSSSSS', 5), ...r('FFFFFFFFFFFF', 4), ...r('DDDDDDDDDDDD', 6), ...r('YYYYYYYYYYYY', 3), ...r('WWWWWWLLLLLL', 3), ...r('VVVVVVVVVVVV', 2), ...r('TTTTTTTTTTTT', 4)],
    ultra: [...r('SSSSSSSFFFFFFFFYYYYYTTTT', 3), ...r('SSSSSSSDDDDDDDDYYYYYTTTT', 2), 'WWWWWWWDDDDDDDDLLLLLTTTT', 'WWWWWWWDDDDDDDDUUUUUTTTT', 'VVVVVVVVVVVVVVVVVVVVTTTT'],
  },
  foot: {
    narrow: [...r('JJJJJJ', 4), ...r('EEEEEE', 3), ...r('TTTTTT', 5), ...r('RRRRRR', 4)],
    small: [...r('JJJJJJJEEEEE', 4), ...r('TTTTTTTRRRRR', 4), ...r('TTTTTTTNNNNN', 2)],
    medium: [...r('JJJJJEEETTTT', 5), ...r('RRRRRRRRTTTT', 2), ...r('NNNNNNNNTTTT', 2)],
    large: [...r('JJJJJJJEEEETTTTT', 5), ...r('RRRRRRRRRRRTTTTT', 2), ...r('NNNNNNNNNNNTTTTT', 2)],
    tall: [...r('JJJJJJJJJJJJ', 5), ...r('EEEEEERRRRRR', 3), ...r('NNNNNNNNNNNN', 2), ...r('TTTTTTTTTTTT', 5)],
    tower: [...r('JJJJJJJJJJJJ', 5), ...r('EEEEEERRRRRR', 3), ...r('NNNNNNNNNNNN', 2), ...r('TTTTTTTTTTTT', 8)],
    ultra: [...r('JJJJJJJJJEEEEERRRRTTTTTT', 5), ...r('NNNNNNNNNNNNNNRRRRTTTTTT', 3)],
  },
  minimal: {
    narrow: [...r('SSSSSS', 4), ...r('FFFFFF', 5), ...r('LLLLLL', 3), ...r('VVVVVV', 2)],
    small: [...r('SSSSSSFFFFFF', 6), ...r('LLLLLLVVVVVV', 2)],
    medium: [...r('SSSSSSFFFFFF', 6), ...r('LLLLLLVVVVVV', 2)],
    large: [...r('SSSSSSSSFFFFFFFF', 6), ...r('LLLLLLLLVVVVVVVV', 2)],
    tall: [...r('SSSSSSSSSSSS', 7), ...r('FFFFFFFFFFFF', 5), ...r('LLLLLLLLLLLL', 2), ...r('VVVVVVVVVVVV', 2)],
    tower: [...r('SSSSSSSSSSSS', 7), ...r('FFFFFFFFFFFF', 5), ...r('LLLLLLLLLLLL', 2), ...r('VVVVVVVVVVVV', 2)],
    ultra: [...r('SSSSSSSSFFFFFFFFFFLLLLLL', 4), ...r('SSSSSSSSFFFFFFFFFFVVVVVV', 4)],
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
  // The whole page: other people do not need your own game running (see TelemetryPage: shown in standby too).
  org: whole('G'),
  party: whole('Z'),
  cams: whole('B'),
};

/** With them. A view left out here looks the same either way. */
const LOCAL_MAPS: Partial<Record<ViewId, Record<SizeClass, string[]>>> = {
  pilot: {
    narrow: [...r('SSSSSS', 3), ...r('FFFFFF', 5), ...r('AAAAAA', 4), ...r('UUUUUU', 2), ...r('YYYYYY', 3), ...r('VVVVVV', 2), ...r('WWWWWW', 3), ...r('LLLLLL', 3), ...r('KKKKKK', 3), ...r('TTTTTT', 4)],
    small: [...r('SSSSSSFFFFFF', 6), ...r('YYYYYYAAAAAA', 3), ...r('WWWWLLLLUUUU', 3), ...r('KKKKKKVVVVVV', 2), ...r('TTTTTTTTTTTT', 3)],
    medium: [...r('SSSSFFFFYYYY', 6), ...r('WWWWAAAATTTT', 3), ...r('LLLLUUUUKKKK', 2), ...r('VVVVVVVVVVVV', 2)],
    large: [...r('SSSSSSFFFFFFYYYY', 4), 'SSSSSSAAAAAAYYYY', 'WWWWWWAAAAAATTTT', 'WWWWWWLLLLLLTTTT', 'KKKKKKUUUUUUTTTT', 'VVVVVVVVVVVVVVVV'],
    tall: [...r('SSSSSSSSSSSS', 5), ...r('FFFFFFFFFFFF', 4), ...r('YYYYYYYYYYYY', 2), ...r('AAAAAAAAAAAA', 3), ...r('UUUUUUVVVVVV', 2), ...r('WWWWWWLLLLLL', 3), ...r('KKKKKKKKKKKK', 2), ...r('TTTTTTTTTTTT', 3)],
    tower: [...r('SSSSSSFFFFFF', 6), ...r('YYYYYYAAAAAA', 6), ...r('WWWWLLLLUUUU', 4), ...r('KKKKKKVVVVVV', 2), ...r('TTTTTTTTTTTT', 8)],
    ultra: [...r('SSSSSSSFFFFFFFYYYYYTTTTT', 5), ...r('WWWWWWWAAAAAAALLLLLRRRRR', 2), 'VVVVVVVUUUUUUUKKKKKRRRRR'],
  },
  crew: {
    narrow: [...r('SSSSSS', 5), ...r('FFFFFF', 5), ...r('DDDDDD', 5), ...r('YYYYYY', 3), ...r('WWWWWW', 3), ...r('LLLLLL', 3), ...r('KKKKKK', 3), ...r('VVVVVV', 2), ...r('TTTTTT', 4)],
    small: [...r('SSSSSSFFFFFF', 4), ...r('SSSSSSDDDDDD', 2), ...r('YYYYYYDDDDDD', 3), ...r('YYYYYYWWWWWW', 3), ...r('LLLLLLKKKKKK', 2), ...r('VVVVVVVVVVVV', 2), ...r('TTTTTTTTTTTT', 2)],
    medium: [...r('SSSSFFFFFYYY', 3), ...r('SSSSDDDDDYYY', 2), ...r('WWWWDDDDDTTT', 2), ...r('LLLLVVVVVTTT', 2)],
    large: [...r('SSSSSSFFFFFFYYYY', 3), ...r('SSSSSSDDDDDDYYYY', 2), ...r('WWWWWWDDDDDDTTTT', 2), 'LLLLLLKKKKKKTTTT', 'VVVVVVVVVVVVVVVV'],
    tall: [...r('SSSSSSSSSSSS', 4), ...r('FFFFFFFFFFFF', 4), ...r('DDDDDDDDDDDD', 6), ...r('YYYYYYYYYYYY', 3), ...r('WWWWWWLLLLLL', 2), ...r('KKKKKKVVVVVV', 2), ...r('TTTTTTTTTTTT', 3)],
    tower: [...r('SSSSSSSSSSSS', 5), ...r('FFFFFFFFFFFF', 4), ...r('DDDDDDDDDDDD', 6), ...r('YYYYYYYYYYYY', 3), ...r('WWWWWWLLLLLL', 3), ...r('KKKKKKVVVVVV', 2), ...r('TTTTTTTTTTTT', 4)],
    ultra: [...r('SSSSSSSFFFFFFFFYYYYYTTTT', 3), ...r('SSSSSSSDDDDDDDDYYYYYTTTT', 2), 'WWWWWWWDDDDDDDDLLLLLTTTT', 'WWWWWWWDDDDDDDDUUUUUTTTT', 'VVVVVVVVVVVVVVVKKKKKTTTT'],
  },
  foot: {
    narrow: [...r('LLLLLL', 3), ...r('JJJJJJ', 4), ...r('KKKKKK', 3), ...r('OOOOOO', 2), ...r('EEEEEE', 3), ...r('TTTTTT', 5), ...r('RRRRRR', 4)],
    small: [...r('JJJJJJJLLLLL', 3), 'JJJJJJJKKKKK', ...r('EEEEEEEKKKKK', 2), ...r('TTTTTTTOOOOO', 2), ...r('TTTTTTTRRRRR', 3)],
    medium: [...r('JJJJJLLLLTTT', 3), ...r('JJJJJKKKKTTT', 2), 'JJJJJKKKKTTT', ...r('EEEEERRRROOO', 2)],
    large: [...r('JJJJJJJLLLLLTTTT', 3), ...r('JJJJJJJKKKKKTTTT', 2), 'JJJJJJJKKKKKTTTT', ...r('EEEEEEERRRRROOOO', 2)],
    tall: [...r('LLLLLLLLLLLL', 2), ...r('JJJJJJJJJJJJ', 4), ...r('KKKKKKKKKKKK', 2), ...r('EEEEEEOOOOOO', 3), ...r('TTTTTTTTTTTT', 5)],
    tower: [...r('LLLLLLLLLLLL', 3), ...r('JJJJJJJJJJJJ', 5), ...r('KKKKKKOOOOOO', 2), ...r('EEEEEERRRRRR', 3), ...r('TTTTTTTTTTTT', 6)],
    ultra: [...r('JJJJJJJJJLLLLLLEEEETTTTT', 4), 'JJJJJJJJJKKKKKKEEEETTTTT', ...r('RRRRRRRRRKKKKKKOOOOTTTTT', 3)],
  },
};

const cache = new Map<string, LayoutItem[]>();
/** The built-in layout of a view at a window size. A fresh copy: callers may change it. */
export function builtInLayout(view: ViewId, size: SizeClass, local = false): LayoutItem[] {
  const key = `${view}/${size}/${local}`;
  let l = cache.get(key);
  if (!l) cache.set(key, (l = parseLayout(((local && LOCAL_MAPS[view]) || MAPS[view])[size], LEGEND)));
  return l.map((i) => ({ ...i }));
}

/** The view Auto shows for what the player is doing. */
export function autoView(p: { inShip: boolean; role: string }): ViewId {
  if (!p.inShip) return 'foot';
  return p.role === '' || p.role === 'Pilot' ? 'pilot' : 'crew';
}
