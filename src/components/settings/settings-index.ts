/**
 * The Settings categories and a small index of every card, for the search box. The index only names cards
 * (title, category, anchor, a few extra words); the cards themselves carry `anchor` so search can scroll to them.
 * Add a line here when you add a card.
 */
export type CategoryId = 'general' | 'killfeed' | 'notifications' | 'data_api' | 'telemetry' | 'sharing' | 'account' | 'debug' | 'about';

/** `group`: the small uppercase label the sidebar shows above a run of categories (as the map's sidebar does). */
export const CATEGORIES: Array<{ id: CategoryId; name: string; description: string; icon: string; group: string }> = [
  { id: 'general', group: 'App', name: 'General', description: 'Game folder, start-up and windows', icon: 'settings' },
  { id: 'killfeed', group: 'App', name: 'Kill Feed', description: 'Ship pictures, player lookups and sounds', icon: 'crosshairs' },
  { id: 'notifications', group: 'App', name: 'Notifications', description: 'Desktop notifications', icon: 'bell' },
  { id: 'data_api', group: 'App', name: 'Data & API', description: 'Server connection, CSV export and old logs', icon: 'database' },
  { id: 'telemetry', group: 'Game', name: 'Telemetry & Overlay', description: "Star Citizen's local telemetry, the in-game overlays and Game.log change tracking", icon: 'pulse' },
  { id: 'sharing', group: 'Game', name: 'Sharing', description: 'Who sees what you share', icon: 'share' },
  { id: 'account', group: 'Account', name: 'Account', description: 'Your VOIDLOG.GG sign-in', icon: 'user' },
  { id: 'debug', group: 'Help', name: 'Debug', description: 'State read-outs and test tools', icon: 'bug' },
  { id: 'about', group: 'Help', name: 'About', description: 'Version and updates', icon: 'info' },
];

export type SearchItem = { category: CategoryId; title: string; anchor: string; words?: string };

export const SEARCH_INDEX: SearchItem[] = [
  { category: 'general', title: 'Star Citizen folder', anchor: 'game-folder', words: 'game.log path channel live ptu directory' },
  { category: 'general', title: '3D models', anchor: 'local3d', words: '3d models armour map disk space delete' },
  { category: 'general', title: 'Appearance', anchor: 'appearance', words: 'theme look colours colors style maker ship on foot auto default' },
  { category: 'general', title: 'Launch on startup', anchor: 'startup', words: 'windows login tray autostart' },
  { category: 'general', title: 'Reopen windows where they were', anchor: 'window-places', words: 'monitor position size reset' },
  { category: 'general', title: 'Last signed-in user', anchor: 'last-user', words: 'player handle' },
  { category: 'killfeed', title: 'Ship pictures', anchor: 'ship-pictures', words: 'kill feed picture image icon' },
  { category: 'killfeed', title: 'Fetch profile data', anchor: 'profile-data', words: 'rsi enlistment organization org' },
  { category: 'killfeed', title: 'Event sounds', anchor: 'sounds', words: 'sound volume custom audio play' },
  { category: 'notifications', title: 'Kill notifications', anchor: 'kill-notifications', words: 'desktop deaths toast' },
  { category: 'data_api', title: 'Offline mode', anchor: 'offline', words: 'server connection backend' },
  { category: 'data_api', title: 'CSV export path', anchor: 'csv', words: 'kill-log file export' },
  { category: 'data_api', title: 'Historical log import', anchor: 'log-backups', words: 'logbackups old logs scan import' },
  { category: 'telemetry', title: 'Telemetry status', anchor: 'telemetry-status', words: 'connected fps frames' },
  { category: 'telemetry', title: 'Read game telemetry', anchor: 'telemetry-read', words: 'user.cfg enable channel api 2942' },
  { category: 'telemetry', title: 'Share telemetry with VOIDLOG.GG', anchor: 'telemetry-share', words: 'auec wallet balance snapshot' },
  { category: 'telemetry', title: 'Figure colours', anchor: 'figure-colours', words: 'armour 3d model on foot real violet theme' },
  { category: 'telemetry', title: 'Record telemetry to files', anchor: 'telemetry-record', words: 'recordings folder log' },
  { category: 'telemetry', title: 'Place names on arrival', anchor: 'place-names', words: 'title style film movie caption jump off' },
  { category: 'telemetry', title: 'In-game debug overlay', anchor: 'debug-overlay', words: 'hotkey show hide' },
  { category: 'telemetry', title: 'In-game party and org overlay', anchor: 'party-overlay', words: 'party org hotkey display size compact' },
  { category: 'telemetry', title: 'Game.log change tracking', anchor: 'log-diff', words: 'patch compare report diff' },
  { category: 'telemetry', title: 'Share game screenshots with my org', anchor: 'bodycam', words: 'body-cam bodycam live view pictures' },
  { category: 'telemetry', title: 'Displays on this PC', anchor: 'displays', words: 'icue corsair xeneon edge widget second screen pair' },
  { category: 'sharing', title: 'Sharing', anchor: 'sharing', words: 'org party who sees stop sharing everything location contracts spending' },
  { category: 'account', title: 'Account', anchor: 'account', words: 'sign in log in log out logout guest' },
  { category: 'debug', title: 'User state', anchor: 'debug-user', words: 'username roles avatar' },
  { category: 'debug', title: 'Location debug', anchor: 'debug-location', words: 'location history zone' },
  { category: 'debug', title: 'System actions', anchor: 'debug-actions', words: 'diagnostics startup auto-update reset' },
  { category: 'about', title: 'Application version', anchor: 'version', words: 'update check download' },
];

/** Cards matching every word of the query, best first (title matches before other matches). */
export function searchSettings(query: string, limit = 8): SearchItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const name = (c: CategoryId) => CATEGORIES.find((x) => x.id === c)?.name ?? '';
  return SEARCH_INDEX.map((item) => {
    const title = item.title.toLowerCase();
    const all = `${title} ${name(item.category).toLowerCase()} ${item.words ?? ''}`;
    if (!words.every((w) => all.includes(w))) return null;
    return { item, score: words.filter((w) => title.includes(w)).length * 2 + (title.startsWith(words[0]) ? 1 : 0) };
  })
    .filter((x): x is { item: SearchItem; score: number } => !!x)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);
}
