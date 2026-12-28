/**
 * What we call the signed-in player in front of themselves. `username` is for everything technical: an account made
 * with Discord has a made-up one ("pilot.…") that nobody should have to see.
 */
type Own = { username: string; displayName?: string | null; rsiHandle?: string | null } | null | undefined;

export const ownName = (u: Own): string | null => u?.displayName || u?.rsiHandle || u?.username || null;

/** Where "my profile" leads on the website; a made-up username has no page yet, the settings say why. */
export function ownProfilePath(u: Own, lastKnown?: string | null): string {
  const account = u?.username ?? lastKnown ?? '';
  const name = account.startsWith('pilot.') ? (u?.rsiHandle ?? '') : account;
  return name ? `/user/${encodeURIComponent(name)}` : '/settings/account';
}
