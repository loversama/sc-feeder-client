/**
 * The form of a theme. A theme dresses the pages: colours, frame, title, bars, keys, ring, lettering,
 * page ground, empty state.
 *
 * There is deliberately no field for size, padding, height or position, so a theme cannot move or hide
 * anything. Meaning colours (OK green, warning amber, damage red, you, party, org) are not here either:
 * they are the same in every theme (see FIXED in check.ts).
 */

/** Every colour is `#rrggbb`, except the three marked as see-through, which may be `rgba()`. */
export interface ThemeColors {
  /** page ground */
  bg: string;
  /** panel surface */
  panel: string;
  /** raised row, key, cell */
  raise: string;
  /** strongest text: values */
  strong: string;
  /** running text */
  text: string;
  /** second text */
  dim: string;
  /** small labels */
  faint: string;
  /** words in panel titles */
  title: string;
  /** frame and divider lines (may be see-through) */
  line: string;
  /** quieter lines between cells (may be see-through) */
  lineSoft: string;
  /** empty part of a bar (may be see-through) */
  track: string;
  /** accent: frames, keys, selected marks */
  acc: string;
  /** lighter accent: section heads, state words */
  accHi: string;
  /** second accent: decoration only */
  acc2: string;
  /** text on a filled accent */
  onAcc: string;
  /** every bar that is not a shield */
  data: string;
  /** a healthy shield. Weak, low and down stay amber, orange and red */
  shield: string;
  /** a calm heart line. Warning and danger stay as everywhere */
  heart: string;
  /** the lighter form of the heart colour */
  heartHi: string;
  /** the solid alarm block, red in every theme. Nothing else may be filled with it */
  alarm: string;
  /** your own name in a loss: a light form of the alarm red that reads as text */
  alarmInk: string;
  /** word or icon on the alarm block */
  onAlarm: string;
}

export interface ThemeFrame {
  shape: 'cut' | 'square' | 'round' | 'notch' | 'brackets' | 'slanted' | 'stepped';
  /** which corners get the shape: top left, top right, bottom right, bottom left */
  corners: [boolean, boolean, boolean, boolean];
  /** size of the corner or slant, fixed px, 0 to 14 */
  size: number;
  line: 'single' | 'double';
}

export interface ThemeTitle {
  style: 'line' | 'band' | 'plate' | 'tab' | 'centred';
  /** small sign before the words */
  mark: 'none' | 'diamond' | 'square' | 'bar' | 'dot' | 'triangle' | 'chevron';
  /** what fills the title row after the words; decoration, goes first when space is short */
  pattern: 'none' | 'hatch' | 'bars' | 'dots' | 'line' | 'dashes' | 'double-line' | 'line-dot' | 'louvre' | 'stripes' | 'arrow' | 'circuit';
  /** signs round the words, as `< TITLE >` */
  wrap: 'none' | 'angles' | 'stars';
}

export interface ThemeKeys {
  style: 'outline' | 'filled' | 'bracket' | 'capsule' | 'slanted';
  selected: 'fill' | 'fill-stars' | 'underline' | 'bracket' | 'outline';
}

export interface ThemeRing {
  /** the dial's outline; the compass, sides and numbers stay where they are */
  shape: 'circle' | 'ellipse';
  line: 'single' | 'double';
  /** the tick scale turns with the heading */
  turning: boolean;
  ticks: 'plain' | 'fine' | 'degree' | 'pointed';
  /** only outside the compass circle, on the still layer */
  ornament: 'none' | 'double' | 'arcs' | 'spikes' | 'layers' | 'chevrons' | 'contour' | 'louvre';
  shields: 'solid' | 'blocks' | 'outline' | 'bracket' | 'wedge' | 'arcs' | 'cased-arcs';
  /** the numbers of the four shield sides */
  numbers: 'plain' | 'underlined';
}

/**
 * Lettering: panel titles, values, running text, and the big speed number each take a face of their own.
 * A face used for values or numbers needs digits of one width, so nothing jumps while they change.
 */
export type FaceId =
  | 'inter' | 'term' | 'term-label' | 'term-text' | 'glass' | 'glass-tall' | 'titillium' | 'barlow-semi-condensed' | 'chakra-petch'
  | 'jetbrains-mono' | 'exo-2' | 'mplus-1p' | 'archivo-narrow' | 'kanit-italic' | 'oxanium' | 'tomorrow' | 'rubik' | 'bruno-ace'
  | 'tektur' | 'michroma' | 'rajdhani' | 'goldman' | 'gemunu-libre' | 'k2d' | 'sofia-sans'
  /** only for the worst-case test theme: titles about half as wide again */
  | 'test-wide';

export interface Theme {
  id: string;
  name: string;
  /** made-up themes for tests; never offered to players */
  test?: boolean;
  color: ThemeColors;
  /** the armour of the drawn 3D person while unhurt, where the accent itself would read as an injury (shared/themes/figure.ts) */
  figure?: string;
  frame: ThemeFrame;
  title: ThemeTitle;
  keys: ThemeKeys;
  /** same height and same meaning in all of them */
  bars: 'blocks' | 'ticks' | 'slanted' | 'outlined' | 'smooth' | 'framed';
  /** system lamps and status marks */
  lamps: 'cell' | 'capsule' | 'bracket' | 'eight';
  /** every word in capitals, names and running text too */
  capitals: boolean;
  /** a value that is low: its colour alone, or a box round it as well */
  lowValues: 'plain' | 'boxed';
  /** what fills a trend line down to its base */
  graph: 'area' | 'dots';
  ring: ThemeRing;
  face: { title: FaceId; value: FaceId; text: FaceId; number: FaceId };
  /** the page ground only, still, never under a camera or the map */
  ground: 'none' | 'scanlines' | 'honeycomb' | 'grid' | 'plates';
  /** how an empty or waiting state frames its one line */
  empty: 'plain' | 'dashes' | 'box' | 'strokes' | 'brackets' | 'rays';
}
