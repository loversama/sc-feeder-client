/**
 * Ship size classes + top-down outlines for the live HUD and the event feed.
 *
 * Resolution order for an outline: exact per-ship outline (SHIP_CLASS_OUTLINES, keyed by the
 * normalised class name, e.g. `aegs_gladius`) -> generic outline of the ship's size class -> a
 * generic fallback. Real per-ship silhouettes can be dropped into SHIP_CLASS_OUTLINES later
 * without touching any component.
 *
 * Every outline is drawn in a 100x100 box, centred on (50,50), nose pointing UP (towards y=0).
 */

export type ShipSize = 'ground' | 'snub' | 'small' | 'medium' | 'large' | 'capital';

export const SHIP_SIZE_LABEL: Record<ShipSize, string> = {
  ground: 'Ground vehicle',
  snub: 'Snub',
  small: 'Small ship',
  medium: 'Medium ship',
  large: 'Large ship',
  capital: 'Capital ship',
};

/** Short tag for chips ("S", "M", ...). */
export const SHIP_SIZE_SHORT: Record<ShipSize, string> = {
  ground: 'GV',
  snub: 'XS',
  small: 'S',
  medium: 'M',
  large: 'L',
  capital: 'XL',
};

/**
 * Keyword table, checked in order (first hit wins). Keywords match whole `_`-separated tokens
 * of the lower-cased class name, or a token prefix when they end in `*`.
 * Approximate on purpose: it only picks a silhouette and a size chip.
 */
const SIZE_KEYWORDS: [ShipSize, string[]][] = [
  ['capital', ['idris', 'javelin', 'kraken', 'polaris', 'bengal', 'pioneer', 'liberator', 'endeavor', 'nautilus', 'orion', 'arrastra', 'hull_d', 'hull_e', 'expanse', 'merchantman']],
  ['large', ['carrack', 'constellation', 'corsair', 'hammerhead', 'reclaimer', 'caterpillar', '890j*', '890', 'hercules', 'starlifter', 'c2', 'm2', 'a2', 'starfarer', 'retaliator', 'perseus', 'ironclad', 'galaxy', 'railen', 'starlancer', 'hull_c', 'odyssey', 'genesis', 'valkyrie', 'zeus_cl', 'polaris_tender', 'paladin', 'legionnaire', 'e1', 'spirit_e1']],
  ['medium', ['freelancer', 'cutlass', 'redeemer', 'vanguard', 'asgard', 'zeus', 'spirit', 'raft', 'mole', 'hull_b', 'hermes', 'mercury', 'msr', 'prowler', 'srv', 'apollo', 'clipper', 'mpuv', 'ares', 'taurus', 'andromeda', 'aquila', 'phoenix', 'crucible', 'nomad', 'vulture', 'salvation', 'retribution', 'intrepid', 'endurance', 'shiv']],
  ['ground', ['cyclone', 'ursa', 'nova', 'roc', 'mule', 'storm', 'ballista', 'spartan', 'lynx', 'ptv', 'stv', 'greycat', 'tumbril', 'rover', 'buggy', 'atls', 'centurion_ag', 'mtc', 'csv', 'g12', 'pulse_lx', 'hovercycle']],
  ['snub', ['p52', 'p72', 'merlin', 'archimedes', 'fury', 'pulse', 'dragonfly', 'nox', 'x1', 'pisces', 'snub', 'csv_sm', 'mpuv_1p']],
  ['small', ['aurora', 'mustang', 'arrow', 'gladius', 'hornet', 'f7a', 'f7c', 'f7cm', 'avenger', 'sabre', 'blade', 'scythe', 'glaive', 'khartu', 'scout', 'talon', 'buccaneer', 'cutter', '100i', '125a', '135c', '300i', '315p', '325a', '350r', 'hawk', 'herald', 'prospector', 'razor', 'reliant', 'ghost', 'eclipse', 'defender', 'gladiator', 'terrapin', 'wolf', 'l21', 'l22', 'syulen', 'golem', 'mantis', 'hull_a', 'vulcan', 'harbinger', 'stinger', 'peregrine', 'mirai', 'guardian', 'fortune', 'sentinel', 'warlock', 'starlight', 'meteor', 'comet', 'lightning', 'tracker', 'hurricane', 'banu']],
];

/** `RSI_Galaxy_877609015558` -> `rsi_galaxy` (drops the trailing entity id). */
export const normalizeShipClass = (raw: unknown): string => {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  return raw.trim().toLowerCase().replace(/_\d{5,}$/, '').replace(/\s+/g, '_');
};

/** Size class from a ship class / name (`AEGS_Gladius`, `Drake Cutlass Black`, ...); null when unknown. */
export const shipSizeClass = (raw: unknown, typeHint?: unknown): ShipSize | null => {
  const hint = typeof typeHint === 'string' ? typeHint.toLowerCase() : '';
  if (/ground|land|wheeled|tracked|rover/.test(hint)) return 'ground';
  const cls = normalizeShipClass(raw).replace(/[-\s]+/g, '_');
  if (!cls) return null;
  const tokens = cls.split('_').filter(Boolean);
  const joined = `_${tokens.join('_')}_`;
  for (const [size, words] of SIZE_KEYWORDS) {
    for (const w of words) {
      if (w.endsWith('*')) {
        const p = w.slice(0, -1);
        if (tokens.some((t) => t.startsWith(p))) return size;
      } else if (w.includes('_') ? joined.includes(`_${w}_`) : tokens.includes(w)) {
        return size;
      }
    }
  }
  return null;
};

