import { notePeriod, type OfflinePeriod } from '../../shared/offline-periods';
import Store from './settings-store';
import path from 'node:path';
import os from 'node:os';
import { linuxDefaultLogPath } from './linux-game-paths';
import { app } from 'electron';
import { withAllSounds } from '../../shared/feed-events';
import { readChoice, START_CHOICE, type ThemeChoice } from '../../shared/themes/choice';
import { askKeyOnce, pickKey } from '../../shared/location/keys';
import type { UploadRecords } from './log-upload';
import { StoreSchema, SessionInfo, EventCategory, SoundPreferences } from '../../shared/types';
import type { LearnedTurns } from './location/learned-turns';
import * as logger from './logger'; // Import the logger utility
import { ProfileCacheFile, type Profiles } from './profile-cache';
import { markOverlaySwitchTouched, runPartyOverlaySplit, runCompassOffMigration, runCompassOrgDefault, COMPASS_TOUCHED_KEY, COMPASS_ORG_TOUCHED_KEY, PARTY_OVERLAY_DEFAULTS, PARTY_OVERLAY_KEYS, runPartyOverlayMigration, sanitizePartyOverlaySetting, type PartyOverlaySettings } from './overlay/party-overlay-settings';

/** Built-in Game.log location, used only until the player's own install is detected or chosen. */
export const DEFAULT_LOG_FILE_PATH = process.platform === 'linux' ? linuxDefaultLogPath(os.homedir()) : 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log';

const MODULE_NAME = 'ConfigManager'; // Define module name for logger

