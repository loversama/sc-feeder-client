/**
 * A shop's code in the game log ("SCShop_Pyro_RestStop_BlackMarket_FPSItems") read into words: what it is and where.
 * From the code's own parts and the game's shop names (its texts "shop_name_*"); nothing else is added. A part nobody
 * can read (FW, MPOH, a number) is left out, and a code with nothing readable is a "Shop". The code is never shown.
 * Self-contained: the same file as the server's (src/shops/shop-names.ts); change both.
 */
export interface ShopReading {
  /** "Black market" */
  name: string;
  /** "rest stops in Pyro", "New Babbage" */
  where?: string;
  /** map place id of `where`, when it is a place or lies in one system */
  placeId?: string;
}

/** squashed words of the code -> the game's name for the shop */
const BRANDS: Record<string, string> = {
  aparelli: 'Aparelli', astroarmada: 'Astro Armada', casaba: 'Casaba Outlet', casabaoutlets: 'Casaba Outlet', centermass: 'CenterMass',
  conscientiousobjects: 'Conscientious Objects', cordrys: "Cordry's", cousincrows: "Cousin Crow's", covalex: 'Covalex Shipping',
  cubbyblast: 'Cubby Blast', dumpersdepot: "Dumper's Depot", ellroys: "Ellroy's", factoryline: 'Factory Line', kctrending: 'KC Trending',
  kelto: 'Kel-To', livefire: 'Live Fire Weapons', makau: 'Makau', newdeal: 'New Deal', omegapro: 'Omega Pro', platinumbay: 'Platinum Bay',
  providencesurplus: 'Providence Surplus', regalluxuryrentals: 'Regal Luxury Rentals', shubininterstellar: 'Shubin Interstellar',
  skutters: 'Skutters', tammanyandsons: 'Tammany and Sons', teachs: "Teach's Ship Shop", travelerrentals: 'Traveler Rentals',
  vantagerentals: 'Vantage Rentals', whammers: "Whammer's",
  // brands the game's texts have no shop name for: the code's own words, written as words
  crusadershowroom: 'Crusader Showroom', nyxnax: 'Nyx Nax', freedomfood: 'Freedom Food', nearbeer: 'Near Beer', hdshowcase: 'HD Showcase',
};

/** squashed words -> how they are written; '' = says nothing to a player (sizes, variants, layout words) */
const WORDS: Record<string, string> = {
  s: '', m: '', h: '', a: '', b: '', c: '', d: '', xs: '', sm: '', sml: '', small: '', med: '', lg: '', lt: '', sa: '', ht: '', fw: '', mpoh: '',
  base: '', int: '', ext: '', ovrly: '', indy: '', lobby: '', interior: '', rund: '', rundown: '', rdwn: '', bsd: '', set: '', col: '',
  colonialismoutpost: '', entity: '', item: '', fpsitems: '', teachs: '',
  otlw: 'outlaw', armor: 'armour', weaponsarmor: 'weapons and armour', shipweapon: 'ship weapons', conveniance: 'convenience',
  friedgrub: 'fried grub', skeweredrats: 'skewered rats', spgiftshop: 'spaceport gift shop', utilstation: 'utility station',
  mrecart: 'MRE cart', mrestall: 'MRE stall', cbd: 'CBD', l19int: 'L19', chuan: 'Chuan',
};

/** maker codes the expo names its stands by */
const MAKERS: Record<string, string> = {
  aegs: 'Aegis', anvil: 'Anvil', anvl: 'Anvil', aopoa: 'Aopoa', argo: 'Argo', banu: 'Banu', cnou: 'C.O.', crus: 'Crusader', drak: 'Drake',
  espr: 'Esperia', grin: 'Greycat', krig: 'Kruger', misc: 'MISC', origin: 'Origin', rsi: 'RSI', tmbl: 'Tumbril',
};