// --- outlines ---------------------------------------------------------------------------------

export interface ShipOutline {
  /** Outer hull silhouette (filled). */
  hull: string;
  /** Inner detail strokes (cockpit, panel lines, engines). */
  details?: string[];
  /** Half-extents of the silhouette in box units; the shield ellipse is drawn around these. */
  rx: number;
  ry: number;
}

/** Generic silhouette per size class. */
export const SIZE_OUTLINES: Record<ShipSize | 'generic', ShipOutline> = {
  snub: {
    hull: 'M50 30 L55 44 L63 55 L60 66 L54 68 L46 68 L40 66 L37 55 L45 44 Z',
    details: ['M50 36 L53 46 L47 46 Z', 'M46 68 v4 M54 68 v4'],
    rx: 15,
    ry: 21,
  },
  small: {
    hull: 'M50 17 L55 33 L56 44 L79 57 L80 64 L57 62 L56 71 L63 79 L62 84 L38 84 L37 79 L44 71 L43 62 L20 64 L21 57 L44 44 L45 33 Z',
    details: ['M50 25 L53.5 37 L46.5 37 Z', 'M44 50 L56 50', 'M45 84 v4 M55 84 v4', 'M28 60 L40 58 M72 60 L60 58'],
    rx: 32,
    ry: 36,
  },
  medium: {
    hull: 'M50 12 L57 20 L60 38 L75 45 L78 60 L65 63 L65 78 L59 88 L41 88 L35 78 L35 63 L22 60 L25 45 L40 38 L43 20 Z',
    details: ['M50 18 L54 28 L46 28 Z', 'M42 44 L58 44 M41 56 L59 56 M41 70 L59 70', 'M44 88 v4 M50 88 v4 M56 88 v4'],
    rx: 30,
    ry: 41,
  },
  large: {
    hull: 'M50 6 L56 13 L59 30 L71 38 L73 55 L66 60 L66 82 L60 93 L40 93 L34 82 L34 60 L27 55 L29 38 L41 30 L44 13 Z',
    details: ['M50 12 L53 20 L47 20 Z', 'M41 36 L59 36 M40 48 L60 48 M40 62 L60 62 M40 76 L60 76', 'M42 93 v4 M50 93 v4 M58 93 v4'],
    rx: 26,
    ry: 47,
  },
  capital: {
    hull: 'M50 3 L54 10 L56 28 L63 36 L63 58 L59 63 L59 88 L55 97 L45 97 L41 88 L41 63 L37 58 L37 36 L44 28 L46 10 Z',
    details: ['M50 9 L52 16 L48 16 Z', 'M44 34 L56 34 M42 46 L58 46 M42 58 L58 58 M44 72 L56 72 M44 84 L56 84', 'M47 97 v3 M53 97 v3'],
    rx: 16,
    ry: 49,
  },
  ground: {
    hull: 'M39 24 H61 Q66 24 66 29 V71 Q66 76 61 76 H39 Q34 76 34 71 V29 Q34 24 39 24 Z',
    details: ['M28 30 h5 v13 h-5 Z M67 30 h5 v13 h-5 Z M28 57 h5 v13 h-5 Z M67 57 h5 v13 h-5 Z', 'M40 32 H60 V42 H40 Z'],
    rx: 26,
    ry: 30,
  },
  generic: {
    hull: 'M50 20 L72 76 L50 66 L28 76 Z',
    details: ['M50 32 L54 44 L46 44 Z'],
    rx: 26,
    ry: 32,
  },
};

/**
 * Per-ship outlines keyed by normalised class name (see normalizeShipClass), e.g.
 *   aegs_gladius: { hull: 'M50 15 ...', details: [...], rx: 30, ry: 36 },
 * Empty for now: every ship falls back to its size-class outline.
 */
export const SHIP_CLASS_OUTLINES: Record<string, ShipOutline> = {};

export interface ResolvedOutline {
  outline: ShipOutline;
  size: ShipSize | null;
  source: 'class' | 'size' | 'fallback';
}

export const resolveShipOutline = (className: unknown, typeHint?: unknown, name?: unknown): ResolvedOutline => {
  const key = normalizeShipClass(className);
  // Try the exact class, then the class without its variant suffix (aegs_gladius_pirate -> aegs_gladius).
  if (key) {
    const parts = key.split('_');
    for (let n = parts.length; n >= 2; n--) {
      const hit = SHIP_CLASS_OUTLINES[parts.slice(0, n).join('_')];
      if (hit) return { outline: hit, size: shipSizeClass(className, typeHint), source: 'class' };
    }
  }
  const size = shipSizeClass(className, typeHint) ?? shipSizeClass(name, typeHint);
  if (size) return { outline: SIZE_OUTLINES[size], size, source: 'size' };
  return { outline: SIZE_OUTLINES.generic, size: null, source: 'fallback' };
};
