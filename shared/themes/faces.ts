import type { FaceId } from './types';

const INTER = "Inter, 'Segoe UI', system-ui, sans-serif";
const face = (name: string) => `'${name}', ${INTER}`;

/**
 * The font stacks. Every face here is shipped with its licence text (fonts.css); letters it lacks come from Inter. A theme may not
 * load a file from anywhere else: the request would give it away.
 * `tracking` is the letter spacing of a large panel title.
 */
export const FACES: Record<FaceId, { family: string; tracking: string }> = {
  inter: { family: INTER, tracking: '0.2em' },
  term: { family: face('Term'), tracking: '0.03em' },
  'term-label': { family: face('Term Label'), tracking: '0.03em' },
  'term-text': { family: face('Term Text'), tracking: '0.03em' },
  glass: { family: face('Glass'), tracking: '0.1em' },
  'glass-tall': { family: face('Glass Tall'), tracking: '0.1em' },
  titillium: { family: face('Titillium Web'), tracking: '0.2em' },
  'barlow-semi-condensed': { family: face('Barlow Semi Condensed'), tracking: '0.2em' },
  'chakra-petch': { family: face('Chakra Petch'), tracking: '0.2em' },
  'jetbrains-mono': { family: face('JetBrains Mono'), tracking: '0.1em' },
  'exo-2': { family: face('Exo 2'), tracking: '0.1em' },
  'mplus-1p': { family: face('M PLUS 1p'), tracking: '0.1em' },
  'archivo-narrow': { family: face('Archivo Narrow'), tracking: '0.1em' },
  'kanit-italic': { family: face('Kanit Italic'), tracking: '0.1em' },
  oxanium: { family: face('Oxanium'), tracking: '0.1em' },
  tomorrow: { family: face('Tomorrow'), tracking: '0.1em' },
  rubik: { family: face('Rubik'), tracking: '0.1em' },
  'bruno-ace': { family: face('Bruno Ace'), tracking: '0.04em' },
  tektur: { family: face('Tektur'), tracking: '0.04em' },
  michroma: { family: face('Michroma'), tracking: '0' },
  rajdhani: { family: face('Rajdhani'), tracking: '0.04em' },
  goldman: { family: face('Goldman'), tracking: '0.02em' },
  'gemunu-libre': { family: face('Gemunu Libre'), tracking: '0.04em' },
  k2d: { family: face('K2D'), tracking: '0.06em' },
  'sofia-sans': { family: face('Sofia Sans Semi Condensed'), tracking: '0.08em' },
  'test-wide': { family: INTER, tracking: '0.62em' },
};
