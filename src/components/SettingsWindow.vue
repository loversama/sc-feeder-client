<script setup lang="ts">
/**
 * The Settings window: its own title bar (with search), a sidebar of categories and one scrolling page per
 * category built from SettingsCard and SettingRow. Esc closes it.
 */
import WindowPlacesSetting from './WindowPlacesSetting.vue';
import { ref, onMounted, onUnmounted, computed, nextTick, watch } from 'vue';
import { ElNotification } from 'element-plus';
import DebugActions from './DebugActions.vue';
import SoundPreferences from './SoundPreferences.vue';
import TelemetrySettings from './TelemetrySettings.vue';
import DisplaySettings from './settings/DisplaySettings.vue';
import BodycamSettings from './BodycamSettings.vue';
import SharingSettings from './SharingSettings.vue';
import GameChannels from './GameChannels.vue';
import UpdateCheck from './UpdateCheck.vue';
import ReleaseNotes from './ReleaseNotes.vue';
import AboutLegal from './AboutLegal.vue';
import '../window-bar.css';
import SettingsCard from './settings/SettingsCard.vue';
import AppearanceSettings from './settings/AppearanceSettings.vue';
import Local3dSettings from './settings/Local3dSettings.vue';
import SettingRow from './settings/SettingRow.vue';
import { CATEGORIES, SEARCH_INDEX, searchSettings, type CategoryId, type SearchItem } from './settings/settings-index';
import { useUserState } from '../composables/useUserState';
import type { SoundPreferences as SoundPreferencesType } from '../../shared/types';

// State for the active category
const activeCategory = ref<CategoryId>('general');
const active = computed(() => CATEGORIES.find((c) => c.id === activeCategory.value) ?? CATEGORIES[0]);
/** Another window asked to open a category, optionally at one card or with one column of the Sharing grid highlighted. */
const highlight = ref<string>('');
const onShow = (_e: unknown, a: { category?: unknown; highlight?: unknown; anchor?: unknown }) => {
  const card = SEARCH_INDEX.find((i) => i.category === a?.category && i.anchor === a?.anchor);
  if (card) return void goTo(card);
  if (typeof a?.category === 'string' && CATEGORIES.some((c) => c.id === a.category)) activeCategory.value = a.category as CategoryId;
  highlight.value = typeof a?.highlight === 'string' ? a.highlight : '';
};
(window as any).ipcRenderer?.on('settings:show', onShow);
onUnmounted(() => (window as any).ipcRenderer?.off?.('settings:show', onShow));

// State for debug tabs
const activeDebugTab = ref<string>('state');

// Sidebar categories
const categories = CATEGORIES;
// The app's public files sit next to settings.html (dist/ when installed, the dev server root in development).
const logoUrl = new URL('voidlog-icon-colour.png', document.baseURI).href;

// The page scrolls inside .s-main only; a new category starts at the top.
const mainEl = ref<HTMLElement | null>(null);
watch(activeCategory, () => mainEl.value?.scrollTo({ top: 0 }));

// --- Search over every card (see settings-index.ts) ---
const query = ref('');
const searchEl = ref<HTMLInputElement | null>(null);
const results = computed(() => searchSettings(query.value));
const picked = ref(0);
watch(query, () => (picked.value = 0));
const categoryName = (id: CategoryId) => CATEGORIES.find((c) => c.id === id)?.name ?? '';
async function goTo(item: SearchItem | undefined) {
  if (!item) return;
  query.value = '';
  searchEl.value?.blur();
  if (item.category === 'debug' && item.anchor === 'debug-actions') activeDebugTab.value = 'actions';
  else if (item.category === 'debug') activeDebugTab.value = 'state';
  activeCategory.value = item.category;
  // Cards that load their data first appear a moment later.
  for (let i = 0; i < 40; i++) {
    await nextTick();
    const card = document.querySelector<HTMLElement>(`[data-anchor="${item.anchor}"]`);
    if (card) {
      card.scrollIntoView({ block: 'start' });
      card.classList.remove('is-flash');
      void card.offsetWidth;
      card.classList.add('is-flash');
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}
function onSearchKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') { picked.value = Math.min(picked.value + 1, results.value.length - 1); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { picked.value = Math.max(picked.value - 1, 0); e.preventDefault(); }
  else if (e.key === 'Enter') goTo(results.value[picked.value]);
}

// --- Keys: Esc closes the window (after closing whatever is open), Ctrl+F searches ---
const popupOpen = () =>
  [...document.querySelectorAll<HTMLElement>('.el-select__popper, .el-picker__popper, .el-overlay, .el-message-box__wrapper')].some((p) => {
    if (/-leave-active\b/.test(p.className)) return false; // already closing
    const s = getComputedStyle(p);
    return s.display !== 'none' && s.visibility !== 'hidden' && p.getBoundingClientRect().width > 0;
  });
function onKey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    searchEl.value?.focus();
    searchEl.value?.select();
    return;
  }
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (popupOpen()) return; // the dropdown or dialog closes itself
  if (query.value) { query.value = ''; return; }
  const el = document.activeElement as HTMLElement | null;
  if (el && el !== document.body && el.matches('input, textarea')) { el.blur(); return; }
  window.close();
}
// Capture phase: see an open dropdown before it closes itself on the same key.
onMounted(() => window.addEventListener('keydown', onKey, true));
onUnmounted(() => window.removeEventListener('keydown', onKey, true));

// Existing state variables
const currentPath = ref<string>('Loading...');
const lastLoggedInUser = ref<string>('None');
const showNotifications = ref<boolean>(true);
const playSoundEffects = ref<boolean>(true);
const offlineMode = ref<boolean>(false);
const csvLogPath = ref<string>('');
const fetchProfileData = ref<boolean>(true);
const feedShipPictures = ref<boolean>(true);
const launchOnStartup = ref<boolean>(true);
const version = ref<string>('Loading...');

