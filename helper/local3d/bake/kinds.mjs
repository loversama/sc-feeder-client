// slot of a class name, from the words the game itself uses in it
export const slotOf = c =>
  /_helmet_/.test(c) ? 'helmet' : /_backpack_/.test(c) ? 'backpack' : /_core_/.test(c) ? 'core' : /_arms_/.test(c) ? 'arms' : /_legs_/.test(c) ? 'legs' :
  /undersuit|flightsuit/.test(c) ? 'undersuit' : /pistol/.test(c) ? 'sidearm' : /multitool|tractor|medgun|healing/.test(c) ? 'gadget' : /rifle|smg|lmg|shotgun|sniper/.test(c) ? 'gun' : 'other';
export const WORN = new Set(['helmet', 'core', 'arms', 'legs', 'undersuit']);
export const BASE = 'cds_undersuit_01_02_02';
/**
 * Put up by one whenever the helper or the baker would make something else of the same game files: every piece is then
 * built again, and what could not be built is tried once more.
 */
export const BUILDER = 3;
/** What a piece was built from, or could not be built from: the game files and the builder. '' when unknown. */
export const stampId = (files, builder = BUILDER) => (files ? `${files}|b${builder}` : '');
/**
 * The stamp a built piece of this class carries. A handheld one built before weapon skins got their own colours has
 * the one without the mark: it is looked at once more, and built again only if what it takes from the game differs.
 */
export const pieceStamp = (stamp, cls) => (stamp && !WORN.has(slotOf(cls)) && slotOf(cls) !== 'backpack' ? `${stamp}|w1` : stamp);
