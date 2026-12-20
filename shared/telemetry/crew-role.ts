/**
 * Plain wording for a crew role change, from the game's role name (PILOT, CREW, TURRET, UNSPECIFIED ...).
 * Used where the event is made (so the website and every other consumer get it) and by the Telemetry page.
 */
export function crewRoleText(to: unknown): string | undefined {
  if (typeof to !== 'string' || !to.trim()) return undefined;
  const role = to.trim().replace(/^ACTOR_CREW_ROLE_/i, '').replace(/_/g, ' ').toLowerCase();
  if (role === 'unspecified' || role === 'none') return 'Off duty';
  return role === 'crew' ? 'Now crew' : `Now the ${role}`;
}
