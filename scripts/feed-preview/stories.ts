/** Made-up stories for the pictures of the feed entries: every case of the drawing. */
import type { Story } from '../../src/components/feed/story';

const at = '2026-12-23T21:14:08Z';
const you = { name: 'TestPilot', you: true };
const brack = { name: 'Brack', id: 'Brack', org: 'NWATCH', proven: true };
const p = (name: string) => ({ name, id: name });
const ship = (name: string, id: string) => ({ name, id });
const gladius = ship('Gladius', 'AEGS_Gladius');
const m80 = ship('M80', 'ORIG_M80');
const cutlass = ship('Cutlass Black', 'DRAK_Cutlass_Black');
const syulen = ship('Syulen', 'GAMA_Syulen');
const place = (name: string) => ({ name, id: name });
const long = p('TheVeryLongPilotHandle-Of-30-X');
const rifle = ship('P4-AR Rifle', 'behr_rifle_ballistic_01');
const s = (id: string, time: string, x: Omit<Story, 'id' | 'at'>): { time: string; story: Story } => ({ time, story: { id, at, ...x } });

export const main = [
  s('a', '21:14:08', { kind: 'destroyed', who: you, whom: brack, ship: ship('F7C Hornet Mk II', 'ANVL_Hornet_F7C_Mk2'), cause: 'In combat', place: place('Daymar, Crusader') }),
  s('b', '21:09:48', { kind: 'destroyed', who: brack, whom: you, ship: gladius, cause: 'In combat', place: place('Daymar, Crusader') }),
  s('c', '21:02:28', { kind: 'own-blown', who: you, ship: cutlass, place: place('New Babbage, microTech') }),
  s('d', '20:54:08', { kind: 'crash', who: you, ship: syulen, into: { person: p('Quillon'), ship: ship('Aurora Mk II', 'RSI_Aurora_Mk2') }, place: place('Near MIC-L1 Shallow Frontier Station') }),
  s('e', '20:44:07', { kind: 'crash', who: p('Halden'), ship: m80, into: { thing: { name: 'the ground' } }, place: place('Area18, ArcCorp'), aboard: [{ ...p('Halden'), died: true }, { ...you, died: true }, { ...p('Marrow'), died: true }] }),
  s('f', '20:41:16', { kind: 'killed', who: p('Raven'), whom: you, weapon: rifle, place: place('Levski, Nyx') }),
  s('g', '20:38:51', { kind: 'bump', who: you, ship: ship('Hornet', 'ANVL_Hornet_F7C_Mk2'), part: 'tail', into: { person: p('Quillon') } }),
  s('h', '20:30:48', { kind: 'killed', who: { name: 'Nine Tails Raider', id: 'npc_ninetails', npc: true }, whom: { ...p('Moss'), org: 'TESTORG' }, weapon: rifle, place: place('Ruin Station') }),
  s('i', '20:19:30', { kind: 'destroyed', who: p('Corvane'), whom: p('Dunmore'), ship: ship('Avenger Titan', 'AEGS_Avenger_Titan'), cause: 'In combat', place: place('Yela, Crusader') }),
];

export const cases = [
  s('ac', '22:04:10', { kind: 'destroyed', who: you, whom: p('Brack'), ship: gladius, cause: 'In combat', place: { name: 'Broken Moon' }, mode: 'AC' }),
  s('ac2', '22:03:41', { kind: 'killed', who: p('Raven'), whom: p('Moss'), weapon: rifle, mode: 'AC' }),
  s('own', '20:44:07', { kind: 'crash', who: p('Halden'), ship: m80, into: { thing: { name: 'the ground' } }, place: place('Area18, ArcCorp'), aboard: [{ ...you, died: true }, p('Halden'), p('Marrow')] }),
  s('nod', '20:31:52', { kind: 'crash', who: you, ship: syulen, place: place('Yela, Crusader'), aboard: [you, p('Quillon')] }),
  s('nopic', '20:12:00', { kind: 'destroyed', who: brack, whom: you, ship: { name: 'Sample Ship' }, cause: 'In combat', place: place('Daymar, Crusader') }),
  s('noplace', '20:10:00', { kind: 'destroyed', whom: you, ship: gladius }),
  s('long', '19:55:00', { kind: 'destroyed', who: you, whom: { ...long, org: 'LONGESTORG' }, ship: ship('Constellation Phoenix Emerald', 'RSI_Constellation_Phoenix'), cause: 'In combat', place: place('Near Port Tressler Shipping Hub and Refinery, microTech') }),
  s('long2', '19:51:47', { kind: 'killed', who: { ...long, org: 'LONGESTORG' }, whom: you, weapon: rifle, place: place('Levski, Nyx') }),
  s('five', '19:40:22', { kind: 'crash', who: you, ship: cutlass, into: { thing: place('Port Tressler') }, place: place('microTech'), aboard: [{ ...you, died: true }, { ...p('Halden'), died: true }, { ...p('Marrow'), died: true }, p('Quillon'), p('Tansy Ode')] }),
  s('eight', '19:22:09', { kind: 'crash', who: p('Halden'), ship: m80, into: { thing: { name: 'the ground' } }, place: place('Area18, ArcCorp'), aboard: [{ ...p('Halden'), died: true }, p('Ardent'), { ...long, died: true }, p('Marrow'), p('Tansy Ode'), p('Quillon'), p('Sable'), { ...you, died: true }] }),
  s('foot', '19:00:00', { kind: 'killed', whom: you }),
  s('under', '18:59:00', { kind: 'destroyed', who: you, whom: p('Test_Bandit'), ship: ship('Hornet', 'ANVL_Hornet_F7C_Mk2') }),
];

const d = (name: string) => ({ ...p(name), died: true });
const me = { ...you, died: true };
const towerAt = { thing: place('Port Tressler') };
const crash3 = { kind: 'crash' as const, who: p('Corvane'), ship: cutlass, into: towerAt, place: place('microTech'), part: 'left wing', aboard: [d('Corvane'), d('Dunmore'), d('Tansy Ode')] };
const own = { kind: 'crash' as const, who: p('Halden'), ship: m80, into: { thing: { name: 'the ground' } }, place: place('Area18, ArcCorp'), part: 'nose', aboard: [d('Halden'), me, d('Marrow'), p('Quillon')] };
const yela = { kind: 'crash' as const, who: p('Corvane'), ship: m80, place: place('Yela, Crusader') };
const kill = { kind: 'destroyed' as const, who: you, whom: brack, ship: ship('F7C Hornet Mk II', 'ANVL_Hornet_F7C_Mk2'), cause: 'In combat', place: place('Daymar, Crusader'), yourShip: gladius, about: { name: 'Brack', org: { name: 'Night Watch', id: 'NWATCH' }, note: 'Member since 2019' }, mode: 'PU' as const };
const slimKill = { kind: 'killed' as const, who: p('Raven'), whom: { ...p('Moss'), org: 'TESTORG' }, weapon: rifle, place: place('Ruin Station'), damage: 'Bullet', mode: 'PU' as const };

/** Closed and opened in pairs (`open` given), then two that follow the start rule. */
export const expand = [
  ...[own, crash3, { ...yela, aboard: [d('Corvane'), d(long.name), d('Dunmore')] }, { ...yela, aboard: [p('Corvane'), d('Dunmore'), d('Tansy Ode')] }, kill, slimKill].flatMap((x, i) => [
    { ...s(`x${i}c`, '20:44:07', x), open: false },
    { ...s(`x${i}o`, '20:44:07', x), open: true },
  ]),
  s('start', '20:44:07', own),
];
