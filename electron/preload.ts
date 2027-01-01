import { ipcRenderer, contextBridge, IpcRendererEvent } from 'electron' // Added IpcRendererEvent
import { dressPage } from './theme-dress';
import type { SignInResult } from '../shared/sign-in-words';
import type { KillEvent } from '../shared/types'; // For onKillFeedEvent - Corrected path

// the search dropdown and the 3D question lie see-through over the window
// the sign-in window always wears VOIDLOG's own colours
if (!location.pathname.endsWith('/login.html')) dressPage({ seeThrough: /\/(search-drop|local3d-ask)\.html$/.test(location.pathname) });

// --- The app's look (modules/theme.ts) ---
contextBridge.exposeInMainWorld('voidlogTheme', {
  choice: () => ipcRenderer.invoke('theme:choice'),
  choose: (patch: { ship?: string; foot?: string }) => ipcRenderer.invoke('theme:choose', patch),
  /** the Appearance card is still open (true) or gone (false) */
  card: (open: boolean) => ipcRenderer.send('theme:card', open),
  onChoice: (cb: (choice: unknown) => void) => {
    const l = (_e: IpcRendererEvent, choice: unknown) => cb(choice);
    ipcRenderer.on('theme:choice-changed', l);
    return () => ipcRenderer.removeListener('theme:choice-changed', l);
  },
});

// CRITICAL: Basic execution test
console.log('PRELOAD EXECUTING NOW')

// Try dynamic import for titlebar to avoid module resolution issues
let Titlebar: any = null;
let TitlebarColor: any = null;

// Define UserProfile type matching preload.d.ts for clarity in this file
interface UserProfile {
  userId: string;
  username: string;
  rsiHandle: string | null;
  rsiMoniker: string | null;
  avatar: string | null;
  roles: string[];
}

// --------- Expose some API to the Renderer process ---------
contextBridge.exposeInMainWorld('ipcRenderer', {
  on(...args: Parameters<typeof ipcRenderer.on>) {
    const [channel, listener] = args
    ipcRenderer.on(channel, (event, ...args) => listener(event, ...args))
    return ipcRenderer; // Return ipcRenderer for chaining if needed, or void
  },
  off(...args: Parameters<typeof ipcRenderer.off>) {
    const [channel, ...omit] = args
    ipcRenderer.off(channel, ...omit)
    return ipcRenderer;
  },
  send(...args: Parameters<typeof ipcRenderer.send>) {
    const [channel, ...omit] = args
    ipcRenderer.send(channel, ...omit)
  },
  invoke<T>(...args: Parameters<typeof ipcRenderer.invoke>): Promise<T> { // Generic type for invoke
    const [channel, ...omit] = args
    return ipcRenderer.invoke(channel, ...omit)
  },
  removeListener(...args: Parameters<typeof ipcRenderer.removeListener>) {
    const [channel, listener] = args;
    ipcRenderer.removeListener(channel, listener);
    return ipcRenderer;
  },
  removeAllListeners(channel: string) {
    ipcRenderer.removeAllListeners(channel);
    return ipcRenderer;
  },
  sendToHost(channel: string, ...args: any[]) { // For webview preload
    ipcRenderer.sendToHost(channel, ...args);
  }
})

// --------- Electron Auth Bridge API ---------
contextBridge.exposeInMainWorld('electronAuthBridge', {
  getStoredAuthData: (): Promise<{ accessToken: string | null; refreshToken: string | null; user: any | null }> => {
    return ipcRenderer.invoke('auth:get-tokens');
  },
  notifyElectronOfNewTokens: (tokens: { accessToken: string; refreshToken: string; user?: any }): void => {
    ipcRenderer.send('auth:store-tokens', tokens);
  },
  onTokensUpdated: (callback: (event: IpcRendererEvent, tokens: { accessToken: string | null; refreshToken: string | null; user: any | null }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, tokens: { accessToken: string | null; refreshToken: string | null; user: any | null }) => callback(_event, tokens);
    ipcRenderer.on('auth:tokens-updated', listener);
    return () => {
      ipcRenderer.removeListener('auth:tokens-updated', listener);
    };
  },
});