// Schema definition helps with type safety and defaults
const schema = {
  logFilePath: {
    type: 'string',
    default: DEFAULT_LOG_FILE_PATH // Default path - Consider making this OS-aware or prompting user
  },
  /** Star Citizen install root (the folder holding LIVE, PTU, ...). '' = single-file mode (logFilePath only). */
  gameRoot: { type: 'string', default: '' },
  /** gameRoot was derived from logFilePath once (or the user chose single-file mode) */
  gameRootMigrated: { type: 'boolean', default: false },
  sessions: {
    type: 'array',
    default: [] as SessionInfo[] // Will store session objects
  },
  /** User id whose sign-in the website view's stored data belongs to; '' = nobody's. */
  siteOwner: {
    type: 'string',
  },
  lastLoggedInUser: {
    type: 'string',
    default: ''
  },
  showNotifications: {
    type: 'boolean',
    default: true
  },
  lastActivePage: {
    type: 'string',
    default: 'kill-feed'
  },
  // apiUrl: { // Removed
  //   type: 'string',
  //   default: ''
  // },
  // apiKey: { // Removed
  //   type: 'string',
  //   default: ''
  // },
  offlineMode: {
    type: 'boolean',
    default: false
  },
  // no default: a missing list with offline mode on means it was on before the app kept one
  offlinePeriods: { type: 'array' },
  csvLogPath: {
    type: 'string',
    default: path.join(app.getPath('userData'), 'Kill-Log.csv') // Default to app data folder
  },
  fetchProfileData: {
    type: 'boolean',
    default: true // Enable by default
  },
  // The app's look (shared/themes/choice.ts); a name this version doesn't know is kept
  theme: { type: 'object', default: START_CHOICE },
  // The small broken ship on your own entries in the kill feed
  feedShipPictures: { type: 'boolean', default: true },
  eventFilter: {
    type: 'string',
    default: 'all' // 'all' or 'local'
  },
  discoveredCategories: {
    type: 'object',
    default: {} as Record<string, EventCategory> // Key is category ID
  },
  selectedCategoryFilters: {
    type: 'array',
    default: [] as string[] // Array of selected category IDs
  },
  playSoundEffects: {
    type: 'boolean',
    default: true // Enable by default
  },
  soundPreferences: {
    type: 'object',
    default: withAllSounds({ enabled: true, eventSounds: {} as SoundPreferences['eventSounds'] }),
  },
  feedMode: {
    type: 'string', // Storing as string, validation in getter/setter
    default: 'player'
  },
  launchOnStartup: {
    type: 'boolean',
    default: true
  },
  guestModePreference: {
    type: 'boolean',
    default: false
  },
  hasShownInitialLogin: {
    type: 'boolean',
    default: false
  },
  // --- Star Citizen game telemetry (5.0+ local gRPC API) ---
  telemetryEnabled: { type: 'boolean', default: true },
  /** Share telemetry snapshot + derived events with VOIDLOG.GG */
  telemetryShare: { type: 'boolean', default: true },
  /** Include the aUEC wallet balance in what is shared (off by default) */
  telemetryShareBalance: { type: 'boolean', default: false },
  /** How the armour figure is painted: ours (violet) or the armour's own colours */
  figureColours: { type: 'string', default: 'voidlog' },
  /** In-game debug overlay (bottom-right, click-through) */
  overlayEnabled: { type: 'boolean', default: false },
  /** Show the overlay even when StarCitizen.exe isn't detected (for testing) */
  overlayAlwaysShow: { type: 'boolean', default: false },
  overlayHotkey: { type: 'string', default: 'CommandOrControl+Alt+O' },
  /** Read the game's /showlocation line from the clipboard (only while the game runs) */
  locationFromClipboard: { type: 'boolean', default: true },
  /** Read the position from the game's own debug text on screen (r_DisplayInfo 2), whenever it is there */
  locationFromDisplay: { type: 'boolean', default: true },
  /** Compass strip at the top of the game */
  compassOverlay: { type: 'boolean', default: true },
  /** Org members on the compass, too */
  compassOrg: { type: 'boolean', default: true },
  /** Goals of your missions on the compass */
  missionGoals: { type: 'boolean', default: true },
  compassMarkers: { type: 'boolean', default: true },
  compassPlaces: { type: 'number', default: 3 },
  // the place's name on screen on arrival; '' = the first look
  placeTitle: { type: 'boolean', default: true },
  displaysOn: { type: 'boolean', default: true },
  placeTitleLook: { type: 'string', default: '' },
  /** Send /showlocation in the game by itself (Windows) */
  locationAutoAsk: { type: 'boolean', default: true },
  /** Smallest time between two, seconds (10..30) */
  locationAskGap: { type: 'number', default: 30 },
  /** Virtual key code of the player's own "ask once" key; 0 = none */
  locationAskKey: { type: 'number', default: 0x2d },
  /** Those from before the key had a default have it now; a later "none" stays. */
  locationAskKeyDefaulted: { type: 'boolean', default: false },
  routeNextKey: { type: 'number', default: 0x2d }, // Insert: free in the game's default bindings
  locationAskKeyDropped: { type: 'number', default: 0 },
  // --- In-game party / org overlay (right side; see electron/modules/overlay) ---
  partyOverlayEnabled: { type: 'boolean', default: PARTY_OVERLAY_DEFAULTS.partyOverlayEnabled },
  partyOverlaySource: { type: 'string', default: 'org' }, // old Org/Party choice, read once by the split
  partyOverlayPartyEnabled: { type: 'boolean', default: PARTY_OVERLAY_DEFAULTS.partyOverlayPartyEnabled },
  partyOverlayOrgTag: { type: 'string', default: PARTY_OVERLAY_DEFAULTS.partyOverlayOrgTag },
  partyOverlayOrgsUnticked: { type: 'array', items: { type: 'string' }, default: PARTY_OVERLAY_DEFAULTS.partyOverlayOrgsUnticked },
  partyOverlayShowEmptyOrgs: { type: 'boolean', default: PARTY_OVERLAY_DEFAULTS.partyOverlayShowEmptyOrgs },
  partyOverlayHotkey: { type: 'string', default: PARTY_OVERLAY_DEFAULTS.partyOverlayHotkey },
  partyOverlayCompact: { type: 'boolean', default: PARTY_OVERLAY_DEFAULTS.partyOverlayCompact },
  partyOverlayScale: { type: 'number', default: PARTY_OVERLAY_DEFAULTS.partyOverlayScale },
  partyOverlayOffsetY: { type: 'number', default: PARTY_OVERLAY_DEFAULTS.partyOverlayOffsetY },
  partyOverlayDisplayId: { type: 'number', default: PARTY_OVERLAY_DEFAULTS.partyOverlayDisplayId },
  partyOverlaySwitchHotkey: { type: 'string', default: PARTY_OVERLAY_DEFAULTS.partyOverlaySwitchHotkey },
  partyOverlayEffects: { type: 'string', default: PARTY_OVERLAY_DEFAULTS.partyOverlayEffects },
  /** Track Game.log line signatures and diff against the previous log */
  logDiffEnabled: { type: 'boolean', default: true },
  /** Record telemetry changes to <userData>/telemetry-recordings/*.log (local only) */
  telemetryRecord: { type: 'boolean', default: true },
  // --- Game control (TriggerGameAction on the player's own game; local only) ---
  /** Off by default: the player turns it on in the Controls page. */
  gameControlEnabled: { type: 'boolean', default: false },
  gameControlFavourites: { type: 'array', default: [] as string[] },
  /** action name → accelerator */
  gameControlHotkeys: { type: 'object', default: {} as Record<string, string> },
  feedCaughtUp: { type: 'object', default: {} as Record<string, string> }, // account -> up to when the feed has the server's events
  logUploads: { type: 'object', default: {} as UploadRecords }, // how much of each Game.log the server has
  learnedTurns: { type: 'object', default: {} as LearnedTurns }, // how far a body's turn is off, read off the game's display
  /** The player said yes to 3D built from their own game files. */
  local3dYes: { type: 'boolean', default: false },
  /** 3D on or off, one for the whole app. */
  local3dOn: { type: 'boolean', default: false },
  /** The one-time question about showing the player on the map (shared/map-share-prompt.ts). */
  mapSharePrompt: { type: 'object', default: { notNow: 0, nextAt: 0, chosen: false } },
  /** The version whose What's new page this player had; '' before the first (modules/whats-new.ts). */
  whatsNewSeen: { type: 'string', default: '' },
  scannedLogBackups: {
    type: 'object',
    default: {} as Record<string, { size: number; mtime: number; scannedAt: string }>
  }
} as const; // Use 'as const' for stronger type inference if Store supports it well, otherwise define schema type explicitly