// Theme and Language State
const languageSelection = ref<string>('en');

// Log Backup Scanner State
const backupInfo = ref<{ available: boolean; fileCount: number; newFileCount: number; backupsPath: string }>({
  available: false, fileCount: 0, newFileCount: 0, backupsPath: ''
});
const backupScanProgress = ref<{
  status: 'idle' | 'discovering' | 'scanning' | 'complete' | 'error';
  currentFile: string;
  currentFileIndex: number;
  totalFiles: number;
  bytesProcessed: number;
  totalBytes: number;
  newFiles: number;
  skippedFiles: number;
  errorMessage?: string;
}>({
  status: 'idle', currentFile: '', currentFileIndex: 0, totalFiles: 0,
  bytesProcessed: 0, totalBytes: 0, newFiles: 0, skippedFiles: 0
});
let cleanupBackupListener: (() => void) | null = null;

// User state - use global state instead of duplicate local state
const { state: userState, updateAuthStatus } = useUserState();

// Entity display cache for location names
const entityDisplayCache = new Map<string, string>();

// Function to get entity display name (resolves location IDs to friendly names)
const getEntityDisplayName = async (entityId: string | undefined): Promise<string> => {
  if (!entityId || entityId === 'Unknown' || entityId === 'Loading...') {
    return entityId || 'Unknown';
  }
  
  // Check cache first
  if (entityDisplayCache.has(entityId)) {
    return entityDisplayCache.get(entityId)!;
  }
  
  try {
    // Use the resolveEntity API to get friendly name
    if (window.logMonitorApi?.resolveEntity) {
      const resolved = await window.logMonitorApi.resolveEntity(entityId);
      const displayName = resolved?.displayName || entityId;
      entityDisplayCache.set(entityId, displayName);
      return displayName;
    }
  } catch (error) {
    console.warn('Failed to resolve entity:', entityId, error);
  }
  
  // Fallback to basic cleanup
  const fallbackName = entityId.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
  entityDisplayCache.set(entityId, fallbackName);
  return fallbackName;
};

// Location state management
const locationState = ref({
  currentLocation: 'Unknown',
  locationHistory: [] as Array<{timestamp: string, location: string, source: string}>,
  historyCount: 0
});

// Reactive display names for locations
const currentLocationDisplayName = ref<string>('Unknown');
const locationHistoryDisplayNames = ref<Map<string, string>>(new Map());

// Location methods
/** `quiet`: the read-out filling in when Settings opens is not news, so no toast then. */
const refreshLocationState = async (quiet = false) => {
  try {
    if (window.logMonitorApi?.getLocationState) {
      const state = await window.logMonitorApi.getLocationState();
      locationState.value = state;
      
      // Resolve display names for current location
      currentLocationDisplayName.value = await getEntityDisplayName(state.currentLocation);
      
      // Resolve display names for location history
      const newDisplayNames = new Map<string, string>();
      for (const entry of state.locationHistory) {
        if (!locationHistoryDisplayNames.value.has(entry.location)) {
          const displayName = await getEntityDisplayName(entry.location);
          newDisplayNames.set(entry.location, displayName);
        }
      }
      // Merge existing with new display names
      locationHistoryDisplayNames.value = new Map([
        ...locationHistoryDisplayNames.value,
        ...newDisplayNames
      ]);
      
      if (!quiet) setStatus('Location state refreshed successfully.');
    } else {
      setStatus('Location API not available.');
    }
  } catch (error) {
    console.error('Failed to refresh location state:', error);
    setStatus('Error refreshing location state.');
  }
};

const clearLocationHistory = async () => {
  try {
    if (window.logMonitorApi?.clearZoneHistory) {
      const result = await window.logMonitorApi.clearZoneHistory();
      if (result.success) {
        // Clear cached display names
        locationHistoryDisplayNames.value.clear();
        // Refresh to show empty history
        await refreshLocationState();
        setStatus('Location history cleared successfully.');
      } else {
        setStatus(`Error clearing location history: ${result.error || 'Unknown error'}`);
      }
    } else {
      setStatus('Clear history API not available.');
    }
  } catch (error) {
    console.error('Failed to clear location history:', error);
    setStatus('Error clearing location history.');
  }
};

const formatTimestamp = (timestamp: string): string => {
  try {
    const date = new Date(timestamp);
    return date.toLocaleTimeString();
  } catch {
    return timestamp;
  }
};

// Sidebar icons (24x24 stroke paths)
const ICONS: Record<string, string> = {
  settings: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z',
  crosshairs: 'M19 12a7 7 0 11-14 0 7 7 0 0114 0z M12 2v5 M12 17v5 M2 12h5 M17 12h5',
  bell: 'M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9',
  database: 'M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4',
  pulse: 'M3 12h4l3-8 4 16 3-8h4',
  share: 'M18 8a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zM18 22a3 3 0 100-6 3 3 0 000 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  user: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
  bug: 'M9 7V6a3 3 0 016 0v1 M7 9h10v5a5 5 0 01-10 0V9z M12 10v9 M3 13h4 M17 13h4 M4 7l3 2 M20 7l-3 2 M4 20l3-3 M20 20l-3-3',
  info: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
};
const getIcon = (name: string) => ICONS[name] ?? ICONS.settings;