/** What a code says about where it is; the first that matches wins. The match is taken out of the name. */
const PLACES: Array<[RegExp, string, string?]> = [
  [/New_?Bab(bage)?/i, 'New Babbage', 'new-babbage'],
  [/Area_?18|(?<=_)A18(?=_|$)/i, 'Area18', 'area18'],
  [/Orison_?SP(?=_|$)/i, 'Orison spaceport', 'orison'],
  [/Orison/i, 'Orison', 'orison'],
  [/Lorville/i, 'Lorville', 'lorville'],
  [/Levski/i, 'Levski', 'levski'],
  [/Grim_?HEX/i, 'GrimHEX', 'grimhex'],
  [/Pyro_?(R_?Stop(Rund)?|Rest_?Stop)/i, 'rest stops in Pyro', 'pyro'],
  [/Pyro_?Station/i, 'stations in Pyro', 'pyro'],
  [/Pyro_Trading_?post/i, 'trading posts in Pyro', 'pyro'],
  [/Rest_?Stop|(?<=_)RStop/i, 'rest stops'],
  [/Truck_?stop\d*/i, 'truck stops'],
  [/Drlct_Stmnt/i, 'derelict settlements'],
  [/drlct_habs/i, 'derelict habitats'],
  [/Drlct_Stanton/i, 'derelict sites in Stanton', 'stanton'],
  [/Trdpst/i, 'trading posts'],
  [/Nyx_?Social/i, 'Nyx', 'nyx'],
  [/IAE(\d{4})?/i, 'Intergalactic Aerospace Expo'],
  [/DefenseCon/i, 'DefenseCon'],
];

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** "KeltoShipServices" -> Kelto Ship Services; "KCTrending" -> KC Trending */
const camel = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(' ');

export function readShop(code: string | null | undefined): ShopReading {
  let rest = String(code ?? '').trim().replace(/^SCShop_?/i, '').replace(/-\d+$/, '');
  let where: string | undefined, placeId: string | undefined;
  for (const [re, name, id] of PLACES) {
    const hit = re.exec(rest);
    if (!hit) continue;
    where = name;
    placeId = id;
    rest = `${rest.slice(0, hit.index)}_${rest.slice(hit.index + hit[0].length)}`;
    break;
  }
  const expo = where === 'Intergalactic Aerospace Expo';
  const parts = rest.split(/[_\s]+/).filter((p) => p && !/^\d+$/.test(p));
  const words: string[] = [];
  const makers: string[] = [];
  let brand = '';
  // a brand can span several parts ("Dumpers_Depot", "CousinCrows"): the longest run of words that is one wins
  const tokens = parts.flatMap((p) => (WORDS[p.toLowerCase()] !== undefined || BRANDS[squash(p)] ? [p] : camel(p)));
  for (let i = 0; i < tokens.length; ) {
    let n = Math.min(3, tokens.length - i);
    while (n > 0 && !BRANDS[squash(tokens.slice(i, i + n).join(''))]) n--;
    if (n) {
      brand ||= BRANDS[squash(tokens.slice(i, i + n).join(''))];
      i += n;
      continue;
    }
    const key = squash(tokens[i++]);
    if (expo && MAKERS[key]) makers.push(MAKERS[key]);
    else {
      const word = WORDS[key] ?? key;
      if (word) words.push(word);
    }
  }
  // "stall skewered rats noodles" reads better with the stall last
  for (const kind of ['stall', 'cart']) {
    const at = words.indexOf(kind);
    if (at >= 0) words.push(...words.splice(at, 1));
  }
  // "Burrito bar food", "Food MRE cart": the other words already say it; "Teach's Ship Shop ship items" says ship twice
  let kept = brand || words.length > 1 ? words.filter((w) => w !== 'food') : words;
  if (/\bShip\b/.test(brand)) kept = kept.filter((w) => w !== 'ship');
  let name = [...new Set(kept)].join(' ');
  if (name === 'outlaw') name = 'outlaw shop';
  if (makers.length) name = `${makers.length > 1 ? `${makers.slice(0, -1).join(', ')} and ${makers[makers.length - 1]}` : makers[0]} stand`;
  name = brand ? [brand, name].filter(Boolean).join(' ') : name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Shop';
  return { name, ...(where ? { where } : {}), ...(placeId ? { placeId } : {}) };
}

/** "Black market, rest stops in Pyro" */
export const shopText = (code: string | null | undefined): string => {
  const r = readShop(code);
  return [r.name, r.where].filter(Boolean).join(', ');
};