// Initialize the store with our schema
// Explicitly type the store instance with StoreSchema
export const store = new Store<StoreSchema>({ schema });
// the keys for one /showlocation and the next route step: one of the game's own keys, stored by an earlier test version, is let go
if (store.get('locationAskKey') !== pickKey(store.get('locationAskKey'))) {
  store.set('locationAskKeyDropped', store.get('locationAskKey')); // the settings say why the field is empty
  store.set('locationAskKey', 0);
}
if (!store.get('locationAskKeyDefaulted')) {
  store.set('locationAskKey', askKeyOnce(store.get('locationAskKey'), store.get('locationAskKeyDropped')));
  store.set('locationAskKeyDefaulted', true);
}
if (store.get('routeNextKey') !== pickKey(store.get('routeNextKey'))) store.set('routeNextKey', 0);

// --- Helper Functions ---

// Game.log of the active Star Citizen channel (set by the channel tracker); falls back to the stored path.
let activeLogPath: string | null = null;

export function setActiveLogPath(p: string | null): void {
  activeLogPath = p || null;
}

// Function to get the current log path: the active channel's Game.log, else the stored logFilePath
export function getCurrentLogPath(): string {
  return activeLogPath ?? store.get('logFilePath');
}

export function getStoredLogPath(): string {
  return store.get('logFilePath');
}

export function getGameRoot(): string {
  return ((store as any).get('gameRoot') as string) || '';
}

/** Set the game root ('' = single-file mode). Marks the migration as done either way. */
export function setGameRoot(root: string): void {
  (store as any).set('gameRoot', root || '');
  (store as any).set('gameRootMigrated', true);
}

export function isGameRootMigrated(): boolean {
  return !!(store as any).get('gameRootMigrated');
}