// Fetch the current log path
const updateLogPath = async () => {
  try {
    if (window.logMonitorApi?.getLogPath) {
        currentPath.value = await window.logMonitorApi.getLogPath();
    } else {
        throw new Error('logMonitorApi.getLogPath not available');
    }
  } catch (error) {
    console.error('Failed to get log path:', error)
    setStatus('Error: Could not fetch log path.')
  }
}

// Function to handle directory selection for Game.log
const handleSelectLogDirectory = async () => {
  setStatus('Opening directory selection...');
  if (!window.logMonitorApi?.selectLogDirectory) {
      setStatus('Error: Cannot open directory dialog.');
      return;
  }
  try {
    const selectedPath = await window.logMonitorApi.selectLogDirectory()
    if (selectedPath) {
      currentPath.value = selectedPath
      setStatus(`Log Directory updated.`);
    } else {
      setStatus('Selection cancelled.');
    }
  } catch (error) {
    console.error('Error selecting log directory:', error)
    setStatus('Error opening directory dialog.');
  }
}

// Load settings on component mount
onMounted(async () => {
  updateLogPath()

  // Load the last logged in user
  try {
    if (window.logMonitorApi?.getLastLoggedInUser) {
        const user = await window.logMonitorApi.getLastLoggedInUser();
        if (user) {
            lastLoggedInUser.value = user;
        }
    }
  } catch (error) {
    console.error('Failed to get last logged in user:', error)
  }

  // Load notification preferences
  try {
    if (window.logMonitorApi?.getNotificationSettings) {
        showNotifications.value = await window.logMonitorApi.getNotificationSettings();
    }
  } catch (error) {
    console.error('Failed to get notification settings:', error)
  }

  feedShipPictures.value = (await window.logMonitorApi?.getFeedShipPictures?.().catch(() => true)) !== false;

  // Load profile data settings
  try {
     if (window.logMonitorApi?.getFetchProfileData) {
        fetchProfileData.value = await window.logMonitorApi.getFetchProfileData();
        console.log('Loaded fetch profile data setting:', fetchProfileData.value);
     } else { fetchProfileData.value = true; }
  } catch (error) {
    console.error('Failed to get profile data settings:', error)
    fetchProfileData.value = true
  }

  // Load sound effects settings
  try {
    if (window.logMonitorApi?.getSoundEffects) {
        playSoundEffects.value = await window.logMonitorApi.getSoundEffects();
        console.log('Loaded sound effects setting:', playSoundEffects.value);
    } else { playSoundEffects.value = true; }
  } catch (error) {
    console.error('Failed to get sound effects settings:', error)
    playSoundEffects.value = true
  }

  // Load API Settings
  try {
    if (window.logMonitorApi?.getApiSettings) {
        const apiSettings = await window.logMonitorApi.getApiSettings();
        offlineMode.value = apiSettings.offlineMode;
    }
  } catch (error) {
    console.error('Failed to get API settings:', error)
    setStatus('Error loading API settings.');
  }

  // Load CSV Log Path
  try {
    if (window.logMonitorApi?.getCsvLogPath) {
        csvLogPath.value = await window.logMonitorApi.getCsvLogPath();
    }
  } catch (error) {
    console.error('Failed to get CSV log path:', error)
    setStatus('Error loading CSV log path.');
  }

  // Update auth status when component mounts
  await updateAuthStatus();

  // Load launch on startup setting
  try {
    if (window.logMonitorApi?.getLaunchOnStartup) {
      launchOnStartup.value = await window.logMonitorApi.getLaunchOnStartup();
    } else {
      launchOnStartup.value = true;
    }
  } catch (error) {
    console.error('Failed to get launch on startup setting:', error);
    launchOnStartup.value = true;
  }

  // Load application version
  try {
    if (window.logMonitorApi?.getAppVersion) {
        version.value = await window.logMonitorApi.getAppVersion();
    }
  } catch (error) {
    console.error('Failed to get app version:', error);
    version.value = 'Error loading version';
  }

  // Load initial location state
  await refreshLocationState(true);

  // Load backup scan info and listen for progress
  await refreshBackupInfo();
  try {
    const status = await window.logMonitorApi.getBackupScanStatus();
    if (status) backupScanProgress.value = status;
  } catch {}
  if (window.logMonitorApi?.onBackupScanProgress) {
    cleanupBackupListener = window.logMonitorApi.onBackupScanProgress((_event: any, progress: any) => {
      backupScanProgress.value = progress;
      if (progress.status === 'complete') {
        refreshBackupInfo();
      }
    });
  }
});

onUnmounted(() => {
  if (cleanupBackupListener) {
    cleanupBackupListener();
    cleanupBackupListener = null;
  }
});

// Account Methods - redirect to main app for authentication
const handleLoginRedirect = async () => {
  try {
    setStatus('Opening login window...');
    await window.logMonitorApi.authShowLogin();
    setStatus('Login window opened. Please complete authentication in the popup.');
  } catch (error) {
    console.error('Failed to open login window:', error);
    setStatus('Error opening login window. Please try using the main application window.');
  }
};

const handleLogout = async () => {
     if (!window.logMonitorApi?.authLogout) {
        setStatus('Logout error: API bridge missing.');
        return;
     }
     try {
        setStatus('Logging out...');
        const success = await window.logMonitorApi.authLogout();
        if (success) {
           await updateAuthStatus();
           setStatus('Logged out successfully.');
        } else {
           setStatus('Logout failed.');
        }
     } catch (err: any) {
         console.error('Logout IPC error:', err);
         setStatus('Logout error.');
     }
};