// --------- Log Monitor Specific API ---------
contextBridge.exposeInMainWorld('logMonitorApi', {
  // Generic IPC invoke method for any IPC channel
  invoke: <T>(...args: Parameters<typeof ipcRenderer.invoke>): Promise<T> => {
    const [channel, ...omit] = args
    return ipcRenderer.invoke(channel, ...omit)
  },
  
  // Renderer to Main (Invoke/Send)
  getLogPath: (): Promise<string> => ipcRenderer.invoke('get-log-path'),
  setLogPath: (newPath: string): void => ipcRenderer.send('set-log-path', newPath),
  selectLogDirectory: (): Promise<string | null> => ipcRenderer.invoke('select-log-directory'),
  getSessions: (limit?: number): Promise<any[]> => ipcRenderer.invoke('get-sessions', limit),

  // Kill Feed API
  getKillEvents: (limit?: number): Promise<KillEvent[]> => ipcRenderer.invoke('get-kill-events', limit),
  getGlobalKillEvents: (limit?: number): Promise<KillEvent[]> => ipcRenderer.invoke('get-global-kill-events', limit),
  setFeedMode: (mode: 'player' | 'global'): Promise<boolean> => ipcRenderer.invoke('set-feed-mode', mode),
  getFeedMode: (): Promise<'player' | 'global'> => ipcRenderer.invoke('get-feed-mode'),

  // EventStore Search and Pagination API
  searchEvents: (query: string, limit?: number, offset?: number): Promise<{ events: KillEvent[]; total: number; hasMore: boolean }> => 
    ipcRenderer.invoke('search-events', query, limit, offset),
  loadEventsBefore: (time: number, ids: string[]): Promise<{ events: KillEvent[]; hasMore: boolean; totalLoaded: number }> => ipcRenderer.invoke('load-events-before', time, ids),
  onFeedReload: (callback: () => void): (() => void) => {
    const listener = () => callback();
    ipcRenderer.on('feed-reload', listener);
    return () => ipcRenderer.removeListener('feed-reload', listener);
  },
  loadMoreEvents: (limit?: number, offset?: number): Promise<{ events: KillEvent[]; hasMore: boolean; totalLoaded: number }> => 
    ipcRenderer.invoke('load-more-events', limit, offset),
  getEventStoreStats: (): Promise<{ memoryEvents: number; databaseEvents: number; playerEvents: number; sources: Record<string, number>; oldestEvent: Date | null; newestEvent: Date | null } | null> => 
    ipcRenderer.invoke('get-event-store-stats'),
  
  // Event Details API
  openEventDetailsWindow: (eventData: KillEvent): Promise<boolean> => {
    console.log('Preload: Calling openEventDetailsWindow with event ID:', eventData?.id);
    try {
      const jsonString = JSON.stringify(eventData);
      const serializedData = JSON.parse(jsonString);
      console.log('Preload: Serialized event data successfully');
      return ipcRenderer.invoke('open-event-details-window', serializedData);
    } catch (error) {
      console.error('Preload: Error serializing event data:', error);
      const minimalData = {
        id: eventData?.id || 'unknown-id',
        timestamp: eventData?.timestamp || new Date().toISOString(),
        deathType: eventData?.deathType || 'Unknown'
      };
      console.log('Preload: Trying with minimal data:', minimalData);
      return ipcRenderer.invoke('open-event-details-window', minimalData);
    }
  },
  getPassedEventData: (): Promise<KillEvent | null> => {
    console.log('Preload: Getting passed event data');
    return ipcRenderer.invoke('get-passed-event-data');
  },
  closeCurrentWindow: (): Promise<boolean> => {
    console.log('Preload: Requesting to close current window');
    return ipcRenderer.invoke('close-current-window');
  },
  
  // Settings API
  getLastLoggedInUser: (): Promise<string> => ipcRenderer.invoke('get-last-logged-in-user'),
  getNotificationSettings: (): Promise<boolean> => ipcRenderer.invoke('get-notification-settings'),
  setNotificationSettings: (value: boolean): Promise<boolean> => ipcRenderer.invoke('set-notification-settings', value),
  getLastActivePage: (): Promise<string> => ipcRenderer.invoke('get-last-active-page'),
  setLastActivePage: (page: string): Promise<string> => ipcRenderer.invoke('set-last-active-page', page),
  getFeedShipPictures: (): Promise<boolean> => ipcRenderer.invoke('get-feed-ship-pictures'),
  setFeedShipPictures: (value: boolean): Promise<boolean> => ipcRenderer.invoke('set-feed-ship-pictures', value),
  onFeedShipPictures: (callback: (on: boolean) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, on: boolean) => callback(on);
    ipcRenderer.on('feed-ship-pictures', listener);
    return () => ipcRenderer.removeListener('feed-ship-pictures', listener);
  },
  getFetchProfileData: (): Promise<boolean> => ipcRenderer.invoke('get-fetch-profile-data'),
  setFetchProfileData: (value: boolean): Promise<boolean> => ipcRenderer.invoke('set-fetch-profile-data', value),
  getSoundEffects: (): Promise<boolean> => ipcRenderer.invoke('get-sound-effects'),
  setSoundEffects: (value: boolean): Promise<boolean> => ipcRenderer.invoke('set-sound-effects', value),
  
  // New Sound Preferences API
  openMapAt: (placeId: string): Promise<any> => ipcRenderer.invoke('open-map-at', placeId),
  eventPageLinks: (asks: { kind: string; id: string; proven?: boolean }[]): Promise<Record<string, string>> => ipcRenderer.invoke('event-page:links', asks),
  openEventPage: (page: string): Promise<boolean> => ipcRenderer.invoke('event-page:open', page),
  openServerEvent: (id: string): Promise<boolean> => ipcRenderer.invoke('event-page:event', id),
  stopSharing: (): Promise<any> => ipcRenderer.invoke('stop-sharing'),
  getSharing: (): Promise<any> => ipcRenderer.invoke('get-sharing'),
  setSharing: (patch: any): Promise<any> => ipcRenderer.invoke('set-sharing', patch),
  getSpending: (): Promise<any> => ipcRenderer.invoke('get-spending'),
  watchSpending: (on: boolean) => ipcRenderer.send('spending-watch', on),
  onSpendingChanged: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('spending-changed', listener);
    return () => {
      ipcRenderer.removeListener('spending-changed', listener);
    };
  },
  answerShipService: (id: string, answer: 'yes' | 'no' | null): Promise<boolean> => ipcRenderer.invoke('answer-ship-service', id, answer),
  exportSpendingCsv: (period: string): Promise<{ path?: string | null; error?: string }> => ipcRenderer.invoke('export-spending-csv', period),
  getSoundPreferences: (): Promise<any> => ipcRenderer.invoke('get-sound-preferences'),
  setSoundPreferences: (preferences: any): Promise<boolean> => ipcRenderer.invoke('set-sound-preferences', preferences),
  selectSoundFile: (): Promise<string | null> => ipcRenderer.invoke('select-sound-file'),
  testSound: (soundPath: string, volume?: number): Promise<boolean> => ipcRenderer.invoke('test-sound', soundPath, volume),
  getDefaultSounds: (): Promise<{ name: string; displayName: string }[]> => ipcRenderer.invoke('get-default-sounds'),

  // Launch on Startup
  getLaunchOnStartup: (): Promise<boolean> => ipcRenderer.invoke('get-launch-on-startup'),
  setLaunchOnStartup: (value: boolean): Promise<boolean> => ipcRenderer.invoke('set-launch-on-startup', value),
  
  getApiSettings: (): Promise<{ offlineMode: boolean }> => ipcRenderer.invoke('get-api-settings'),
  setApiSettings: (settings: { offlineMode: boolean }): Promise<boolean> => ipcRenderer.invoke('set-api-settings', settings),
  getCsvLogPath: (): Promise<string> => ipcRenderer.invoke('get-csv-log-path'),
  setCsvLogPath: (newPath: string): Promise<boolean> => ipcRenderer.invoke('set-csv-log-path', newPath),
  
  // Window Actions
  openSettingsWindow: (): Promise<void> => ipcRenderer.invoke('open-settings-window'),
  openWebContentWindow: (section: 'profile' | 'leaderboard' | 'stats' | 'wiki' | 'my-orgs' | 'map' | '/'): Promise<{
    success: boolean;
    architecture?: 'webcontentsview' | 'browserwindow';
    error?: string;
  }> => ipcRenderer.invoke('open-web-content-window', section),
  closeSettingsWindow: (): Promise<boolean> => ipcRenderer.invoke('close-settings-window'),
  closeWebContentWindow: (): Promise<{
    success: boolean;
    architecture?: 'webcontentsview' | 'browserwindow' | 'unknown';
    error?: string;
  }> => ipcRenderer.invoke('close-web-content-window'),
  
  // External website window with authentication
  openExternalWebWindow: (url: string, options?: { 
    width?: number, 
    height?: number, 
    title?: string,
    enableAuth?: boolean 
  }): Promise<{ success: boolean, windowId?: number, error?: string }> => 
    ipcRenderer.invoke('open-external-web-window', url, options),
  // Window controls are now handled by custom-electron-titlebar

  // Entity Resolution API
  resolveEntity: (entityId: string, serverEnriched?: any): Promise<any> => 
    ipcRenderer.invoke('entity:resolve', entityId, serverEnriched),
  resolveEntitiesBatch: (entityIds: string[]): Promise<any[]> => 
    ipcRenderer.invoke('entity:resolve-batch', entityIds),
  isNpcEntity: (entityId: string): Promise<boolean> => 
    ipcRenderer.invoke('entity:is-npc', entityId),
  filterNpcs: (entityIds: string[]): Promise<string[]> => 
    ipcRenderer.invoke('entity:filter-npcs', entityIds),
  
  // Definitions API
  getDefinitions: (): Promise<any> => 
    ipcRenderer.invoke('definitions:get'),
  getDefinitionsVersion: (): Promise<string | null> => 
    ipcRenderer.invoke('definitions:get-version'),
  getDefinitionsStats: (): Promise<any> => 
    ipcRenderer.invoke('definitions:get-stats'),
  forceRefreshDefinitions: (serverBaseUrl?: string): Promise<boolean> => 
    ipcRenderer.invoke('definitions:force-refresh', serverBaseUrl),
  testNpcPatterns: (): Promise<any[]> => 
    ipcRenderer.invoke('debug:test-npc-patterns'),
  forceRefreshNpcList: (): Promise<boolean> => 
    ipcRenderer.invoke('force-refresh-npc-list'),

  // Debug Actions
  resetSessions: (): Promise<boolean> => ipcRenderer.invoke('reset-sessions'),
  resetEvents: (): Promise<boolean> => ipcRenderer.invoke('reset-events'),
  rescanLog: (): Promise<boolean> => ipcRenderer.invoke('rescan-log'),

  // Auth Actions
  authLogin: (identifier: string, password: string): Promise<SignInResult> => ipcRenderer.invoke('auth:login', identifier, password),
  authLoginInBrowser: (): Promise<SignInResult> => ipcRenderer.invoke('auth:browser-login'),
  authCancelBrowserLogin: (): Promise<void> => ipcRenderer.invoke('auth:browser-login-cancel'),
  authOpenBrowserAgain: (): Promise<boolean> => ipcRenderer.invoke('auth:browser-login-again'),
  authCopyBrowserLink: (): Promise<boolean> => ipcRenderer.invoke('auth:browser-login-copy'),
  onBrowserNotOpened: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('auth:browser-not-opened', listener);
    return () => ipcRenderer.removeListener('auth:browser-not-opened', listener);
  },
  authLogout: (): Promise<boolean> => ipcRenderer.invoke('auth:logout'),
  authGetStatus: (): Promise<{ isAuthenticated: boolean; username: string | null; userId: string | null; loginLost: boolean }> => ipcRenderer.invoke('auth:getStatus'),
  authGetAccessToken: (): Promise<string | null> => ipcRenderer.invoke('auth:getAccessToken'),
  authGetTokens: (): Promise<{ accessToken: string | null; refreshToken: string | null; user: UserProfile | null }> => ipcRenderer.invoke('auth:get-tokens'),
  authStoreTokens: (tokens: { accessToken: string; refreshToken: string; user?: UserProfile }): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('auth:store-tokens', tokens),
  authRefreshToken: (): Promise<UserProfile | null> => ipcRenderer.invoke('auth:refreshToken'),
  authDismissLost: (): Promise<void> => ipcRenderer.invoke('auth:dismiss-lost'),
  authShowLogin: (): Promise<void> => ipcRenderer.invoke('auth:show-login'),
  
  // Config Management API
  getEventFilter: (): Promise<'all' | 'local'> => ipcRenderer.invoke('config:get-event-filter'),
  setEventFilter: (filter: 'all' | 'local'): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('config:set-event-filter', filter),
  
  // Category Management API
  getDiscoveredCategories: (): Promise<Record<string, any>> => ipcRenderer.invoke('config:get-discovered-categories'),
  getSelectedCategoryFilters: (): Promise<string[]> => ipcRenderer.invoke('config:get-selected-category-filters'),
  setSelectedCategoryFilters: (categoryIds: string[]): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('config:set-selected-category-filters', categoryIds),
  toggleCategoryFilter: (categoryId: string): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('config:toggle-category-filter', categoryId),
  
  // Authentication Actions for Login Popup
  authLoginSuccess: (): Promise<void> => ipcRenderer.invoke('auth:loginSuccess'),
  authContinueAsGuest: (): Promise<void> => ipcRenderer.invoke('auth:continueAsGuest'),
  authCloseLoginWindow: (): Promise<void> => ipcRenderer.invoke('auth:closeLoginWindow'),

  // --- New WebContentsView Architecture API ---
  
  // Navigate to a specific section in WebContentsView
  webContentNavigateToSection: (section: 'profile' | 'leaderboard' | 'map'): Promise<{
    success: boolean;
    section?: string;
    architecture?: 'webcontentsview' | 'browserwindow';
    error?: string;
  }> => ipcRenderer.invoke('web-content:navigate-to-section', section),

  // Update authentication tokens in WebContentsView
  webContentUpdateAuthTokens: (tokens: {
    accessToken?: string;
    refreshToken?: string;
    user?: UserProfile;
  } | null): Promise<{
    success: boolean;
    error?: string;
  }> => ipcRenderer.invoke('web-content:update-auth-tokens', tokens),

  // Switch between WebContentsView and BrowserWindow architecture
  webContentSetArchitecture: (useWebContentsView: boolean): Promise<{
    success: boolean;
    architecture?: 'webcontentsview' | 'browserwindow' | 'unknown';
    useWebContentsView?: boolean;
    error?: string;
  }> => ipcRenderer.invoke('web-content:set-architecture', useWebContentsView),

  // Get current architecture being used
  webContentGetArchitecture: (): Promise<{
    success: boolean;
    architecture?: 'webcontentsview' | 'browserwindow' | 'unknown';
    error?: string;
  }> => ipcRenderer.invoke('web-content:get-architecture'),

  // --- Authenticated WebContentsView Methods ---
  
  // Open authenticated WebContentsView window
  openAuthenticatedWebContentWindow: (section?: 'profile' | 'leaderboard' | 'map'): Promise<{
    success: boolean;
    architecture?: 'webcontents-view-authenticated';
    section?: 'profile' | 'leaderboard' | 'map';
    error?: string;
  }> => ipcRenderer.invoke('open-authenticated-web-content-window', section),

  // Close authenticated WebContentsView window
  closeAuthenticatedWebContentWindow: (): Promise<{
    success: boolean;
    architecture?: 'webcontents-view-authenticated';
    error?: string;
  }> => ipcRenderer.invoke('close-authenticated-web-content-window'),

  // --- Enhanced WebContentsView API ---

  // Open enhanced WebContentsView window (new architecture)
  openEnhancedWebContentWindow: (section?: 'telemetry' | 'profile' | 'leaderboard' | 'map' | 'events' | 'stats' | 'wiki' | 'my-orgs' | 'missions' | 'profile-settings'): Promise<{
    success: boolean;
    architecture?: string;
    section?: string;
    error?: string;
    timestamp?: string;
  }> => ipcRenderer.invoke('enhanced-window:attach-to-existing', section),

  // Close enhanced WebContentsView window
  closeEnhancedWebContentWindow: (): Promise<boolean> => 
    ipcRenderer.invoke('enhanced-window:close-window'),

  // Get enhanced WebContentsView window status
  getEnhancedWebContentStatus: (): Promise<{
    isOpen: boolean;
    activeSection: 'profile' | 'leaderboard' | 'map' | null;
    architecture: string;
    authenticationEnabled: boolean;
  }> => ipcRenderer.invoke('enhanced-window:get-status'),

  // Execute JavaScript in WebContentsView (DOM bridge)
  executeInWebContentsView: (jsCode: string): Promise<{ success: boolean; error?: string }> => 
    ipcRenderer.invoke('enhanced-webcontents:execute-js', jsCode),

  // Navigate to search page with query parameters
  navigateToSearchPage: (query: string): Promise<{ success: boolean; error?: string }> => 
    ipcRenderer.invoke('enhanced-webcontents:navigate-to-search', query),

  // Window Status Methods
  getSettingsWindowStatus: (): Promise<{ isOpen: boolean }> => 
    ipcRenderer.invoke('get-settings-window-status'),
  getWebContentWindowStatus: (): Promise<{
    isOpen: boolean;
    activeSection: 'telemetry' | 'profile' | 'leaderboard' | 'map' | 'stats' | 'wiki' | 'my-orgs' | '/' | null;
    architecture: 'webcontentsview' | 'browserwindow' | 'unknown';
    error?: string;
  }> => ipcRenderer.invoke('get-web-content-window-status'),

  // Profile Action
  getProfile: (): Promise<UserProfile | null> => ipcRenderer.invoke('get-profile'),

  // Resource Path
  getResourcePath: (): Promise<string> => ipcRenderer.invoke('get-resource-path'),
  getPreloadPath: (scriptName: string): Promise<string> => ipcRenderer.invoke('get-preload-path', scriptName),
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('get-app-version'),
  getGuestModeStatus: (): Promise<boolean> => ipcRenderer.invoke('app:get-guest-mode-status'),

  // Location Data API
  getCurrentLocation: (): Promise<string> => ipcRenderer.invoke('get-current-location'),
  getLocationHistory: (): Promise<Array<{timestamp: string, location: string, source: string}>> => ipcRenderer.invoke('get-location-history'),
  getLocationState: (): Promise<{currentLocation: string, locationHistory: Array<{timestamp: string, location: string, source: string}>, historyCount: number}> => ipcRenderer.invoke('get-location-state'),
  clearZoneHistory: (): Promise<{success: boolean, error?: string}> => ipcRenderer.invoke('zone:clear-history'),

  // Log Backup Scanner API
  checkLogBackupsAvailable: (): Promise<{ available: boolean; fileCount: number; newFileCount: number; backupsPath: string }> =>
    ipcRenderer.invoke('backup:check-available'),
  getBackupScanStatus: (): Promise<any> =>
    ipcRenderer.invoke('backup:get-status'),
  scanLogBackups: (): Promise<{ success: boolean; reason?: string }> =>
    ipcRenderer.invoke('backup:scan'),
  clearBackupScanRecords: (): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('backup:clear-records'),
  onBackupScanProgress: (callback: (event: IpcRendererEvent, progress: any) => void): (() => void) => {
    ipcRenderer.on('backup-scan-progress', callback);
    return () => ipcRenderer.removeListener('backup-scan-progress', callback);
  },

  // --- Generic IPC Message Listener ---
  onIpcMessage: (channel: string, callback: (...args: any[]) => void) => {
    const listener = (_event: IpcRendererEvent, ...args: any[]) => callback(...args);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  onMainAuthUpdate: (callback: (event: IpcRendererEvent, authData: any) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, authData: any) => callback(_event, authData);
    ipcRenderer.on('main-auth-update', listener);
    return () => { // Return a cleanup function
      ipcRenderer.removeListener('main-auth-update', listener);
    };
  },

  // Main to Renderer (Receive)
  onLogUpdate: (callback: (event: IpcRendererEvent, content: string) => void): (() => void) => {
    ipcRenderer.on('log-update', callback)
    return () => ipcRenderer.removeListener('log-update', callback)
  },
  onLogReset: (callback: (event: IpcRendererEvent) => void): (() => void) => {
    ipcRenderer.on('log-reset', callback)
    return () => ipcRenderer.removeListener('log-reset', callback)
  },
  onLogStatus: (callback: (event: IpcRendererEvent, status: string) => void): (() => void) => {
    ipcRenderer.on('log-status', callback)
    return () => ipcRenderer.removeListener('log-status', callback)
  },
  onLogPathUpdated: (callback: (event: IpcRendererEvent, newPath: string) => void): (() => void) => {
    ipcRenderer.on('log-path-updated', callback)
    return () => ipcRenderer.removeListener('log-path-updated', callback)
  },
  onKillFeedEvent: (callback: (event: IpcRendererEvent, data: { event: KillEvent, source: 'player' | 'global' | 'server' | 'local', isNew?: boolean, announce?: boolean } | null) => void): (() => void) => {
    ipcRenderer.on('kill-feed-event', callback)
    return () => ipcRenderer.removeListener('kill-feed-event', callback)
  },
  onAuthStatusChanged: (callback: (event: IpcRendererEvent, status: { isAuthenticated: boolean; username: string | null; userId: string | null; loginLost: boolean }) => void): (() => void) => {
    ipcRenderer.on('auth-status-changed', callback);
    return () => ipcRenderer.removeListener('auth-status-changed', callback);
  },
  onConnectionStatusChanged: (callback: (event: IpcRendererEvent, status: 'disconnected' | 'connecting' | 'connected' | 'error') => void): (() => void) => {
    ipcRenderer.on('connection-status-changed', callback);
    return () => ipcRenderer.removeListener('connection-status-changed', callback);
  },
  reconnectToServer: (): Promise<void> => ipcRenderer.invoke('server:reconnect'),
  onGameModeUpdate: (callback: (event: IpcRendererEvent, mode: 'PU' | 'AC' | 'Unknown') => void): (() => void) => {
    ipcRenderer.on('game-mode-update', callback);
    return () => ipcRenderer.removeListener('game-mode-update', callback);
  },
  onSettingsWindowStatus: (callback: (event: IpcRendererEvent, status: { isOpen: boolean }) => void): (() => void) => {
    ipcRenderer.on('settings-window-status', callback);
    return () => ipcRenderer.removeListener('settings-window-status', callback);
  },
  onWebContentWindowStatus: (callback: (event: IpcRendererEvent, status: {
    isOpen: boolean;
    activeSection: 'telemetry' | 'profile' | 'leaderboard' | 'map' | 'stats' | 'wiki' | 'my-orgs' | '/' | null;
    architecture?: 'webcontentsview' | 'browserwindow' | 'unknown';
  }) => void): (() => void) => {
    ipcRenderer.on('web-content-window-status', callback);
    return () => ipcRenderer.removeListener('web-content-window-status', callback);
  },

  // Listen for navigation requests from main process
  onNavigateToSection: (callback: (event: IpcRendererEvent, section: string) => void): (() => void) => {
    ipcRenderer.on('navigate-to-section', callback);
    return () => ipcRenderer.removeListener('navigate-to-section', callback);
  },

  // Update Events
  checkForUpdate: () => {
    ipcRenderer.send('check-for-update');
  },
  onUpdateStatus: (callback: (status: any) => void): (() => void) => {
    const fn = (_e: IpcRendererEvent, status: any) => callback(status);
    ipcRenderer.on('updates:status', fn);
    return () => ipcRenderer.removeListener('updates:status', fn);
  },
  downloadUpdate: () => {
    ipcRenderer.send('download-update');
  },
  installUpdate: () => {
    ipcRenderer.send('install-update');
  },
  onUpdateChecking: (callback: (event: IpcRendererEvent) => void): (() => void) => {
    ipcRenderer.on('update-checking', callback);
    return () => ipcRenderer.removeListener('update-checking', callback);
  },
  onUpdateCheckingTimeout: (callback: (event: IpcRendererEvent) => void): (() => void) => {
    ipcRenderer.on('update-checking-timeout', callback);
    return () => ipcRenderer.removeListener('update-checking-timeout', callback);
  },
  onUpdateAvailable: (callback: (event: IpcRendererEvent, info: { version: string; releaseDate?: string; releaseNotes?: string }) => void): (() => void) => {
    ipcRenderer.on('update-available', callback);
    return () => ipcRenderer.removeListener('update-available', callback);
  },
  onUpdateNotAvailable: (callback: (event: IpcRendererEvent) => void): (() => void) => {
    ipcRenderer.on('update-not-available', callback);
    return () => ipcRenderer.removeListener('update-not-available', callback);
  },
  onUpdateDownloadProgress: (callback: (event: IpcRendererEvent, progress: number, speed: number, transferred: number, total: number) => void): (() => void) => {
    ipcRenderer.on('update-download-progress', callback);
    return () => ipcRenderer.removeListener('update-download-progress', callback);
  },
  onUpdateDownloaded: (callback: (event: IpcRendererEvent, info: { version: string; releaseDate?: string; releaseNotes?: string }) => void): (() => void) => {
    ipcRenderer.on('update-downloaded', callback);
    return () => ipcRenderer.removeListener('update-downloaded', callback);
  },
  onUpdateError: (callback: (event: IpcRendererEvent, error: string) => void): (() => void) => {
    ipcRenderer.on('update-error', callback);
    return () => ipcRenderer.removeListener('update-error', callback);
  },

  // Debug Update Simulation
  debugSimulateUpdateAvailable: () => {
    ipcRenderer.send('debug:simulate-update-available');
  },
  debugSimulateUpdateDownload: () => {
    ipcRenderer.send('debug:simulate-update-download');
  },
  debugSimulateUpdateError: () => {
    ipcRenderer.send('debug:simulate-update-error');
  },
  debugSimulateUpdateChecking: () => {
    ipcRenderer.send('debug:simulate-update-checking');
  },
  debugResetUpdateSimulation: () => {
    ipcRenderer.send('debug:reset-update-simulation');
  },

  // Debug logging to main process
  sendLogToMain: (message: string) => {
    return ipcRenderer.invoke('send-log-to-main', message);
  },

  // Open URL in default browser
  openExternal: (url: string): Promise<void> => {
    return ipcRenderer.invoke('open-external', url);
  },

  removeAllListeners: () => {
    const channels = [
      'log-update', 'log-reset', 'log-status', 'log-path-updated',
      'kill-feed-event', 'auth-status-changed', 'connection-status-changed',
      'game-mode-update', 'settings-window-status', 'web-content-window-status',
      'update-checking', 'update-available', 'update-not-available',
      'update-download-progress', 'update-downloaded', 'update-error',
      'backup-scan-progress'
    ];
    channels.forEach(channel => ipcRenderer.removeAllListeners(channel));
  }
})

