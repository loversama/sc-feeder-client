// Copy of the website's utils/places/data.ts (a7870e42), the one list behind /map. Change it there, then copy it here.
/**
 * The places VOIDLOG knows how to put on the map: the ONE list behind /map, map links in the feed and the
 * Telemetry page. `id` is ours and stable (it is what /map?location= ends up with); everything the game, the logs
 * or our own tables call the same place is an alias (see resolve.ts).
 *
 * What this file claims, and what it does not:
 *  - names, parents and order from the star are facts about the game. Sources: the game's own telemetry and
 *    Game.log names, our zone tables, and (for names and parents in Pyro and Nyx) the public Star Citizen wiki.
 *  - there are NO coordinates here. Where things really are is in generated.ts (GEO, made by
 *    scripts/map-data/starmap-import.ts from StarMap, starmap.space, by Graupunkt and contributors). How they are
 *    drawn from that is decided in utils/starmap/layout.ts.
 *  - outposts and asteroid bases are not listed here: there are hundreds, and generated.ts adds them (EXTRA_PLACES).
 *  - `unplaced` = we know it exists in that system but not where: it is listed, never drawn at a made-up spot.
 */
import { EXTRA_PLACES } from './generated';
import { ZONE_ALIASES } from './zone-aliases';
import { GAME_NAMES } from './game-names';

export type PlaceKind =
  | 'system' | 'star' | 'planet' | 'moon' | 'city' | 'station' | 'lagrange' | 'gateway' | 'belt' | 'asteroid' | 'outpost';

export type Place = {
  id: string;
  name: string;
  kind: PlaceKind;
  /** id of the place it belongs to (a moon's planet, a city's planet or asteroid, a planet's system). */
  parent?: string;
  system: string;
  /** "Stanton IV", "MIC-L1", "Pyro V a" */
  designation?: string;
  /** Planets and belts: order outward from the star (1 = innermost). */
  order?: number;
  /** Lagrange points: which planet's, and 1-5. */
  lagrange?: 1 | 2 | 3 | 4 | 5;
  /** Gateways: the system on the other side. */
  leadsTo?: string;
  /** In orbit around its parent (stations) rather than on the surface. */
  orbital?: boolean;
  blurb?: string;
  unplaced?: boolean;
  /**
   * A minor place (QV breakers, Wikelo Emporium stations, places the server learned): on the map only when you come
   * close, like outposts, or when it is hovered, picked, searched or followed; listed last, under "Other places".
   */
  minor?: boolean;
  aliases?: string[];
};

const L = (n: number) => n as 1 | 2 | 3 | 4 | 5;

/** Game.log zone stems that carry the planet number as well as its name. */
const STEM: Record<string, string> = { hurston: 'Stanton_1_Hurston', crusader: 'Stanton_2_Crusader', arccorp: 'Stanton_3_ArcCorp', microtech: 'Stanton_4_microTech' };

type LStations = Array<[n: number, name: string | null, aliases?: string[]]>;

/** A planet's Lagrange points. `code` = HUR, CRU, ... / PYR1 ...; `raw` = the game's id stem for the rest stops. */
function lagranges(system: string, planet: string, planetName: string, code: string, raw: string, list: LStations): Place[] {
  return list.map(([n, name, aliases]) => {
    const point = `${code}-L${n}`;
    return {
      id: point.toLowerCase(),
      name: name ?? point,
      kind: 'lagrange' as const,
      parent: system,
      system,
      designation: point,
      lagrange: L(n),
      blurb: name ? `Station at ${planetName}'s L${n} point.` : `${planetName}'s L${n} point.`,
      aliases: [point, `RR_${raw}_L${n}`, `${raw}_L${n}`, `${planet}_L${n}`, ...(STEM[planet] ? [`${STEM[planet]}_L${n}`] : []), ...(name ? [`${point} ${name}`] : []), ...(aliases ?? [])],
    };
  });
}