// Toggle notifications setting
const toggleNotifications = async () => {
  if (!window.logMonitorApi?.setNotificationSettings) return;
  try {
    showNotifications.value = await window.logMonitorApi.setNotificationSettings(!showNotifications.value)
    setStatus(`Notifications ${showNotifications.value ? 'enabled' : 'disabled'}`)
  } catch (error) {
    console.error('Failed to update notification settings:', error)
    setStatus('Error updating notification settings')
  }
}

// Save API Settings
const saveApiSettings = async () => {
  if (!window.logMonitorApi?.setApiSettings) return;
  try {
    const success = await window.logMonitorApi.setApiSettings({
      offlineMode: offlineMode.value
    })
    setStatus(success ? 'API settings saved.' : 'Failed to save API settings.')
  } catch (error) {
    console.error('Error saving API settings:', error)
    setStatus('Error saving API settings.')
  }
}

// Save CSV Log Path
const saveCsvPath = async () => {
  if (!window.logMonitorApi?.setCsvLogPath) return;
  try {
    const success = await window.logMonitorApi.setCsvLogPath(csvLogPath.value)
    setStatus(success ? 'CSV log path saved.' : 'Failed to save CSV path.')
  } catch (error) {
    console.error('Error saving CSV log path:', error)
    setStatus('Error saving CSV log path.')
  }
}

// Toggle fetch profile data setting
const toggleFeedShipPictures = async (on: string | number | boolean) => {
  try {
    feedShipPictures.value = await window.logMonitorApi.setFeedShipPictures(!!on);
    setStatus(feedShipPictures.value ? 'Ship pictures shown' : 'Ship pictures hidden');
  } catch {
    setStatus('Failed to update ship pictures');
  }
};

const toggleFetchProfileData = async () => {
  if (!window.logMonitorApi?.setFetchProfileData) return;
  try {
    fetchProfileData.value = !fetchProfileData.value;
    const success = await window.logMonitorApi.setFetchProfileData(fetchProfileData.value);
    setStatus(success ? `Profile data fetching ${fetchProfileData.value ? 'enabled' : 'disabled'}` : 'Failed to update profile data setting');
  } catch (error) {
    console.error('Failed to update profile data setting:', error);
    setStatus('Error updating profile data setting');
  }
}

// Toggle sound effects setting
const toggleSoundEffects = async () => {
  if (!window.logMonitorApi?.setSoundEffects) return;
  try {
    playSoundEffects.value = !playSoundEffects.value;
    const success = await window.logMonitorApi.setSoundEffects(playSoundEffects.value);
    setStatus(success ? `Sound effects ${playSoundEffects.value ? 'enabled' : 'disabled'}` : 'Failed to update sound effects setting');
  } catch (error) {
    console.error('Failed to update sound effects setting:', error);
    setStatus('Error updating sound effects setting');
  }
}

// Handle sound preferences update from the SoundPreferences component
const handleSoundPreferencesUpdate = (preferences: SoundPreferencesType) => {
  // The preferences are already saved by the component
  // This is just for any additional handling we might need
  playSoundEffects.value = preferences.enabled;
  setStatus('Sound preferences updated');
}

// --- Log Backup Scanner Methods ---
const refreshBackupInfo = async () => {
  try {
    if (window.logMonitorApi?.checkLogBackupsAvailable) {
      backupInfo.value = await window.logMonitorApi.checkLogBackupsAvailable();
    }
  } catch (error) {
    console.error('Failed to check log backups:', error);
  }
};

const startBackupScan = async () => {
  if (backupScanProgress.value.status === 'scanning' || backupScanProgress.value.status === 'discovering') return;
  try {
    const result = await window.logMonitorApi.scanLogBackups();
    if (!result.success) {
      setStatus(result.reason || 'Failed to start scan');
    }
  } catch (error) {
    console.error('Failed to start backup scan:', error);
    setStatus('Error starting backup scan');
  }
};

const clearBackupRecords = async () => {
  try {
    await window.logMonitorApi.clearBackupScanRecords();
    await refreshBackupInfo();
    setStatus('Backup scan records cleared. Files will be re-scanned on next scan.');
  } catch (error) {
    console.error('Failed to clear backup records:', error);
    setStatus('Error clearing backup records');
  }
};

const backupProgressPercent = computed(() => {
  if (backupScanProgress.value.totalBytes === 0) return 0;
  return Math.round((backupScanProgress.value.bytesProcessed / backupScanProgress.value.totalBytes) * 100);
});

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

// Feedback after an action: a toast in the corner (the page itself does not move).
const setStatus = (msg: string, duration = 3000) => {
  ElNotification({
    title: 'Status',
    message: msg,
    type: 'info',
    duration: duration,
    position: 'bottom-right',
    customClass: 's-toast',
  });
};

// Toggle launch on startup setting
const toggleLaunchOnStartup = async () => {
  if (!window.logMonitorApi?.setLaunchOnStartup) return;
  try {
    const result = await window.logMonitorApi.setLaunchOnStartup(launchOnStartup.value);

    if (result.success) {
      // Update the switch to match the actual enabled state
      launchOnStartup.value = result.enabled;
      setStatus(`Launch on startup ${result.enabled ? 'enabled' : 'disabled'}`);

      // Show warnings if any
      if (result.warnings && result.warnings.length > 0) {
        result.warnings.forEach((warning: string) => {
          console.warn('Startup warning:', warning);
        });
      }
    } else {
      // Operation failed - revert the switch
      launchOnStartup.value = !launchOnStartup.value;
      const errorMsg = result.errors?.join(', ') || 'Unknown error';
      setStatus(`Failed to update launch on startup: ${errorMsg}`);
      console.error('Launch on startup update failed:', result.errors);
    }
  } catch (error) {
    // Exception occurred - revert the switch
    launchOnStartup.value = !launchOnStartup.value;
    console.error('Failed to update launch on startup setting:', error);
    setStatus('Error updating launch on startup setting');
  }
};
</script>