// Function to set the log path in store
// NOTE: Updating the watcher is handled separately now (e.g., in ipc-handlers or log-watcher)
export function setLogPath(newPath: string): boolean {
  const currentPath = getStoredLogPath();
  if (typeof newPath === 'string' && newPath && newPath !== currentPath) {
    logger.info(MODULE_NAME, `Setting log file path to: ${newPath}`);
    store.set('logFilePath', newPath); // Save to store
    return true; // Indicate path was changed
  } else if (newPath === currentPath) {
    logger.debug(MODULE_NAME, `Path is already set to: ${newPath}. No change needed.`);
    return false; // Indicate no change
  }
  logger.warn(MODULE_NAME, `Invalid path provided: ${newPath}`);
  return false; // Indicate failure/no change
}

// --- Launch on Startup ---
export function getLaunchOnStartup(): boolean {
  return store.get('launchOnStartup');
}
export function setLaunchOnStartup(value: boolean): void {
  store.set('launchOnStartup', !!value);
}

export function getGuestModePreference(): boolean {
  return store.get('guestModePreference');
}

export function setGuestModePreference(value: boolean): void {
  store.set('guestModePreference', !!value);
  logger.info(MODULE_NAME, `Guest Mode Preference set to: ${!!value}`);
}

export function clearGuestModePreference(): void {
  store.delete('guestModePreference');
  logger.info(MODULE_NAME, 'Guest Mode Preference cleared');
}

export function getHasShownInitialLogin(): boolean {
  return store.get('hasShownInitialLogin');
}

export function setHasShownInitialLogin(value: boolean): void {
  store.set('hasShownInitialLogin', !!value);
}

// Event Filter Preference
export function getEventFilter(): 'all' | 'local' {
  const filter = store.get('eventFilter');
  return (filter === 'local') ? 'local' : 'all'; // Ensure valid value
}

export function setEventFilter(value: 'all' | 'local'): void {
  store.set('eventFilter', value);
  logger.info(MODULE_NAME, `Event filter preference set to: ${value}`);
}

// Discovered Categories Management
export function getDiscoveredCategories(): Record<string, EventCategory> {
  return store.get('discoveredCategories') || {};
}

export function addDiscoveredCategory(category: EventCategory): void {
  const categories = getDiscoveredCategories();
  categories[category.id] = {
    ...category,
    firstSeen: category.firstSeen || new Date().toISOString(),
    lastSeen: new Date().toISOString(),
    count: (categories[category.id]?.count || 0) + 1
  };
  store.set('discoveredCategories', categories);
  logger.info(MODULE_NAME, `Added/updated discovered category: ${category.id} - ${category.name}`);
}

export function updateCategoryCount(categoryId: string): void {
  const categories = getDiscoveredCategories();
  if (categories[categoryId]) {
    categories[categoryId].count = (categories[categoryId].count || 0) + 1;
    categories[categoryId].lastSeen = new Date().toISOString();
    store.set('discoveredCategories', categories);
  }
}

export function clearDiscoveredCategories(): void {
  store.set('discoveredCategories', {});
  logger.info(MODULE_NAME, 'Cleared all discovered categories');
}

// Selected Category Filters
export function getSelectedCategoryFilters(): string[] {
  return store.get('selectedCategoryFilters') || [];
}

export function setSelectedCategoryFilters(categoryIds: string[]): void {
  store.set('selectedCategoryFilters', categoryIds);
  logger.info(MODULE_NAME, `Selected category filters updated: ${categoryIds.join(', ')}`);
}

export function toggleCategoryFilter(categoryId: string): void {
  const filters = getSelectedCategoryFilters();
  const index = filters.indexOf(categoryId);
  
  if (index === -1) {
    filters.push(categoryId);
  } else {
    filters.splice(index, 1);
  }
  
  setSelectedCategoryFilters(filters);
}

// Getters and Setters for other settings (Example)

export function getShowNotifications(): boolean {
    return store.get('showNotifications');
}

export function setShowNotifications(value: boolean): void {
    store.set('showNotifications', value);
}

// Removed getApiUrl
// Removed getApiKey

export function getOfflineMode(): boolean {
    return store.get('offlineMode');
}

// Renamed and simplified to only handle offlineMode
/** When offline mode was on (shared/offline-periods.ts), up to date with the setting. */
export function getOfflinePeriods(): OfflinePeriod[] {
    const kept = (store as any).get('offlinePeriods') as OfflinePeriod[] | undefined;
    // on already and no list: nothing says since when, so everything up to now counts
    const now = notePeriod(kept ?? [], getOfflineMode(), kept ? Date.now() : 0);
    if (now !== kept) (store as any).set('offlinePeriods', now);
    return now;
}

