// slot of a class name, from the words the game itself uses in it
export const slotOf = c =>
  /_helmet_/.test(c) ? 'helmet' : /_backpack_/.test(c) ? 'backpack' : /_core_/.test(c) ? 'core' : /_arms_/.test(c) ? 'arms' : /_legs_/.test(c) ? 'legs' :
  /undersuit|flightsuit/.test(c) ? 'undersuit' : /pistol/.test(c) ? 'sidearm' : /multitool|tractor|medgun|healing/.test(c) ? 'gadget' : /rifle|smg|lmg|shotgun|sniper/.test(c) ? 'gun' : 'other';
export const WORN = new Set(['helmet', 'core', 'arms', 'legs', 'undersuit']);
export const BASE = 'cds_undersuit_01_02_02';