<template>
  <div class="s-app">
    <!-- Title bar: the window is dragged by it; the window buttons sit on its right (custom-electron-titlebar). -->
    <header class="s-bar">
      <i class="window-drag" aria-hidden="true" />
      <div class="s-brand"><img :src="logoUrl" alt="" /><span>Settings</span></div>
      <div class="s-find" role="search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" /></svg>
        <input
          ref="searchEl"
          v-model="query"
          type="search"
          placeholder="Search settings"
          aria-label="Search settings"
          data-test="settings-search"
          spellcheck="false"
          @keydown="onSearchKey"
        />
        <ul v-if="query" class="s-results" role="listbox" data-test="settings-results">
          <li v-for="(r, i) in results" :key="r.anchor" role="option" :aria-selected="i === picked" :class="{ on: i === picked }" @mousedown.prevent="goTo(r)" @mouseenter="picked = i">
            <span>{{ r.title }}</span><small>{{ categoryName(r.category) }}</small>
          </li>
          <li v-if="!results.length" class="none">Nothing matches "{{ query }}"</li>
        </ul>
      </div>
    </header>

    <div class="s-body">
      <!-- Sidebar: icons only in a narrow window -->
      <nav class="s-nav" aria-label="Settings categories">
        <template v-for="(category, i) in categories" :key="category.id">
          <h3 v-if="i === 0 || categories[i - 1].group !== category.group" class="s-label s-nav__group">{{ category.group }}</h3>
          <button
            type="button"
            class="s-nav__item"
            :class="{ on: activeCategory === category.id }"
            :aria-current="activeCategory === category.id ? 'page' : undefined"
            :title="category.name"
            :data-test="`cat-${category.id}`"
            @click="activeCategory = category.id"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="getIcon(category.icon)" /></svg>
            <span>{{ category.name }}</span>
          </button>
        </template>
      </nav>

      <main ref="mainEl" class="s-main">
        <header class="s-page-head">
          <span class="s-label">Settings · {{ active.group }}</span>
          <h2>{{ active.name }}</h2>
          <p>{{ active.description }}</p>
        </header>

        <div class="s-page">
          <!-- General -->
          <template v-if="activeCategory === 'general'">
            <SettingsCard title="Star Citizen folder" anchor="game-folder">
              <GameChannels @single-file="handleSelectLogDirectory" />
            </SettingsCard>

            <AppearanceSettings />

            <Local3dSettings />

            <SettingsCard anchor="startup">
              <SettingRow label="Launch on startup" help="Start VOIDLOG when you sign in to your computer, minimised to the tray.">
                <el-switch v-model="launchOnStartup" aria-label="Launch on startup" @change="toggleLaunchOnStartup" />
              </SettingRow>
              <SettingRow label="Last signed-in user" data-anchor="last-user">
                <span class="s-mono">{{ lastLoggedInUser || 'None detected' }}</span>
              </SettingRow>
            </SettingsCard>

            <WindowPlacesSetting />
          </template>

          <!-- Kill Feed -->
          <template v-if="activeCategory === 'killfeed'">
            <SettingsCard anchor="ship-pictures">
              <SettingRow label="Ship pictures" help="Shows the ship on your own kills, crashes and losses.">
                <el-switch :model-value="feedShipPictures" aria-label="Ship pictures" @change="toggleFeedShipPictures" />
              </SettingRow>
            </SettingsCard>
            <SettingsCard anchor="profile-data">
              <SettingRow label="Fetch profile data" help="Looks up a player's enlistment date and organisation on the RSI website. Needs an internet connection.">
                <el-switch :model-value="fetchProfileData" aria-label="Fetch profile data" @change="toggleFetchProfileData" />
              </SettingRow>
            </SettingsCard>
            <SoundPreferences v-model="playSoundEffects" @preferences-updated="handleSoundPreferencesUpdate" />
          </template>

          <!-- Notifications -->
          <template v-if="activeCategory === 'notifications'">
            <SettingsCard anchor="kill-notifications">
              <SettingRow label="Show kill notifications" help="Windows notifications for kills and deaths involving your character.">
                <el-switch :model-value="showNotifications" aria-label="Show kill notifications" @change="toggleNotifications" />
              </SettingRow>
            </SettingsCard>
          </template>

          <!-- Data & API -->
          <template v-if="activeCategory === 'data_api'">
            <SettingsCard anchor="offline">
              <SettingRow label="Offline mode" help="Nothing about you goes to VOIDLOG.GG, and nothing from this time is sent later. Website pages you open still load, and names and updates still download.">
                <el-switch v-model="offlineMode" aria-label="Offline mode" @change="saveApiSettings" />
              </SettingRow>
              <SettingRow label="CSV export path" help="Where Kill-Log.csv is written." stack data-anchor="csv">
                <div class="s-field-with-button">
                  <el-input v-model="csvLogPath" placeholder="Path for Kill-Log.csv" data-test="csv-path" />
                  <el-button type="primary" data-test="csv-save" @click="saveCsvPath">Save</el-button>
                </div>
              </SettingRow>
            </SettingsCard>

            <SettingsCard title="Historical log import" anchor="log-backups">
              <template #description>
                Imports events from older game logs in your Star Citizen <code>logbackups</code> folder. New backup files are scanned
                automatically at start-up.
              </template>

              <div v-if="!backupInfo.available" class="s-inset s-backup">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" /></svg>
                <span class="s-muted">No <code>logbackups</code> folder next to your Game.log.</span>
              </div>

              <template v-else>
                <div class="s-inset s-backup">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" /></svg>
                  <span class="s-backup__count">
                    {{ backupInfo.fileCount }} log file{{ backupInfo.fileCount !== 1 ? 's' : '' }} found
                    <b v-if="backupInfo.newFileCount > 0" class="s-accent">{{ backupInfo.newFileCount }} new</b>
                    <b v-else class="s-ok">all scanned</b>
                  </span>
                  <span class="s-actions">
                    <el-button
                      type="primary"
                      size="small"
                      :disabled="backupScanProgress.status === 'scanning' || backupScanProgress.status === 'discovering' || backupInfo.newFileCount === 0"
                      @click="startBackupScan"
                    >{{ backupInfo.newFileCount === 0 ? 'Up to date' : 'Scan now' }}</el-button>
                    <el-button
                      size="small"
                      :disabled="backupScanProgress.status === 'scanning' || backupScanProgress.status === 'discovering'"
                      title="Clear scan history to re-process all files"
                      @click="clearBackupRecords"
                    >Reset</el-button>
                  </span>
                </div>

                <div v-if="backupScanProgress.status === 'scanning' || backupScanProgress.status === 'discovering'" class="s-inset s-progress">
                  <div class="s-progress__line">
                    <span class="s-accent">{{ backupScanProgress.status === 'discovering' ? 'Discovering files…' : `Scanning file ${backupScanProgress.currentFileIndex} of ${backupScanProgress.totalFiles}` }}</span>
                    <span class="s-muted">{{ backupProgressPercent }}%</span>
                  </div>
                  <div class="s-progress__bar"><div :style="{ width: backupProgressPercent + '%' }"></div></div>
                  <div class="s-progress__line s-note">
                    <span class="s-truncate" :title="backupScanProgress.currentFile">{{ backupScanProgress.currentFile }}</span>
                    <span>{{ formatBytes(backupScanProgress.bytesProcessed) }} / {{ formatBytes(backupScanProgress.totalBytes) }}</span>
                  </div>
                </div>
                <p v-else-if="backupScanProgress.status === 'complete' && backupScanProgress.totalFiles > 0" class="s-ok">
                  Scan complete: {{ backupScanProgress.totalFiles }} file{{ backupScanProgress.totalFiles !== 1 ? 's' : '' }} ({{ formatBytes(backupScanProgress.bytesProcessed) }}).
                </p>
                <p v-else-if="backupScanProgress.status === 'error'" class="s-bad">Scan failed: {{ backupScanProgress.errorMessage || 'Unknown error' }}</p>
              </template>
            </SettingsCard>
          </template>

          <!-- Telemetry & Overlay -->
          <template v-if="activeCategory === 'telemetry'">
            <TelemetrySettings />
            <BodycamSettings />
            <DisplaySettings />
            <p class="s-page-note">Who gets your live telemetry and body-cam is set under <button type="button" class="s-link" @click="activeCategory = 'sharing'">Sharing</button>.</p>
          </template>

          <!-- Sharing -->
          <template v-if="activeCategory === 'sharing'">
            <SharingSettings :highlight="highlight" />
          </template>

          <!-- Account -->
          <template v-if="activeCategory === 'account'">
            <SettingsCard v-if="userState.isAuthLoading" anchor="account">
              <p class="s-muted s-loading"><span class="s-spinner" aria-hidden="true"></span>Loading account status…</p>
            </SettingsCard>

            <SettingsCard v-else-if="userState.isAuthenticated" title="Signed in" tone="success" anchor="account">
              <template #description>Signed in as <b class="s-strong">{{ userState.displayName || userState.username || 'Unknown' }}</b>. Every VOIDLOG window shares this sign-in.</template>
              <SettingRow label="Sign out" help="Signs out of VOIDLOG.GG in every window.">
                <el-button type="danger" @click="handleLogout">Log out</el-button>
              </SettingRow>
            </SettingsCard>

            <SettingsCard v-else title="Guest mode" tone="warning" description="You are using VOIDLOG without an account. Sign in to share with your org and see your stats on voidlog.gg." anchor="account">
              <template #action>
                <el-button type="primary" @click="handleLoginRedirect">Sign in</el-button>
              </template>
              <SettingRow label="Last known user">
                <span class="s-mono">{{ userState.lastLoggedInUser || 'None' }}</span>
              </SettingRow>
            </SettingsCard>
          </template>

          <!-- Debug -->
          <template v-if="activeCategory === 'debug'">
            <div class="s-tabs" role="tablist">
              <button type="button" role="tab" :aria-selected="activeDebugTab === 'state'" :class="{ on: activeDebugTab === 'state' }" @click="activeDebugTab = 'state'">State &amp; Location</button>
              <button type="button" role="tab" :aria-selected="activeDebugTab === 'actions'" :class="{ on: activeDebugTab === 'actions' }" @click="activeDebugTab = 'actions'">System Actions</button>
            </div>

            <template v-if="activeDebugTab === 'state'">
              <SettingsCard title="User state" anchor="debug-user">
                <dl class="s-kv s-mono">
                  <dt>Name</dt><dd>{{ userState.displayName || userState.username || 'null' }}</dd>
                  <dt>RSI handle</dt><dd>{{ userState.rsiHandle || 'null' }}</dd>
                  <dt>RSI moniker</dt><dd>{{ userState.rsiMoniker || 'null' }}</dd>
                  <dt>Authenticated</dt><dd>{{ userState.isAuthenticated }}</dd>
                  <dt>Roles</dt><dd>{{ userState.roles?.join(', ') || 'none' }}</dd>
                  <dt>Avatar URL</dt>
                  <dd>
                    {{ userState.avatar || 'null' }}
                    <img
                      v-if="userState.avatar"
                      :src="userState.avatar"
                      alt="Avatar"
                      class="s-avatar"
                      @error="(e: Event) => {
                        console.error('Settings avatar preview FAILED to load:', userState.avatar);
                        console.error('Error event:', e);
                        console.error('Image element:', e.target);
                      }"
                      @load="() => console.log('Settings avatar preview loaded successfully:', userState.avatar)"
                    />
                  </dd>
                </dl>
              </SettingsCard>

              <SettingsCard title="Location" anchor="debug-location">
                <template #action>
                  <el-button size="small" @click="refreshLocationState()">Refresh</el-button>
                  <el-button size="small" type="danger" @click="clearLocationHistory">Clear history</el-button>
                </template>
                <dl class="s-kv s-mono">
                  <dt>Current</dt><dd>{{ currentLocationDisplayName || 'Loading...' }}</dd>
                  <dt>Raw id</dt><dd>{{ locationState.currentLocation || 'Unknown' }}</dd>
                  <dt>Changes</dt><dd>{{ locationState.historyCount || 0 }}</dd>
                </dl>
                <div v-if="locationState.locationHistory?.length > 0">
                  <div class="s-row__label">Recent changes</div>
                  <ul class="s-history">
                    <li v-for="(entry, index) in locationState.locationHistory.slice(-10).reverse()" :key="index">
                      <span class="s-history__name">{{ locationHistoryDisplayNames.get(entry.location) || entry.location }}</span>
                      <span class="s-history__source">{{ entry.source }}</span>
                      <span class="s-history__time s-mono">{{ formatTimestamp(entry.timestamp) }}</span>
                      <span class="s-history__raw s-mono">{{ entry.location }}</span>
                    </li>
                  </ul>
                </div>
              </SettingsCard>
            </template>

            <DebugActions v-show="activeDebugTab === 'actions'" />
          </template>

          <!-- About -->
          <template v-if="activeCategory === 'about'">
            <UpdateCheck :version="version" />
            <ReleaseNotes :version="version" />
            <AboutLegal />
          </template>
        </div>
      </main>
    </div>
  </div>