export function setOfflineMode(offlineMode: boolean): void {
    getOfflinePeriods(); // the state before the change is written down first
    store.set('offlineMode', !!offlineMode); // Ensure boolean
    getOfflinePeriods();
    logger.info(MODULE_NAME, `Offline Mode Updated: ${!!offlineMode}`);
}


export function getCsvLogPath(): string {
    return store.get('csvLogPath');
}

export function setCsvLogPath(newPath: string): boolean {
    if (typeof newPath === 'string') {
        store.set('csvLogPath', newPath);
        logger.info(MODULE_NAME, 'CSV Log Path Updated:', newPath);
        return true;
    }
    return false;
}

export function getFeedShipPictures(): boolean {
    return store.get('feedShipPictures');
}

export function setFeedShipPictures(value: boolean): void {
    store.set('feedShipPictures', value);
}

export function getFetchProfileData(): boolean {
    return store.get('fetchProfileData');
}

export function setFetchProfileData(value: boolean): void {
    store.set('fetchProfileData', value);
}

const profiles = new ProfileCacheFile(path.join(app.getPath('userData'), 'profile-cache.json'));
profiles.adopt(store.get('profileCache'), () => store.delete('profileCache'));

/** The live cache: after changing it, hand it back to setProfileCache to have it saved. */
export const getProfileCache = (): Profiles => profiles.all();
export const setProfileCache = (cache: Profiles): void => profiles.replace(cache);
export const flushProfileCache = (): void => void profiles.flush();

export function getPlaySoundEffects(): boolean {
    return store.get('playSoundEffects');
}

export function setPlaySoundEffects(value: boolean): void {
    store.set('playSoundEffects', value);
}

// Sound Preferences - New system
export function getSoundPreferences(): SoundPreferences {
    let prefs = store.get('soundPreferences');
    
    // Handle migration from old playSoundEffects boolean
    if (!prefs) {
        const oldPlaySounds = store.get('playSoundEffects');
        prefs = withAllSounds({ enabled: oldPlaySounds ?? true, eventSounds: {} as SoundPreferences['eventSounds'] });
        store.set('soundPreferences', prefs);
        logger.info(MODULE_NAME, 'Migrated sound settings from playSoundEffects to soundPreferences');
    }

    return withAllSounds(prefs);
}

const feedCaughtUp = () => (store.get('feedCaughtUp') ?? {}) as Record<string, string>;
export const getFeedCaughtUp = (userId: string): string | undefined => feedCaughtUp()[userId];
export const setFeedCaughtUp = (userId: string, at: string): void => store.set('feedCaughtUp', { ...feedCaughtUp(), [userId]: at });

export const getLocal3dYes = (): boolean => (store as any).get('local3dYes') === true;
export const setLocal3dYes = (yes: boolean): void => (store as any).set('local3dYes', yes);
export const getLocal3dOn = (): boolean => (store as any).get('local3dOn') === true;
export const setLocal3dOn = (on: boolean): void => (store as any).set('local3dOn', on);

export const getLearnedTurns = (): LearnedTurns => ((store as any).get('learnedTurns') ?? {}) as LearnedTurns;
export const setLearnedTurns = (turns: LearnedTurns): void => (store as any).set('learnedTurns', turns);

export const getLogUploads = (): UploadRecords => store.get('logUploads') ?? {};
export const setLogUploads = (records: UploadRecords): void => store.set('logUploads', records);

export function setSoundPreferences(preferences: SoundPreferences): void {
    store.set('soundPreferences', preferences);
    logger.info(MODULE_NAME, 'Sound preferences updated');
}

export function getLastLoggedInUser(): string {
    return store.get('lastLoggedInUser');
}

export function setLastLoggedInUser(username: string): void {
    store.set('lastLoggedInUser', username);
}

export function getSessions(): SessionInfo[] {
    return store.get('sessions');
}

export function setSessions(sessions: SessionInfo[]): void {
    store.set('sessions', sessions);
}