// Expose window control API for fallback titlebar
contextBridge.exposeInMainWorld('electronAPI', {
  minimizeWindow: () => {
    console.log('Minimize button clicked, sending window-minimize');
    ipcRenderer.send('window-minimize');
  },
  maximizeWindow: () => {
    console.log('Maximize button clicked, sending window-maximize');
    ipcRenderer.send('window-maximize');
  },
  closeWindow: () => {
    console.log('Close button clicked, sending window-close');
    ipcRenderer.send('window-close');
  },
  navigation: {
    request: (section: string) => {
      console.log(`Navigation request for section: ${section}`);
      return ipcRenderer.invoke('navigation:request', section);
    },
    close: (section?: string) => {
      console.log(`Navigation close request for section: ${section || 'current'}`);
      return ipcRenderer.invoke('navigation:close', section);
    },
    getState: () => {
      console.log('Getting navigation state');
      return ipcRenderer.invoke('navigation:get-state');
    },
    onStateChange: (callback: (state: any) => void) => {
      console.log('Setting up navigation state change listener');
      const listener = (_: any, state: any) => callback(state);
      ipcRenderer.on('navigation-state-changed', listener);
      return () => {
        ipcRenderer.removeListener('navigation-state-changed', listener);
      };
    }
  }
})

// --- Custom Title Bar Initialization ---
window.addEventListener('DOMContentLoaded', async () => {
  // The search dropdown and the 3D question are bare see-through views over the window: no title bar of their own.
  if (location.pathname.endsWith('/search-drop.html') || location.pathname.endsWith('/local3d-ask.html')) return;
  console.log('DOMContentLoaded - attempting to load titlebar...');
  try {
    // Dynamic import to avoid module resolution issues
    console.log('Importing custom-electron-titlebar...');
    const titlebarModule = await import('custom-electron-titlebar');
    console.log('Titlebar module loaded:', titlebarModule);
    
    Titlebar = titlebarModule.Titlebar;
    TitlebarColor = titlebarModule.TitlebarColor;
    
    console.log('Creating titlebar with TitlebarColor.TRANSPARENT...');
    new Titlebar({
      backgroundColor: TitlebarColor.TRANSPARENT,
      titleHorizontalAlignment: 'center',
      enableMnemonics: false,
      unfocusEffect: false,
    });
    
    console.log('Titlebar initialized successfully');
  } catch (error) {
    console.error('Failed to load titlebar:', error);
    console.error('Error details:', error instanceof Error ? error.message : String(error));
    
    // Fallback: Create a simple custom titlebar
    console.log('Creating fallback titlebar...');
    createFallbackTitlebar();
  }
});