/** The places written by hand. Outposts and asteroid bases come from generated.ts. */
export const HAND_PLACES: Place[] = [
  // ---- Stanton -------------------------------------------------------------------------------------------------
  { id: 'stanton', name: 'Stanton', kind: 'system', system: 'stanton', designation: 'UEE system', blurb: 'Four corporate-owned worlds. Where most citizens start.', aliases: ['StantonSolarSystem', 'Stanton System'] },
  { id: 'stanton-star', name: 'Stanton', kind: 'star', parent: 'stanton', system: 'stanton', designation: 'Star', aliases: ['StantonStar'] },

  { id: 'hurston', name: 'Hurston', kind: 'planet', parent: 'stanton', system: 'stanton', designation: 'Stanton I', order: 1, blurb: 'Hurston Dynamics. Mined-out, polluted, heavily industrial.', aliases: ['Stanton1', 'Stanton_1_Hurston', 'Stanton I'] },
  { id: 'lorville', name: 'Lorville', kind: 'city', parent: 'hurston', system: 'stanton', blurb: 'Landing zone and capital of Hurston.', aliases: ['Stanton1_Lorville', 'Stanton_1_Hurston_Lorville', 'ObjectContainer_Lorville_City'] },
  { id: 'everus-harbor', name: 'Everus Harbor', kind: 'station', orbital: true, parent: 'hurston', system: 'stanton', blurb: 'Station in orbit above Lorville.', aliases: ['RR_HUR_LEO', 'Stanton_1_Hurston_EverusHarbor'] },
  { id: 'arial', name: 'Arial', kind: 'moon', parent: 'hurston', system: 'stanton', designation: 'Stanton I a', order: 1, aliases: ['Stanton1a', 'Stanton_1a_Ariel', 'Stanton_1a_Arial', 'Ariel'] },
  { id: 'aberdeen', name: 'Aberdeen', kind: 'moon', parent: 'hurston', system: 'stanton', designation: 'Stanton I b', order: 2, aliases: ['Stanton1b', 'Stanton_1b_Aberdeen', 'Stanton_1_Hurston_Aberdeen'] },
  { id: 'klescher', name: 'Klescher Rehabilitation Facility', kind: 'outpost', parent: 'aberdeen', system: 'stanton', blurb: 'Prison.', aliases: ['Klescher', 'klescher_rehabilitation_facility'] },
  { id: 'magda', name: 'Magda', kind: 'moon', parent: 'hurston', system: 'stanton', designation: 'Stanton I c', order: 3, aliases: ['Stanton1c', 'Stanton_1c_Magda', 'Stanton_1_Hurston_Magda'] },
  { id: 'ita', name: 'Ita', kind: 'moon', parent: 'hurston', system: 'stanton', designation: 'Stanton I d', order: 4, aliases: ['Stanton1d', 'Stanton_1d_Ita', 'Stanton_1_Hurston_Ita'] },
  ...lagranges('stanton', 'hurston', 'Hurston', 'HUR', 'HUR', [[1, 'Green Glade Station'], [2, 'Faithful Dream Station'], [3, 'Thundering Express Station'], [4, 'Melodic Fields Station'], [5, 'High Course Station']]),

  { id: 'crusader', name: 'Crusader', kind: 'planet', parent: 'stanton', system: 'stanton', designation: 'Stanton II', order: 2, blurb: 'Gas giant. Crusader Industries builds ships on its floating platforms.', aliases: ['Stanton2', 'Stanton_2_Crusader', 'Stanton II'] },
  { id: 'orison', name: 'Orison', kind: 'city', parent: 'crusader', system: 'stanton', blurb: 'Landing zone on platforms in the clouds of Crusader.', aliases: ['Stanton2_Orison', 'Stanton_2_Crusader_Orison', 'orison_loc'] },
  { id: 'seraphim-station', name: 'Seraphim Station', kind: 'station', orbital: true, parent: 'crusader', system: 'stanton', blurb: 'Station in orbit above Orison.', aliases: ['RR_CRU_LEO', 'rs_ext_cru-leo1', 'Seraphim'] },
  { id: 'cellin', name: 'Cellin', kind: 'moon', parent: 'crusader', system: 'stanton', designation: 'Stanton II a', order: 1, aliases: ['Stanton2a', 'Stanton_2a_Cellin', 'Stanton_2_Crusader_Cellin'] },
  { id: 'security-post-kareah', name: 'Security Post Kareah', kind: 'outpost', orbital: true, parent: 'cellin', system: 'stanton', aliases: ['Kareah', 'Stanton_2a_Cellin_Kareah'] },
  { id: 'daymar', name: 'Daymar', kind: 'moon', parent: 'crusader', system: 'stanton', designation: 'Stanton II b', order: 2, aliases: ['Stanton2b', 'Stanton_2b_Daymar', 'Stanton_2_Crusader_Daymar'] },
  { id: 'yela', name: 'Yela', kind: 'moon', parent: 'crusader', system: 'stanton', designation: 'Stanton II c', order: 3, blurb: 'Icy moon with its own asteroid ring.', aliases: ['Stanton2c', 'Stanton_2c_Yela', 'Stanton_2_Crusader_Yela'] },
  { id: 'grimhex', name: 'GrimHEX', kind: 'station', orbital: true, parent: 'yela', system: 'stanton', blurb: 'Outlaw station in the ring of Yela.', aliases: ['grimhex_oc', 'Grim HEX'] },
  ...lagranges('stanton', 'crusader', 'Crusader', 'CRU', 'CRU', [[1, 'Ambitious Dream Station'], [2, null], [3, null], [4, 'Shallow Fields Station'], [5, 'Beautiful Glen Station']]),
  { id: 'covalex-gundo', name: 'Covalex Shipping Hub Gundo', kind: 'station', orbital: true, parent: 'daymar', system: 'stanton', blurb: 'Covalex shipping hub in orbit around Daymar.', aliases: ['Covalex Gundo', 'Gundo', 'OOC_CovalexShippingHub'] },

  { id: 'aaron-halo', name: 'Aaron Halo', kind: 'belt', parent: 'stanton', system: 'stanton', designation: 'Asteroid belt', order: 2.5, blurb: "Broad asteroid belt round Stanton. Crusader's orbit runs through it." },

  { id: 'arccorp', name: 'ArcCorp', kind: 'planet', parent: 'stanton', system: 'stanton', designation: 'Stanton III', order: 3, blurb: 'A world almost entirely covered in city.', aliases: ['Stanton3', 'Stanton_3_ArcCorp', 'Stanton III'] },
  { id: 'area18', name: 'Area18', kind: 'city', parent: 'arccorp', system: 'stanton', blurb: 'Landing zone on ArcCorp.', aliases: ['Stanton3_Area18', 'Stanton_3_ArcCorp_Area18', 'area18_city_objectcontainer', 'oc_a18_sp_int', 'Area 18'] },
  { id: 'baijini-point', name: 'Baijini Point', kind: 'station', orbital: true, parent: 'arccorp', system: 'stanton', blurb: 'Station in orbit above Area18.', aliases: ['RR_ARC_LEO', 'Stanton_3_ArcCorp_BaijiniPoint'] },
  { id: 'lyria', name: 'Lyria', kind: 'moon', parent: 'arccorp', system: 'stanton', designation: 'Stanton III a', order: 1, aliases: ['Stanton3a', 'Stanton_3a_Lyria', 'Stanton_3_ArcCorp_Lyria'] },
  { id: 'wala', name: 'Wala', kind: 'moon', parent: 'arccorp', system: 'stanton', designation: 'Stanton III b', order: 2, aliases: ['Stanton3b', 'Stanton_3b_Wala', 'Stanton_3_ArcCorp_Wala'] },
  ...lagranges('stanton', 'arccorp', 'ArcCorp', 'ARC', 'ARC', [[1, 'Wide Forest Station'], [2, 'Lively Pathway Station'], [3, 'Modern Express Station'], [4, 'Faint Glen Station'], [5, 'Yellow Core Station']]),

  { id: 'microtech', name: 'microTech', kind: 'planet', parent: 'stanton', system: 'stanton', designation: 'Stanton IV', order: 4, blurb: 'Cold, cloud-covered home of the mobiGlas.', aliases: ['Stanton4', 'Stanton_4_microTech', 'Stanton IV'] },
  { id: 'new-babbage', name: 'New Babbage', kind: 'city', parent: 'microtech', system: 'stanton', blurb: 'Landing zone and capital of microTech.', aliases: ['Stanton4_NewBabbage', 'Stanton_4_Microtech_NewBabbage', 'newbabbage_loc'] },
  { id: 'port-tressler', name: 'Port Tressler', kind: 'station', orbital: true, parent: 'microtech', system: 'stanton', blurb: 'Station in orbit above New Babbage.', aliases: ['RR_MIC_LEO', 'Stanton_4_Microtech_PortTressler'] },
  { id: 'calliope', name: 'Calliope', kind: 'moon', parent: 'microtech', system: 'stanton', designation: 'Stanton IV a', order: 1, aliases: ['Stanton4a', 'Stanton_4a_Calliope', 'Stanton_4_Microtech_Calliope'] },
  { id: 'clio', name: 'Clio', kind: 'moon', parent: 'microtech', system: 'stanton', designation: 'Stanton IV b', order: 2, aliases: ['Stanton4b', 'Stanton_4b_Clio'] },
  { id: 'euterpe', name: 'Euterpe', kind: 'moon', parent: 'microtech', system: 'stanton', designation: 'Stanton IV c', order: 3, aliases: ['Stanton4c', 'Stanton_4c_Euterpe'] },
  ...lagranges('stanton', 'microtech', 'microTech', 'MIC', 'MIC', [[1, 'Shallow Frontier Station'], [2, 'Long Forest Station'], [3, 'Endless Odyssey Station'], [4, 'Red Crossroads Station'], [5, 'Modern Icarus Station']]),

  { id: 'stanton-pyro-gateway', name: 'Pyro Gateway', kind: 'gateway', parent: 'stanton', system: 'stanton', leadsTo: 'pyro', designation: 'Jump point', blurb: 'Station at the jump point from Stanton to Pyro.', aliases: ['RR_JP_StantonPyro', 'Stanton-Pyro Jump Point', 'Pyro Gateway (Stanton)'] },
  { id: 'stanton-nyx-gateway', name: 'Nyx Gateway', kind: 'gateway', parent: 'stanton', system: 'stanton', leadsTo: 'nyx', designation: 'Jump point', blurb: 'Station at the jump point from Stanton to Nyx, far out and about 20 Gm above the plane of the planets. It used to be the Magnus Gateway.', aliases: ['RR_JP_StantonNyx', 'RR_JP_StantonMagnus', 'Stanton-Magnus Jump Point', 'Stanton-Nyx Jump Point', 'Magnus Gateway', 'Nyx Gateway (Stanton)'] },
  { id: 'stanton-terra-gateway', name: 'Terra Gateway', kind: 'gateway', parent: 'stanton', system: 'stanton', designation: 'Jump point', blurb: 'Station at the Terra jump point. Terra itself is not in the game yet.', aliases: ['RR_JP_StantonTerra', 'Stanton-Terra Jump Point', 'Terra Gateway (Stanton)'] },
  ...[['Dasi', 'Hurston', 1], ['Selo', 'Crusader', 2], ['Kinga', 'microTech', 4]].map(([n, near, planet]): Place => ({ id: `wikelo-${String(n).toLowerCase()}`, name: `Wikelo Emporium ${n} Station`, kind: 'station', parent: 'stanton', minor: true, system: 'stanton', designation: 'Wikelo Emporium', blurb: `Wikelo's trading post in open space, about 2 Gm from ${near}.`, aliases: [`Wikelo ${n}`, `Wikelo Emporium ${n}`, `TheCollectorAsteroid_Stanton${planet}`] })),

  // ---- Pyro ----------------------------------------------------------------------------------------------------
  { id: 'pyro', name: 'Pyro', kind: 'system', system: 'pyro', designation: 'Unclaimed system', blurb: 'Lawless system around an unstable flare star.', aliases: ['PyroSolarSystem', 'Pyro System'] },
  { id: 'pyro-star', name: 'Pyro', kind: 'star', parent: 'pyro', system: 'pyro', designation: 'Flare star', aliases: ['PyroStar'] },
  { id: 'pyro-i', name: 'Pyro I', kind: 'planet', parent: 'pyro', system: 'pyro', designation: 'Pyro I', order: 1, aliases: ['Pyro1'] },
  { id: 'monox', name: 'Monox', kind: 'planet', parent: 'pyro', system: 'pyro', designation: 'Pyro II', order: 2, aliases: ['Pyro2', 'Pyro II', 'Pyro_2_Monox'] },
  { id: 'bloom', name: 'Bloom', kind: 'planet', parent: 'pyro', system: 'pyro', designation: 'Pyro III', order: 3, aliases: ['Pyro3', 'Pyro III', 'Pyro_3_Bloom'] },
  { id: 'orbituary', name: 'Orbituary', kind: 'station', orbital: true, parent: 'bloom', system: 'pyro', blurb: 'Station in orbit around Bloom.', aliases: ['RR_P3_LEO', 'pyro3_orbituary'] },
  { id: 'pyro-v', name: 'Pyro V', kind: 'planet', parent: 'pyro', system: 'pyro', designation: 'Pyro V', order: 5, blurb: 'Green gas giant with six moons, plus the captured Pyro IV.', aliases: ['Pyro5'] },
  { id: 'ignis', name: 'Ignis', kind: 'moon', parent: 'pyro-v', system: 'pyro', designation: 'Pyro V a', order: 1, aliases: ['Pyro5a', 'Pyro_5a_Ignis'] },
  { id: 'vatra', name: 'Vatra', kind: 'moon', parent: 'pyro-v', system: 'pyro', designation: 'Pyro V b', order: 2, aliases: ['Pyro5b', 'Pyro_5b_Vatra'] },
  { id: 'adir', name: 'Adir', kind: 'moon', parent: 'pyro-v', system: 'pyro', designation: 'Pyro V c', order: 3, aliases: ['Pyro5c', 'Pyro_5c_Adir'] },
  { id: 'fairo', name: 'Fairo', kind: 'moon', parent: 'pyro-v', system: 'pyro', designation: 'Pyro V d', order: 4, aliases: ['Pyro5d', 'Pyro_5d_Fairo'] },
  { id: 'fuego', name: 'Fuego', kind: 'moon', parent: 'pyro-v', system: 'pyro', designation: 'Pyro V e', order: 5, aliases: ['Pyro5e', 'Pyro_5e_Fuego'] },
  { id: 'vuur', name: 'Vuur', kind: 'moon', parent: 'pyro-v', system: 'pyro', designation: 'Pyro V f', order: 6, aliases: ['Pyro5f', 'Pyro_5f_Vuur'] },
  { id: 'pyro-iv', name: 'Pyro IV', kind: 'moon', parent: 'pyro-v', system: 'pyro', designation: 'Captured planet', order: 7, blurb: 'Once a planet of its own, knocked into orbit around Pyro V.', aliases: ['Pyro4'] },
  { id: 'terminus', name: 'Terminus', kind: 'planet', parent: 'pyro', system: 'pyro', designation: 'Pyro VI', order: 6, aliases: ['Pyro6', 'Pyro VI', 'Pyro_6_Terminus'] },
  { id: 'ruin-station', name: 'Ruin Station', kind: 'station', orbital: true, parent: 'terminus', system: 'pyro', blurb: 'Station in orbit around Terminus. XenoThreat territory.', aliases: ['RR_P6_LEO', 'rs_ext_pyro6_leo'] },
  ...lagranges('pyro', 'pyro1', 'Pyro I', 'PYR1', 'P1', [[1, null], [2, 'PYAM-FARSTAT-1-2'], [3, 'PYAM-FARSTAT-1-3'], [4, null], [5, 'PYAM-FARSTAT-1-5']]),
  ...lagranges('pyro', 'pyro2', 'Monox', 'PYR2', 'P2', [[1, null], [2, null], [3, 'PYAM-FARSTAT-2-3'], [4, 'Checkmate Station', ['Checkmate', 'pyro2_checkmate', 'p2l4_contestedzone']], [5, null]]),
  ...lagranges('pyro', 'pyro3', 'Bloom', 'PYR3', 'P3', [[1, 'Starlight Service Station', ['Starlight', 'pyro3_starlight']], [2, null], [3, 'Patch City', ['pyro3_patchcity']], [4, 'PYAM-SUPVISR-3-4'], [5, 'PYAM-FARSTAT-3-5', ['PYAM-SUPVISR-3-5']]]),
  ...lagranges('pyro', 'pyro5', 'Pyro V', 'PYR5', 'P5', [[1, 'PYAM-FARSTAT-5-1'], [2, 'Gaslight', ['p5l2_contestedzone']], [3, 'PYAM-FARSTAT-5-3'], [4, "Rod's Fuel 'N Supplies"], [5, "Rat's Nest"]]),
  ...lagranges('pyro', 'pyro6', 'Terminus', 'PYR6', 'P6', [[1, null], [2, 'PYAM-FARSTAT-6-2'], [3, 'Endgame'], [4, 'Dudley & Daughters'], [5, 'Megumi Refueling']]),
  { id: 'pyam-exhang-0-1', name: 'PYAM-EXHANG-0-1', kind: 'station', parent: 'pyro', system: 'pyro', designation: 'Asteroid station', blurb: 'Station in an asteroid close to the star, above the plane of the planets.' },
  { id: 'pyro-stanton-gateway', name: 'Stanton Gateway', kind: 'gateway', parent: 'pyro', system: 'pyro', leadsTo: 'stanton', designation: 'Jump point', blurb: 'Station at the jump point from Pyro to Stanton.', aliases: ['RR_JP_PyroStanton', 'Pyro-Stanton Jump Point', 'Stanton Gateway (Pyro)'] },
  { id: 'pyro-nyx-gateway', name: 'Nyx Gateway', kind: 'gateway', parent: 'pyro', system: 'pyro', leadsTo: 'nyx', designation: 'Jump point', blurb: 'Station at the jump point from Pyro to Nyx.', aliases: ['RR_JP_PyroNyx', 'Pyro-Nyx Jump Point', 'Nyx Gateway (Pyro)'] },

  // ---- Nyx -----------------------------------------------------------------------------------------------------
  { id: 'nyx', name: 'Nyx', kind: 'system', system: 'nyx', designation: 'Unclaimed system', blurb: "Frontier system on the edge of a dark nebula. Home of Levski and the People's Alliance.", aliases: ['NyxSolarSystem', 'Nyx System'] },
  { id: 'nyx-star', name: 'Nyx', kind: 'star', parent: 'nyx', system: 'nyx', designation: 'Star', aliases: ['NyxStar'] },
  { id: 'nyx-i', name: 'Nyx I', kind: 'planet', parent: 'nyx', system: 'nyx', designation: 'Nyx I', order: 1, aliases: ['Nyx1'] },
  { id: 'nyx-ii', name: 'Nyx II', kind: 'planet', parent: 'nyx', system: 'nyx', designation: 'Nyx II', order: 2, aliases: ['Nyx2'] },
  { id: 'glaciem-ring', name: 'Glaciem Ring', kind: 'belt', parent: 'nyx', system: 'nyx', designation: 'Nyx belt alpha', order: 2.5, blurb: 'Dense asteroid belt. Delamar and Levski are inside it.' },
  { id: 'delamar', name: 'Delamar', kind: 'asteroid', parent: 'nyx', system: 'nyx', designation: 'Asteroid in the Glaciem Ring', order: 2.5 },
  { id: 'levski', name: 'Levski', kind: 'city', parent: 'delamar', system: 'nyx', blurb: "Landing zone inside Delamar, run by the People's Alliance.", aliases: ['Nyx_Levski', 'Delamar_Levski'] },
  { id: 'nyx-iii', name: 'Nyx III', kind: 'planet', parent: 'nyx', system: 'nyx', designation: 'Nyx III', order: 3, blurb: 'Ice giant.', aliases: ['Nyx3'] },
  { id: 'keeger-belt', name: 'Keeger Belt', kind: 'belt', parent: 'nyx', system: 'nyx', designation: 'Nyx belt beta', order: 4, blurb: "Asteroid belt at the system's edge." },
  ...['Alpha', 'Delta', 'Lambda', 'Theta'].map((g): Place => ({ id: `peoples-service-station-${g.toLowerCase()}`, name: `People's Service Station ${g}`, kind: 'station', parent: 'nyx', system: 'nyx', designation: 'In the Keeger Belt', blurb: "Rearm, refuel and restock station run by the People's Alliance, in the Keeger Belt.", aliases: [`PSS ${g}`] })),
  ...['Alpha', 'Bravo', 'Charlie'].map((g): Place => ({ id: `transit-point-glaciem-${g.toLowerCase()}`, name: `Transit Point Glaciem ${g}`, kind: 'station', parent: 'nyx', system: 'nyx', designation: 'In the Glaciem Ring', blurb: 'Way station in the Glaciem Ring.', aliases: [`glaciemring_TransitPoint_${g}`] })),
  ...['127', '204', '235', '267', '304', '320', '425', '521', '546', '608'].map((n): Place => ({ id: `brk-${n}`, name: `QV Breaker Station BRK-${n}`, kind: 'station', parent: 'nyx', system: 'nyx', designation: 'In the Keeger Belt', blurb: 'Abandoned QV station in the Keeger Belt, built to crack open asteroids for their minerals.', minor: true, aliases: [`BRK-${n}`] })),
  // Named places on Nyx I from the game's own site names; where on the planet they are is not known.
  ...['Eastern Expanse', 'Fenwick Territories', 'Last Junction', 'Lucky Wells', 'Planters Claim', 'Port Hamlet', 'Rising Park', 'Rocky Hold', 'Vera Rest'].map((name): Place => ({ id: name.toLowerCase().replace(/ /g, '-'), name, kind: 'outpost', parent: 'nyx-i', system: 'nyx', designation: 'Outpost', unplaced: true })),
  { id: 'nyx-stanton-gateway', name: 'Stanton Gateway', kind: 'gateway', parent: 'nyx', system: 'nyx', leadsTo: 'stanton', designation: 'Jump point', blurb: 'Station at the jump point from Nyx to Stanton.', aliases: ['RR_JP_NyxStanton', 'RR_JP_NyxCastra', 'Nyx-Stanton Jump Point', 'Stanton Gateway (Nyx)'] },
  { id: 'nyx-pyro-gateway', name: 'Pyro Gateway', kind: 'gateway', parent: 'nyx', system: 'nyx', leadsTo: 'pyro', designation: 'Jump point', blurb: 'Station at the jump point from Nyx to Pyro.', aliases: ['RR_JP_NyxPyro', 'Nyx-Pyro Jump Point', 'Pyro Gateway (Nyx)'] },
];

/** Every place, with the ids of VOIDLOG's own location records and the game's telemetry names added to its aliases. */
export const PLACES: Place[] = [...HAND_PLACES, ...EXTRA_PLACES].map((p) => {
  const z = [...(ZONE_ALIASES[p.id] ?? []), ...(GAME_NAMES[p.id] ?? [])];
  return z.length ? { ...p, aliases: [...new Set([...(p.aliases ?? []), ...z])] } : p;
});

export const PLACE_KIND_LABEL: Record<PlaceKind, string> = {
  system: 'System', star: 'Star', planet: 'Planet', moon: 'Moon', city: 'Landing zone', station: 'Station',
  lagrange: 'Lagrange point', gateway: 'Gateway', belt: 'Asteroid belt', asteroid: 'Asteroid', outpost: 'Outpost',
};