export function getLastActivePage(): string {
    return store.get('lastActivePage');
}

export function setLastActivePage(page: string): void {
    store.set('lastActivePage', page);
}

export function getFeedMode(): 'player' | 'global' {
    const mode = store.get('feedMode');
    if (mode === 'player' || mode === 'global') {
        return mode;
    }
    return 'player'; // Default to 'player' if invalid value stored
}

export function setFeedMode(mode: 'player' | 'global'): void {
    if (mode === 'player' || mode === 'global') {
        store.set('feedMode', mode);
    } else {
        logger.warn(MODULE_NAME, `Invalid feed mode specified: ${mode}. Defaulting to 'player'.`);
        store.set('feedMode', 'player');
    }
}
// --- Telemetry / overlay settings ---
export type TelemetrySettings = {
  telemetryEnabled: boolean;
  telemetryShare: boolean;
  telemetryShareBalance: boolean;
  overlayEnabled: boolean;
  overlayAlwaysShow: boolean;
  overlayHotkey: string;
  logDiffEnabled: boolean;
  telemetryRecord: boolean;
  figureColours: 'voidlog' | 'real';
  locationFromClipboard: boolean;
  locationFromDisplay: boolean;
  compassOverlay: boolean;
  compassOrg: boolean;
  missionGoals: boolean;
  compassMarkers: boolean;
  compassPlaces: number;
  placeTitle: boolean;
  placeTitleLook: string;
  locationAutoAsk: boolean;
  locationAskGap: number;
  locationAskKey: number;
  locationAskKeyDropped: number;
  routeNextKey: number;
};

const TELEMETRY_SETTING_KEYS: (keyof TelemetrySettings)[] = [
  'telemetryEnabled', 'telemetryShare', 'telemetryShareBalance', 'overlayEnabled', 'overlayAlwaysShow', 'overlayHotkey', 'logDiffEnabled', 'telemetryRecord', 'figureColours', 'locationFromClipboard', 'locationFromDisplay', 'compassOverlay', 'compassOrg', 'missionGoals', 'compassMarkers', 'compassPlaces', 'placeTitle', 'placeTitleLook', 'locationAutoAsk', 'locationAskGap', 'locationAskKey', 'locationAskKeyDropped', 'routeNextKey',
];

export function getTelemetrySettings(): TelemetrySettings {
  const out: any = {};
  for (const k of TELEMETRY_SETTING_KEYS) out[k] = (store as any).get(k);
  return out as TelemetrySettings;
}

/** The one-time line about the automatic /showlocation: seen (before that nothing is typed) and answered. */
/** The route under way, kept over a restart (never a person's). Stays on this PC. */
export const getSavedRoute = (): { route: unknown; step: unknown; at?: unknown } | null => (store as any).get('locationRoute') ?? null;
export function setSavedRoute(saved: { route: unknown; step: number; at: number } | null): void {
  if (saved) (store as any).set('locationRoute', saved);
  else (store as any).delete('locationRoute');
}

// --- The app's look. Never logged and never sent anywhere. ---
export const getThemeChoice = (): ThemeChoice => readChoice((store as any).get('theme'));
export function setThemeChoice(patch: Partial<ThemeChoice>): ThemeChoice {
  const next = readChoice({ ...getThemeChoice(), ...patch });
  (store as any).set('theme', next);
  return next;
}

// --- Displays on this PC (iCUE widgets). On, nothing listens before the player adds one. ---
export const getDisplaysOn = (): boolean => (store as any).get('displaysOn') !== false;
export const setDisplaysOn = (on: boolean): void => (store as any).set('displaysOn', on);

// --- Party / org overlay settings (validated by party-overlay-settings.ts) ---
export function getPartyOverlaySettings(): PartyOverlaySettings {
  const out: any = {};
  for (const k of PARTY_OVERLAY_KEYS) {
    const v = (store as any).get(k);
    out[k] = sanitizePartyOverlaySetting(k, v) ?? PARTY_OVERLAY_DEFAULTS[k];
  }
  return out as PartyOverlaySettings;
}