// Fallback titlebar implementation
function createFallbackTitlebar() {
  const titlebar = document.createElement('div');
  titlebar.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 32px;
    background: transparent;
    display: flex;
    justify-content: flex-end;
    align-items: center;
    z-index: 9999;
    -webkit-app-region: drag;
  `;
  
  // Window controls container
  const controls = document.createElement('div');
  controls.style.cssText = `
    display: flex;
    -webkit-app-region: no-drag;
  `;
  
  // Minimize button
  const minimize = createControlButton('−', () => {
    console.log('Minimize button clicked in fallback titlebar');
    console.log('Sending window-minimize via direct ipcRenderer');
    ipcRenderer.send('window-minimize');
  });
  
  // Maximize button  
  const maximize = createControlButton('□', () => {
    console.log('Maximize button clicked in fallback titlebar');
    console.log('Sending window-maximize via direct ipcRenderer');
    ipcRenderer.send('window-maximize');
  });
  
  // Close button
  const close = createControlButton('×', () => {
    console.log('Close button clicked in fallback titlebar');
    console.log('Sending window-close via direct ipcRenderer');
    ipcRenderer.send('window-close');
  });
  close.addEventListener('mouseenter', () => {
    close.style.backgroundColor = '#e81123';
  });
  close.addEventListener('mouseleave', () => {
    close.style.backgroundColor = 'transparent';
  });
  
  controls.appendChild(minimize);
  controls.appendChild(maximize);
  controls.appendChild(close);
  titlebar.appendChild(controls);
  document.body.appendChild(titlebar);
  
  console.log('Fallback titlebar created');
}

function createControlButton(text: string, onclick: () => void) {
  const button = document.createElement('button');
  button.textContent = text;
  button.style.cssText = `
    width: 46px;
    height: 32px;
    border: none;
    background: transparent;
    color: white;
    font-size: 16px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background-color 0.2s;
  `;
  
  button.addEventListener('mouseenter', () => {
    button.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
  });
  
  button.addEventListener('mouseleave', () => {
    button.style.backgroundColor = 'transparent';
  });
  
  button.addEventListener('click', onclick);
  return button;
}

// --- Game control (local TriggerGameAction). The main process also checks the sender frame. ---
contextBridge.exposeInMainWorld('voidlogControl', {
  getState: () => ipcRenderer.invoke('game-control:get-state'),
  setEnabled: (enabled: boolean) => ipcRenderer.invoke('game-control:set-enabled', enabled === true),
  refresh: () => ipcRenderer.invoke('game-control:refresh'),
  trigger: (name: string, opts?: { holdMs?: number; confirmToken?: string }) => ipcRenderer.invoke('game-control:trigger', name, opts ?? {}),
  arm: (name: string) => ipcRenderer.invoke('game-control:arm', name),
  disarm: (token: string) => ipcRenderer.invoke('game-control:disarm', token),
  setFavourites: (names: string[]) => ipcRenderer.invoke('game-control:set-favourites', names),
  setHotkey: (action: string, accelerator: string | null) => ipcRenderer.invoke('game-control:set-hotkey', action, accelerator),
  checkHotkey: (action: string, accelerator: string) => ipcRenderer.invoke('game-control:check-hotkey', action, accelerator),
  userCfgPreview: () => ipcRenderer.invoke('game-control:user-cfg-preview'),
  selectGameRoot: () => ipcRenderer.invoke('game-control:select-game-root'),
  enableTriggerInUserCfg: (token: string) => ipcRenderer.invoke('game-control:enable-user-cfg', token),
  onEvent: (cb: (e: unknown) => void) => {
    const listener = (_e: IpcRendererEvent, payload: unknown) => cb(payload);
    ipcRenderer.on('game-control:event', listener);
    return () => ipcRenderer.removeListener('game-control:event', listener);
  },
});

// --- The search of the big window (modules/search-drop.ts) ---
const listen = (channel: string, cb: (value: any) => void) => {
  const l = (_e: IpcRendererEvent, value: unknown) => cb(value);
  ipcRenderer.on(channel, l);
  return () => ipcRenderer.removeListener(channel, l);
};
/** The window's search field. */
contextBridge.exposeInMainWorld('voidlogSearchField', {
  text: (value: string) => ipcRenderer.send('search-drop:field', value),
  key: (key: string) => ipcRenderer.send('search-drop:key', key),
  close: () => ipcRenderer.send('search-drop:close'),
  onCleared: (cb: () => void) => listen('search-drop:cleared', () => cb()),
});
/** The dropdown's own page. */
contextBridge.exposeInMainWorld('voidlogSearchDrop', {
  ready: () => ipcRenderer.send('search-drop:ready'),
  size: (height: number) => ipcRenderer.send('search-drop:size', height),
  pick: (path: string) => ipcRenderer.send('search-drop:pick', path),
  refocus: () => ipcRenderer.send('search-drop:refocus'),
  onText: (cb: (text: string) => void) => listen('search-drop:text', cb),
  onKey: (cb: (key: string) => void) => listen('search-drop:key', cb),
});

// --- Main window sections (modules/main-view.ts) ---
contextBridge.exposeInMainWorld('voidlogWhatsNew', {
  open: () => ipcRenderer.invoke('whats-new:open'),
  done: () => ipcRenderer.invoke('whats-new:done'),
  earlier: () => ipcRenderer.invoke('whats-new:earlier'),
  looks: () => ipcRenderer.invoke('whats-new:looks'),
});

contextBridge.exposeInMainWorld('voidlogMainView', {
  ready: (headerHeight: number) => ipcRenderer.invoke('main-view:ready', headerHeight),
  header: (height: number, bar?: number) => ipcRenderer.send('main-view:header', height, bar),
  open: (section: string | null, path?: string) => ipcRenderer.invoke('main-view:open', section, path),
  retry: () => ipcRenderer.send('main-view:retry'),
  /** Ctrl+K was pressed inside the website view. */
  onFind: (cb: () => void) => {
    const l = () => cb();
    ipcRenderer.on('main-view:find', l);
    return () => ipcRenderer.removeListener('main-view:find', l);
  },
  onState: (cb: (s: unknown) => void) => {
    const l = (_e: IpcRendererEvent, s: unknown) => cb(s);
    ipcRenderer.on('main-view:state', l);
    return () => ipcRenderer.removeListener('main-view:state', l);
  },
});

// --- Native Telemetry page (main content window + its pop-out). The main process checks the sender. ---
// 3D from the player's own game files (electron/modules/local3d.ts), for the app's own pages
contextBridge.exposeInMainWorld('voidlogLocal3d', {
  state: () => ipcRenderer.invoke('local3d:state'),
  onState: (cb: (state: unknown) => void) => listen('local3d:changed', cb),
  ask: () => ipcRenderer.invoke('local3d:ask'),
  setOn: (on: boolean) => ipcRenderer.invoke('local3d:set-on', on),
  pause: (paused: boolean) => ipcRenderer.invoke('local3d:pause', paused),
  retry: () => ipcRenderer.invoke('local3d:retry'),
  remove: () => ipcRenderer.invoke('local3d:delete'),
  chooseFolder: () => ipcRenderer.invoke('local3d:choose-folder'),
  picture: (cls: string) => ipcRenderer.invoke('local3d:picture', cls),
  /** The question's own page only (electron/modules/local3d-ask.ts). */
  yes: () => ipcRenderer.invoke('local3d-ask:yes'),
  close: () => ipcRenderer.send('local3d-ask:close'),
  link: (which: 'tos' | 'eula') => ipcRenderer.send('local3d-ask:link', which),
});

contextBridge.exposeInMainWorld('voidlogTelemetry', {
  get: () => ipcRenderer.invoke('telemetry-page:get'),
  kit: () => ipcRenderer.invoke('telemetry-page:kit'),
  lastWorn: () => ipcRenderer.invoke('telemetry-page:last-worn'),
  /** `mine`: the classes are on your own figure (false: somebody else's, built after your own). */
  gear: (classes: string[], body?: string, mine?: boolean) => ipcRenderer.invoke('telemetry-page:gear', classes, body, mine),
  /** Your male/female choice (null: never chose). */
  body: () => ipcRenderer.invoke('telemetry-page:body'),
  chooseBody: (body: 'm' | 'f') => ipcRenderer.invoke('telemetry-page:body-choose', body),
  oldBody: (body: 'm' | 'f') => ipcRenderer.invoke('telemetry-page:body-old', body),
  onBody: (cb: (body: 'm' | 'f' | null) => void) => {
    const l = (_e: IpcRendererEvent, body: 'm' | 'f' | null) => cb(body);
    ipcRenderer.on('telemetry-page:body-changed', l);
    return () => ipcRenderer.removeListener('telemetry-page:body-changed', l);
  },
  /** Development only (gear-build.ts): these classes have a model now. Never sent otherwise. */
  onGearBuilt: (cb: (classes: string[]) => void) => {
    const l = (_e: IpcRendererEvent, classes: string[]) => cb(classes);
    ipcRenderer.on('telemetry-page:gear-built', l);
    return () => ipcRenderer.removeListener('telemetry-page:gear-built', l);
  },
  onGearPending: (cb: (classes: string[]) => void) => {
    const l = (_e: unknown, classes: string[]) => cb(classes);
    ipcRenderer.on('telemetry-page:gear-pending', l);
    return () => ipcRenderer.removeListener('telemetry-page:gear-pending', l);
  },
  onGearWaiting: (cb: (why: string | null) => void) => {
    const l = (_e: unknown, why: string | null) => cb(why);
    ipcRenderer.on('telemetry-page:gear-waiting', l);
    return () => ipcRenderer.removeListener('telemetry-page:gear-waiting', l);
  },
  gearFile: (name: string, again?: boolean) => ipcRenderer.invoke('telemetry-page:gear-file', name, again),
  /** The "Figure colours" setting, and hearing of its change. */
  figureColours: () => ipcRenderer.invoke('telemetry-page:figure-colours'),
  onFigureColours: (cb: (c: 'voidlog' | 'real') => void) => {
    const l = (_e: IpcRendererEvent, c: 'voidlog' | 'real') => cb(c);
    ipcRenderer.on('telemetry-page:figure-colours-changed', l);
    return () => ipcRenderer.removeListener('telemetry-page:figure-colours-changed', l);
  },
  /** Which of these classes have a page on the website, and opening one in the main window. */
  wikiPaths: (classes: string[]) => ipcRenderer.invoke('telemetry-page:wiki-paths', classes),
  openWiki: (page: string) => ipcRenderer.invoke('telemetry-page:wiki-open', page),
  sitePage: (page: string) => ipcRenderer.invoke('telemetry-page:site-open', page),
  /** The party as this PC's Game.log says it (null: the game is not running), and "Not you?". */
  ownParty: () => ipcRenderer.invoke('telemetry-page:own-party'),
  accountHandle: () => ipcRenderer.invoke('telemetry-page:account-handle'),
  accountId: () => ipcRenderer.invoke('telemetry-page:account-id'),
  notMe: (name: string) => ipcRenderer.invoke('telemetry-page:party-not-me', String(name)),
  onKit: (cb: (k: unknown) => void) => {
    const l = (_e: IpcRendererEvent, k: unknown) => cb(k);
    ipcRenderer.on('telemetry-page:kit-changed', l);
    return () => ipcRenderer.removeListener('telemetry-page:kit-changed', l);
  },
  /** visible=false pauses the updates; they resume with a full one. */
  subscribe: (visible: boolean) => ipcRenderer.send('telemetry-page:subscribe', visible === true),
  unsubscribe: () => ipcRenderer.send('telemetry-page:unsubscribe'),
  onFrame: (cb: (f: unknown) => void) => {
    const l = (_e: IpcRendererEvent, f: unknown) => {
      // had: the next one may be sent (page-feed.ts)
      ipcRenderer.send('telemetry-page:frame-seen');
      cb(f);
    };
    ipcRenderer.on('telemetry-page:frame', l);
    return () => ipcRenderer.removeListener('telemetry-page:frame', l);
  },
  /** Open the page in the main window: yours (null) or a player's. */
  open: (person: unknown) => ipcRenderer.invoke('telemetry-page:open', person ?? null),
  /** Show a place of your own telemetry on the map. */
  openPlace: (id: string) => ipcRenderer.invoke('telemetry-page:place', id),
  /** Was this payment ship services? (Timeline) */
  answerService: (id: string, answer: 'yes' | 'no' | null) => ipcRenderer.invoke('telemetry-page:service-answer', String(id), answer),
  takePending: () => ipcRenderer.invoke('telemetry-page:take-pending'),
  onShow: (cb: (person: unknown) => void) => {
    const l = (_e: IpcRendererEvent, p: unknown) => cb(p);
    ipcRenderer.on('telemetry-page:show', l);
    return () => ipcRenderer.removeListener('telemetry-page:show', l);
  },
  live: () => ipcRenderer.invoke('telemetry-page:live'),
  onLive: (cb: (live: boolean) => void) => {
    const l = (_e: IpcRendererEvent, live: boolean) => cb(live);
    ipcRenderer.on('telemetry-page:live-changed', l);
    return () => ipcRenderer.removeListener('telemetry-page:live-changed', l);
  },
  people: () => ipcRenderer.invoke('telemetry-page:people'),
  watch: (person: unknown, resting?: boolean) => ipcRenderer.invoke('telemetry-page:watch', person, resting === true),
  onPerson: (cb: (f: unknown) => void) => {
    const l = (_e: IpcRendererEvent, f: unknown) => cb(f);
    ipcRenderer.on('telemetry-page:person', l);
    return () => ipcRenderer.removeListener('telemetry-page:person', l);
  },
  /** Org / Party view: shown (which, and which org) or hidden (null). Asked for only while shown. */
  /** The ship you left, live while a friend is in it: asked only while the page shows that ship. */
  lastShipLive: (on: boolean) => ipcRenderer.send('telemetry-page:lastship', on === true),
  onLastShipLive: (cb: (s: import('../shared/telemetry/last-ship').LiveShip | null) => void) => {
    const l = (_e: IpcRendererEvent, s: import('../shared/telemetry/last-ship').LiveShip | null) => cb(s);
    ipcRenderer.on('telemetry-page:lastship', l);
    return () => ipcRenderer.removeListener('telemetry-page:lastship', l);
  },
  /** Who shares your ship; asked only while the page shows the ship or the crew. */
  crew: (on: boolean) => ipcRenderer.send('telemetry-page:crew', on === true),
  onCrew: (cb: (c: import('../shared/telemetry/crew').CrewMate[]) => void) => {
    const l = (_e: IpcRendererEvent, c: import('../shared/telemetry/crew').CrewMate[]) => cb(c);
    ipcRenderer.on('telemetry-page:crew', l);
    return () => ipcRenderer.removeListener('telemetry-page:crew', l);
  },
  roster: (kind: 'org' | 'party' | null, tag: string) => ipcRenderer.send('telemetry-page:roster', kind, String(tag ?? '')),
  onRoster: (cb: (r: unknown) => void) => {
    const l = (_e: IpcRendererEvent, r: unknown) => cb(r);
    ipcRenderer.on('telemetry-page:roster', l);
    return () => ipcRenderer.removeListener('telemetry-page:roster', l);
  },
  /** Body cams widget: shown / hidden (stills are only fetched while shown). */
  cams: (visible: boolean) => ipcRenderer.send('telemetry-page:cams', visible === true),
  onCams: (cb: (w: unknown) => void) => {
    const l = (_e: IpcRendererEvent, w: unknown) => cb(w);
    ipcRenderer.on('telemetry-page:cams', l);
    return () => ipcRenderer.removeListener('telemetry-page:cams', l);
  },
  onCamLive: (cb: (l: unknown) => void) => {
    const l = (_e: IpcRendererEvent, v: unknown) => cb(v);
    ipcRenderer.on('telemetry-page:cam-live', l);
    return () => ipcRenderer.removeListener('telemetry-page:cam-live', l);
  },
  camWatch: (userId: string) => ipcRenderer.invoke('telemetry-page:cam-watch', String(userId)),
  camUnwatch: () => ipcRenderer.invoke('telemetry-page:cam-unwatch'),
  /** The body cam wall's way to the server (electron/modules/telemetry/page-wall-bridge.ts). */
  wall: {
    open: () => ipcRenderer.invoke('telemetry-page:wall-open'),
    close: () => void ipcRenderer.invoke('telemetry-page:wall-close'),
    get: (path: string) => ipcRenderer.invoke('telemetry-page:wall-get', String(path)),
    bytes: (path: string) => ipcRenderer.invoke('telemetry-page:wall-bytes', String(path)),
    emit: (event: string, payload: unknown) => ipcRenderer.invoke('telemetry-page:wall-emit', String(event), payload),
    self: () => ipcRenderer.invoke('telemetry-page:wall-self'),
    onEvent: (cb: (event: string, data: unknown) => void) => {
      // board updates come several to a message (wall-bundle.ts); the page gets them one by one, in order
      const l = (_e: IpcRendererEvent, event: string, data: unknown) => {
        if (event !== 'bundle') return cb(event, data);
        for (const [ev, d] of data as Array<[string, unknown]>) cb(ev, d);
      };
      ipcRenderer.on('telemetry-page:wall-event', l);
      return () => ipcRenderer.removeListener('telemetry-page:wall-event', l);
    },
  },
  popout: (tab?: string, person?: unknown) => ipcRenderer.invoke('telemetry-page:popout', tab, person),
  popoutState: () => ipcRenderer.invoke('telemetry-page:popout-state'),
  setOnTop: (on: boolean) => ipcRenderer.invoke('telemetry-page:on-top', on === true),
  onPopoutChanged: (cb: (open: boolean) => void) => {
    const l = (_e: IpcRendererEvent, open: boolean) => cb(open);
    ipcRenderer.on('telemetry-page:popout-changed', l);
    return () => ipcRenderer.removeListener('telemetry-page:popout-changed', l);
  },
});
