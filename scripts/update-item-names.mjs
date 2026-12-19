// Regenerates shared/data/item-names.json: what the game calls the things it sells, keyed by the class name
// Game.log writes ("klwe_rifle_energy_01_mag" -> "Gallant Rifle Battery (45 cap)").
//   node scripts/update-item-names.mjs        (run after a game patch; the server repo holds the same file)
// Source: the Star Citizen Wiki's dump of the game data files, github.com/StarCitizenWiki/scunpacked-data.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://raw.githubusercontent.com/StarCitizenWiki/scunpacked-data/master';
const get = async (f) => (await fetch(`${BASE}/${f}`)).json();
const [items, ships] = await Promise.all([get('items.json'), get('ships.json')]);

// Parts of ships and buildings that no shop sells.
const NOT_SOLD = /^(NOITEM_|Usable$|Door|Seat|ControlPanel|FlightController|QuantumFuelTank|.*Controller$|TurretBase|Display|DockingAnimator|Elevator|Armor$|Char_Head|AIModule|Room|Light|Sensor|Interior|LandingSystem|SelfDestruct|LifeSupport|Transponder|Ping|Battery$|CargoGrid|WheeledController|Bottle$|Ammo)/;
const usable = (n) => typeof n === 'string' && n.trim() && !/PLACEHOLDER|UNINITIALIZED|^@|^<|^\[|\bTEST\b|DO NOT USE/i.test(n);

const names = {};
for (const x of items) {
  if (!x.className || !usable(x.name) || NOT_SOLD.test(x.type ?? '')) continue;
  const name = x.name.replace(/\s+/g, ' ').trim();
  if (name.toLowerCase() === x.className.toLowerCase()) continue;
  names[x.className.toLowerCase()] = name;
}
for (const s of ships) if (s.ClassName && usable(s.Name)) names[s.ClassName.toLowerCase()] = s.Name.replace(/\s+/g, ' ').trim();

const sorted = Object.keys(names).sort().map((k) => `${JSON.stringify(k)}:${JSON.stringify(names[k])}`);
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../shared/data/item-names.json');
fs.writeFileSync(out, `{\n${sorted.join(',\n')}\n}\n`);
console.log(`${sorted.length} names, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