</template>

<style>
/* One scroll area (.s-main): nothing around the page scrolls. */
.cet-container { top: 0 !important; overflow: hidden !important; }
html body #app { height: 100vh !important; overflow: hidden !important; }

/* Toasts and dropdowns are drawn outside the page. */
.el-notification.s-toast { background: var(--th-panel, #131317); border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45); }
.el-notification.s-toast .el-notification__title { color: var(--th-strong, #fff); font-size: 14px; }
.el-notification.s-toast .el-notification__content { color: var(--th-dim, #c4c4cc); }
.el-notification.s-toast .el-notification__icon { color: var(--th-acc, rgb(132, 132, 252)); }
.el-select__popper.el-popper { background: var(--th-panel, #131317); border-color: var(--th-line, rgba(255, 255, 255, 0.1)); }
.el-select-dropdown__item.is-hovering { background: var(--th-raise, #1b1b21); }
.el-select-dropdown__item.is-selected { color: var(--th-acc, rgb(132, 132, 252)); }
</style>

<style scoped>
.s-app { height: 100vh; display: flex; flex-direction: column; overflow: hidden; background: var(--th-bg, #0b0b0e); color: var(--th-text, #ececf1); font-family: Inter, 'Segoe UI', system-ui, sans-serif; }

/* Title bar, as the main window's: 142 px on the right belong to the window buttons (window-bar.css). */
.s-bar { position: relative; z-index: 20; flex: none; display: flex; align-items: center; gap: 16px; height: 56px; padding: 0 142px 0 16px; background: var(--th-panel, #131317); border-bottom: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); user-select: none; }
.s-brand { display: flex; align-items: center; gap: 10px; font-size: 14px; font-weight: 600; color: var(--th-strong, #fff); white-space: nowrap; }
.s-brand img { width: 22px; height: 22px; }
.s-find { position: relative; flex: 1; max-width: 380px; min-width: 120px; margin-left: auto; -webkit-app-region: no-drag; color: var(--th-faint, #8a8a96); }
.s-find > svg { position: absolute; left: 11px; top: 9px; width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; pointer-events: none; }
.s-find input { width: 100%; height: 34px; padding: 0 10px 0 34px; background: var(--th-raise, #1b1b21); border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; color: var(--th-strong, #fff); font: inherit; font-size: 13px; outline: none; }
.s-find input:focus { border-color: var(--th-acc, rgb(132, 132, 252)); }
.s-find input::placeholder { color: var(--th-faint, #8a8a96); }
.s-find input::-webkit-search-cancel-button { filter: invert(0.6); }
.s-results { position: absolute; top: 40px; left: 0; right: 0; margin: 0; padding: 4px; list-style: none; background: var(--th-panel, #131317); border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5); max-height: 320px; overflow-y: auto; }
.s-results li { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 7px 10px; color: var(--th-text, #ececf1); font-size: 13.5px; cursor: pointer; }
.s-results li small { flex: none; color: var(--th-dim, #a1a1ae); font-size: 12px; }
.s-results li.on { background: var(--th-raise, #1b1b21); color: var(--th-strong, #fff); box-shadow: inset 2px 0 0 var(--th-acc, rgb(132, 132, 252)); }
.s-results li.none { color: var(--th-faint, #8a8a96); cursor: default; }

.s-body { flex: 1; min-height: 0; display: flex; }

/* Sidebar, as the map's: small uppercase group labels, plain rows, the raised row with an accent edge is the one open. */
.s-label { display: block; font-size: 10.5px; line-height: 1.2; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--th-faint, #6c6c7a); }
.s-nav { flex: none; width: 232px; display: flex; flex-direction: column; padding: 4px 0 16px; overflow-y: auto; background: var(--th-panel, #131317); border-right: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); }
.s-nav__group { margin: 18px 16px 6px; color: var(--th-dim, #a1a1ae); }
.s-nav__item { position: relative; flex: none; display: flex; align-items: center; gap: 10px; min-height: 36px; padding: 0 16px; border: 0; background: transparent; color: var(--th-text, #ececf1); font: inherit; font-size: 13.5px; font-weight: 500; text-align: left; cursor: pointer; }
.s-nav__item svg { flex: none; width: 16px; height: 16px; fill: none; stroke: var(--th-dim, #a1a1ae); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.s-nav__item span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.s-nav__item:hover { background: var(--th-raise, #1b1b21); }
.s-nav__item.on { background: var(--th-raise, #1b1b21); color: var(--th-strong, #fff); font-weight: 600; box-shadow: inset 2px 0 0 var(--th-acc, rgb(132, 132, 252)); }
.s-nav__item.on svg { stroke: var(--th-acc-hi, rgb(165, 165, 255)); }
.s-nav__item:focus-visible { outline: 2px solid var(--th-acc-hi, rgb(165, 165, 255)); outline-offset: -2px; }

/* The page: the only scroll area. The category header stays at the top. */
.s-main { flex: 1; min-width: 0; overflow-y: auto; overscroll-behavior: contain; scroll-padding-top: 104px; }
.s-page-head { position: sticky; top: 0; z-index: 10; padding: 18px 32px 14px; background: var(--th-bg, #0b0b0e); border-bottom: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); }
.s-page-head h2 { margin: 4px auto 0; font-size: 24px; font-weight: 700; line-height: 1.2; color: var(--th-strong, #fff); }
.s-page-head p { margin: 6px auto 0; color: var(--th-dim, #a1a1ae); font-size: 13.5px; }
.s-page-head > *, .s-page { max-width: 860px; margin-inline: auto; }
.s-page { padding: 20px 32px 40px; }
.s-page > :deep(* + *) { margin-top: 16px; }
.s-page-note { color: var(--th-dim, #a1a1ae); font-size: 13px; }

/* Debug tabs, as the map's Places / People tabs: an accent underline on the open one. */
.s-tabs { display: flex; border-bottom: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); }
.s-tabs button { min-height: 40px; padding: 0 16px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--th-dim, #a1a1ae); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.s-tabs button:hover { color: var(--th-strong, #fff); }
.s-tabs button.on { color: var(--th-strong, #fff); border-bottom-color: var(--th-acc, rgb(132, 132, 252)); }

/* Bits used on this page */
.s-field-with-button { display: flex; gap: 8px; width: 100%; }
.s-field-with-button .el-input { flex: 1; min-width: 0; }
.s-backup { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.s-backup > svg { flex: none; width: 18px; height: 18px; fill: none; stroke: var(--th-acc, rgb(132, 132, 252)); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.s-backup__count { flex: 1; min-width: 140px; }
.s-backup__count b { margin-left: 6px; font-size: 12px; font-weight: 600; }
.s-accent { color: var(--th-acc, rgb(132, 132, 252)); }
.s-strong { color: var(--th-strong, #fff); }
.s-progress { display: flex; flex-direction: column; gap: 8px; }
.s-progress__line { display: flex; justify-content: space-between; gap: 12px; }
.s-progress__bar { height: 6px; border-radius: 3px; background: var(--th-raise, #1b1b21); overflow: hidden; }
.s-progress__bar > div { height: 100%; background: var(--th-acc, rgb(99, 99, 247)); transition: width 0.3s ease-out; }
.s-truncate { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.s-loading { display: flex; align-items: center; gap: 10px; margin: 0; }
.s-spinner { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--th-line, #3f3f46); border-top-color: var(--th-acc, rgb(132, 132, 252)); animation: s-spin 0.8s linear infinite; }
@keyframes s-spin { to { transform: rotate(360deg); } }
.s-avatar { display: block; width: 48px; height: 48px; margin-top: 8px; border-radius: 6px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); }
.s-history { margin: 8px 0 0; padding: 0; list-style: none; max-height: 260px; overflow-y: auto; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; background: var(--th-panel, #0f0f13); }
.s-history li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 8px 12px; }
.s-history li + li { border-top: 1px solid var(--th-line-soft, rgba(255, 255, 255, 0.06)); }
.s-history__name { color: var(--th-strong, #fff); font-weight: 500; overflow-wrap: anywhere; }
.s-history__source { justify-self: end; padding: 0 8px; border-radius: 999px; background: var(--th-raise, #1b1b21); color: var(--th-dim, #c4c4cc); font-size: 11.5px; line-height: 20px; }
.s-history__time { color: var(--th-dim, #a1a1aa); font-size: 11.5px; }
.s-history__raw { justify-self: end; color: var(--th-faint, #8b8b96); font-size: 11.5px; overflow-wrap: anywhere; text-align: right; }

/* Narrow window: icon sidebar, tighter page */
@media (max-width: 760px) {
  .s-nav { width: 56px; padding: 8px 0; }
  .s-nav__group { display: none; }
  .s-nav__group + .s-nav__item { margin-top: 6px; }
  .s-nav__item { justify-content: center; padding: 0; }
  .s-nav__item span { display: none; }
  .s-page-head { padding: 16px 20px 12px; }
  .s-page { padding: 16px 20px 32px; }
}
@media (max-width: 560px) {
  .s-brand span { display: none; }
  .s-bar { gap: 10px; padding-left: 12px; }
}
</style>
