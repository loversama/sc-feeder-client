/**
 * What happened to a ship, or to somebody aboard one, in plain words. Used for events read from Game.log here and for
 * the server's copies (both carry the same data fields). Returns null where the usual wording is right.
 */
export interface KillWordsData {
  reason?: string;
  isNpcTarget?: boolean;
  pilotDied?: boolean;
  collision?: { parts?: string[]; hitEntity?: string } | null;
  collisionWith?: string;
  deathDetails?: { fromZone?: string; reason?: string } | null;
}

/** Game class or instance name as words: the number at the end goes, underscores become spaces. */
const plain = (s: string) => s.replace(/_\d{6,}$/, '').replace(/_/g, ' ').trim();

/** What was hit, when it can be said: a door, or a name. Ids of things we can't name are left out. */
export function hitWords(hit: string | undefined): string {
  if (!hit || /^(unknown|none)$/i.test(hit)) return '';
  if (/door/i.test(hit)) return 'a hangar door';
  if (/^(PU_|NPC_|Kopion|Quasigrazer)|_NPC_|_PU_/i.test(hit)) return 'somebody';
  return /_\d{4,}$/.test(hit) || hit.split('_').length > 3 ? '' : hit;
}

export function shipWords(victims: string[], vehicleModel: string, killers: string[], data: KillWordsData | undefined): string | null {
  if (!data) return null;
  const ship = vehicleModel && !/^(unknown|player|npc)$/i.test(vehicleModel) ? plain(vehicleModel.replace(/_PU_AI_.*$/, '')) : 'ship';
  const who = victims.find((v) => v && !/^unknown/i.test(v) && v !== vehicleModel);
  const whose = who && !data.isNpcTarget ? `${who}'s ${ship}` : data.isNpcTarget ? `An NPC ${ship}` : `A ${ship}`;
  const died = data.pilotDied && who ? `, and ${who} died in it` : '';

  if (data.reason === 'SelfDestruct') {
    // Another name on a self-destruct is a kill by them: the usual "X destroyed Y's ship".
    return killers.every((k) => k === 'Self-Destruct') ? `${whose} self-destructed${died}` : null;
  }
  if (data.reason === 'Collision') {
    const hit = hitWords(data.collision?.hitEntity) || hitWords(data.collisionWith);
    const parts = [...new Set((data.collision?.parts ?? []).map((p) => plain(p).toLowerCase()))];
    return `${whose} crashed${hit ? ` into ${hit}` : ''}${parts.length ? ` (hit: ${parts.join(', ')})` : ''}${died}`;
  }
  // Somebody who was aboard a ship that was destroyed (their own death line names the ship).
  const zone = data.deathDetails?.fromZone;
  if (!data.reason && zone && /destroyed vehicle/i.test(data.deathDetails?.reason ?? '')) {
    return `${victims[0] || 'Someone'} died when the ${plain(zone).replace(/^[A-Z]{3,4} /, '')} they were in was destroyed`;
  }
  return null;
}