export function setPartyOverlaySettings(patch: Partial<PartyOverlaySettings>): PartyOverlaySettings {
  // The user used the on/off switch: from now on their choice wins over the default-on migration.
  markOverlaySwitchTouched(store as any, patch);
  for (const k of PARTY_OVERLAY_KEYS) {
    if (!patch || patch[k] === undefined) continue;
    const v = sanitizePartyOverlaySetting(k, patch[k]);
    if (v !== undefined) (store as any).set(k, v);
  }
  return getPartyOverlaySettings();
}

/** One-time 0.3.7 upgrade: overlay on for everyone who never used its switch (see partyOverlayDefaultOnMigration). */
export function migratePartyOverlayDefaults(): { switchedOn: boolean; orgOff: boolean; compassOff: boolean; compassOrg: boolean } {
  const switchedOn = runPartyOverlayMigration(store as any);
  const orgOff = runPartyOverlaySplit(store as any);
  // after the two above: they decide what the overlay switches say
  return { switchedOn, orgOff, compassOff: runCompassOffMigration(store as any), compassOrg: runCompassOrgDefault(store as any) };
}

export function setTelemetrySettings(patch: Partial<TelemetrySettings>): TelemetrySettings {
  for (const k of TELEMETRY_SETTING_KEYS) {
    if (patch[k] === undefined) continue;
    const v = patch[k];
    const ok = k === 'compassPlaces' ? [0, 1, 3, 5].includes(v as number) : k === 'figureColours' ? v === 'voidlog' || v === 'real' : k === 'overlayHotkey' ? typeof v === 'string' : k === 'placeTitleLook' ? typeof v === 'string' && /^[a-z0-9-]{0,32}$/.test(v) : k === 'locationAskGap' || k === 'locationAskKey' || k === 'locationAskKeyDropped' || k === 'routeNextKey' ? Number.isInteger(v) : typeof v === 'boolean';
    if (ok) (store as any).set(k, k === 'locationAskKey' || k === 'routeNextKey' ? pickKey(v) : v);
    if (ok && k === 'locationAskKey') (store as any).set('locationAskKeyDropped', 0); // a choice was made
    if (ok && k === 'compassOverlay') (store as any).set(COMPASS_TOUCHED_KEY, true);
    if (ok && k === 'compassOrg') (store as any).set(COMPASS_ORG_TOUCHED_KEY, true);
  }
  return getTelemetrySettings();
}

// --- Game control settings ---
export type GameControlSettings = { enabled: boolean; favourites: string[]; hotkeys: Record<string, string> };

const ACTION_NAME_OK = /^[A-Za-z0-9_]{1,64}$/;
/** Stored hotkeys: action-name keys only, string accelerators of sane length, bounded count. */
function cleanHotkeys(hk: unknown): Record<string, string> {
  if (!hk || typeof hk !== 'object' || Array.isArray(hk)) return {};
  return Object.fromEntries(
    Object.entries(hk as Record<string, unknown>)
      .filter(([k, v]) => ACTION_NAME_OK.test(k) && typeof v === 'string' && v.length > 0 && v.length <= 64)
      .slice(0, 64),
  ) as Record<string, string>;
}

export function getGameControlSettings(): GameControlSettings {
  const fav = (store as any).get('gameControlFavourites');
  const hk = (store as any).get('gameControlHotkeys');
  return {
    enabled: (store as any).get('gameControlEnabled') === true,
    favourites: Array.isArray(fav) ? fav.filter((x: unknown) => typeof x === 'string' && ACTION_NAME_OK.test(x)) : [],
    hotkeys: cleanHotkeys(hk),
  };
}

export function setGameControlSettings(patch: Partial<GameControlSettings>): GameControlSettings {
  if (typeof patch.enabled === 'boolean') (store as any).set('gameControlEnabled', patch.enabled);
  if (Array.isArray(patch.favourites)) (store as any).set('gameControlFavourites', [...new Set(patch.favourites.filter((x) => typeof x === 'string' && ACTION_NAME_OK.test(x)))].slice(0, 48));
  if (patch.hotkeys && typeof patch.hotkeys === 'object') (store as any).set('gameControlHotkeys', cleanHotkeys(patch.hotkeys));
  return getGameControlSettings();
}
