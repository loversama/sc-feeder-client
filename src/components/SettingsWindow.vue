<script setup lang="ts">
console.log('[SettingsWindow.vue] <script setup> executing...');
import WindowPlacesSetting from './WindowPlacesSetting.vue';
import { ref, onMounted, onUnmounted, computed } from 'vue';
import { ElMessage, ElNotification } from 'element-plus';
import { User, Tools } from '@element-plus/icons-vue';
import DebugActions from './DebugActions.vue';
import SoundPreferences from './SoundPreferences.vue';
import TelemetrySettings from './TelemetrySettings.vue';
import BodycamSettings from './BodycamSettings.vue';
import SharingSettings from './SharingSettings.vue';
import GameChannels from './GameChannels.vue';
import { useUserState } from '../composables/useUserState';
import type { SoundPreferences as SoundPreferencesType } from '../../shared/types';

// State for the active category
const activeCategory = ref<string>('general');

// State for debug tabs
const activeDebugTab = ref<string>('state');

// Define categories for the sidebar
const categories = ref([
  { id: 'general', name: 'General', icon: 'settings' },
  { id: 'killfeed', name: 'Kill Feed', icon: 'crosshairs' },
  { id: 'notifications', name: 'Notifications', icon: 'bell' },
  { id: 'data_api', name: 'Data & API', icon: 'database' },
  { id: 'telemetry', name: 'Telemetry & Overlay', icon: 'pulse' },
  { id: 'sharing', name: 'Sharing', icon: 'share' },
  { id: 'account', name: 'Account', icon: 'user' },
  { id: 'debug', name: 'Debug', icon: 'bug' },
  { id: 'about', name: 'About', icon: 'info' },
]);

// Existing state variables
const currentPath = ref<string>('Loading...');
const lastLoggedInUser = ref<string>('None');
const showNotifications = ref<boolean>(true);
const playSoundEffects = ref<boolean>(true);
const statusMessage = ref<string>('');
const offlineMode = ref<boolean>(false);
const csvLogPath = ref<string>('');
const fetchProfileData = ref<boolean>(true);
const launchOnStartup = ref<boolean>(true);
const version = ref<string>('Loading...');
const isGuestMode = ref<boolean>(false);

// Theme and Language State
const themeSelection = ref<string>('dark');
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
const refreshLocationState = async () => {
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
      
      setStatus('Location state refreshed successfully.');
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

// Icon mapping
const getIcon = (iconName: string) => {
  const icons = {
    settings: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z',
    crosshairs: 'M12 1v2m0 16v2m11-9h-2M4 12H2m15.364-6.364l-1.414 1.414M6.05 6.05L4.636 4.636m12.728 12.728l-1.414-1.414M6.05 17.95l-1.414 1.414M16 8a4 4 0 11-8 0 4 4 0 018 0z',
    bell: 'M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9',
    database: 'M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4',
    user: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
    bug: 'M12 2l3.09 6.26L22 9l-5.09 0.74L12 16l-4.91-6.26L2 9l6.91-0.74L12 2z',
    info: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    pulse: 'M3 12h4l3-8 4 16 3-8h4',
    share: 'M18 8a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zM18 22a3 3 0 100-6 3 3 0 000 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4'
  };
  return icons[iconName as keyof typeof icons] || icons.settings;
};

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
    statusMessage.value = 'Error: Could not fetch log path.'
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

  // Load guest mode status
  try {
    if (window.logMonitorApi?.getGuestModeStatus) {
      isGuestMode.value = await window.logMonitorApi.getGuestModeStatus();
    }
  } catch (error) {
    console.error('Failed to get guest mode status:', error);
  }

  // Load initial location state
  await refreshLocationState();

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

// Helper to set status message and clear after delay
const setStatus = (msg: string, duration = 3000) => {
  ElNotification({
    title: 'Status',
    message: msg,
    type: 'info',
    duration: duration,
    position: 'bottom-right'
  });
  
  statusMessage.value = msg;
  setTimeout(() => {
    if (statusMessage.value === msg) {
      statusMessage.value = '';
    }
  }, duration);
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
  <div class="flex h-screen bg-theme-bg-dark text-theme-text-light font-sans overflow-hidden">
    <!-- Sidebar Navigation -->
    <aside class="w-64 bg-theme-bg-panel border-r border-theme-border flex flex-col">
      <div class="p-6 border-b border-theme-border">
        <h2 class="text-xs font-bold text-gray-400 uppercase tracking-wider">Settings</h2>
      </div>
      
      <nav class="flex-1 p-4 space-y-2">
        <button
          v-for="category in categories"
          :key="category.id"
          @click="activeCategory = category.id"
          class="w-full flex items-center gap-3 px-4 py-3 text-left rounded-lg transition-all duration-200 group"
          :class="activeCategory === category.id 
            ? 'bg-[rgb(99,99,247)]/20 text-[rgb(99,99,247)] border-l-4 border-[rgb(99,99,247)]' 
            : 'text-theme-text-light hover:bg-white/5 hover:text-theme-text-white border-l-4 border-transparent'"
        >
          <svg class="w-5 h-5 transition-colors duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" :d="getIcon(category.icon)"></path>
          </svg>
          <span class="font-medium">{{ category.name }}</span>
        </button>
      </nav>
    </aside>

    <!-- Main Content -->
    <main class="flex-1 overflow-y-auto">
      <div class="p-8 max-w-4xl">
        <!-- Status Message -->
        <div 
          v-if="statusMessage" 
          class="mb-6 p-4 bg-[rgb(99,99,247)]/20 border border-[rgb(99,99,247)]/30 rounded-lg text-[rgb(99,99,247)] text-sm"
        >
          {{ statusMessage }}
        </div>

        <!-- General Settings -->
        <section v-if="activeCategory === 'general'" class="space-y-6">
          <div class="mb-8">
            <h3 class="text-2xl font-bold text-theme-text-white mb-2">General Settings</h3>
            <p class="text-gray-400">Configure basic application preferences</p>
          </div>

          <div class="space-y-6">
            <!-- Log File Location -->
            <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
              <h4 class="text-lg font-semibold text-theme-text-white mb-4">Star Citizen Folder</h4>
              <GameChannels @single-file="handleSelectLogDirectory" />
            </div>

            <!-- Theme -->
            <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
              <h4 class="text-lg font-semibold text-theme-text-white mb-4">Theme</h4>
              <el-radio-group v-model="themeSelection" class="flex gap-4">
                <el-radio value="dark" class="text-theme-text-white">Dark Theme</el-radio>
                <el-radio value="light" disabled class="text-gray-500">Light Theme (Coming Soon)</el-radio>
              </el-radio-group>
            </div>

            <!-- Launch on Startup -->
            <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
              <div class="flex items-center justify-between mb-2">
                <h4 class="text-lg font-semibold text-theme-text-white">Launch on Startup</h4>
                <el-switch
                  v-model="launchOnStartup"
                  @change="toggleLaunchOnStartup"
                />
              </div>
              <p class="text-gray-400 text-sm">Launch the application automatically when you log in. Will start minimized to tray.</p>
            </div>

            <WindowPlacesSetting />

            <!-- Last Logged In User -->
            <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
              <h4 class="text-lg font-semibold text-theme-text-white mb-2">Last Logged In User</h4>
              <p class="text-theme-text-light">{{ lastLoggedInUser || 'None Detected' }}</p>
            </div>
          </div>
        </section>

        <!-- Kill Feed Settings -->
        <section v-if="activeCategory === 'killfeed'" class="space-y-6">
          <div class="mb-8">
            <h3 class="text-2xl font-bold text-theme-text-white mb-2">Kill Feed Settings</h3>
            <p class="text-gray-400">Configure how kill events are processed and displayed</p>
          </div>

          <div class="space-y-6">
            <!-- Fetch Profile Data -->
            <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
              <div class="flex items-center justify-between mb-2">
                <h4 class="text-lg font-semibold text-theme-text-white">Fetch Profile Data</h4>
                <el-switch
                  v-model="fetchProfileData"
                  @change="toggleFetchProfileData"
                />
              </div>
              <p class="text-gray-400 text-sm">Retrieves player enlistment dates, organization, etc., from the RSI website. Requires internet connection.</p>
            </div>

            <!-- Sound Preferences -->
            <SoundPreferences 
              v-model="playSoundEffects"
              @preferences-updated="handleSoundPreferencesUpdate"
            />
          </div>
        </section>

        <!-- Telemetry & Overlay -->
        <section v-if="activeCategory === 'telemetry'" class="space-y-6">
          <TelemetrySettings />
          <BodycamSettings />
          <p class="text-gray-400 text-sm">Who gets your live telemetry and body-cam is set under <button class="underline" @click="activeCategory = 'sharing'">Sharing</button>.</p>
        </section>

        <!-- Sharing -->
        <section v-if="activeCategory === 'sharing'" class="space-y-6">
          <SharingSettings />
        </section>

        <!-- Notifications Settings -->
        <section v-if="activeCategory === 'notifications'" class="space-y-6">
          <div class="mb-8">
            <h3 class="text-2xl font-bold text-theme-text-white mb-2">Notifications</h3>
            <p class="text-gray-400">Configure desktop notification preferences</p>
          </div>

          <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
            <div class="flex items-center justify-between mb-2">
              <h4 class="text-lg font-semibold text-theme-text-white">Show Kill Notifications</h4>
              <el-switch
                v-model="showNotifications"
                @change="toggleNotifications"
              />
            </div>
            <p class="text-gray-400 text-sm">Display system notifications for kills/deaths involving your player character.</p>
          </div>
        </section>

        <!-- Data & API Settings -->
        <section v-if="activeCategory === 'data_api'" class="space-y-6">
          <div class="mb-8">
            <h3 class="text-2xl font-bold text-theme-text-white mb-2">Data & API</h3>
            <p class="text-gray-400">Configure data storage and API connectivity</p>
          </div>

          <div class="space-y-6">
            <!-- Offline Mode -->
            <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
              <div class="flex items-center justify-between mb-2">
                <h4 class="text-lg font-semibold text-theme-text-white">Offline Mode</h4>
                <el-switch
                  v-model="offlineMode"
                  @change="saveApiSettings"
                />
              </div>
              <p class="text-gray-400 text-sm">Disables authentication and connection to the backend server.</p>
            </div>

            <!-- CSV Log Path -->
            <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
              <h4 class="text-lg font-semibold text-theme-text-white mb-4">CSV Export Path</h4>
              <div class="space-y-4">
                <el-input
                  v-model="csvLogPath"
                  placeholder="Path for Kill-Log.csv"
                  class="w-full"
                />
                <el-button @click="saveCsvPath" type="primary" class="px-6">
                  Save CSV Path
                </el-button>
              </div>
            </div>

            <!-- Historical Log Import -->
            <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
              <h4 class="text-lg font-semibold text-theme-text-white mb-2">Historical Log Import</h4>
              <p class="text-gray-400 text-sm mb-4">
                Import events from older game logs in your Star Citizen <code class="text-xs bg-theme-bg-dark px-1.5 py-0.5 rounded">logbackups</code> folder.
                New backup files are automatically scanned on startup.
              </p>

              <!-- Status: No LogBackups folder -->
              <div v-if="!backupInfo.available" class="flex items-center gap-3 p-4 bg-theme-bg-dark/50 rounded-lg border border-theme-border/50">
                <svg class="w-5 h-5 text-gray-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                </svg>
                <span class="text-gray-400 text-sm">No <code class="text-xs bg-theme-bg-dark px-1 py-0.5 rounded">logbackups</code> folder found next to your Game.log</span>
              </div>

              <!-- Status: Folder found -->
              <div v-else class="space-y-4">
                <!-- File summary -->
                <div class="flex items-center justify-between p-4 bg-theme-bg-dark/50 rounded-lg border border-theme-border/50">
                  <div class="flex items-center gap-3">
                    <svg class="w-5 h-5 text-[rgb(99,99,247)] flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                    </svg>
                    <div>
                      <span class="text-theme-text-light text-sm">
                        {{ backupInfo.fileCount }} log file{{ backupInfo.fileCount !== 1 ? 's' : '' }} found
                      </span>
                      <span v-if="backupInfo.newFileCount > 0" class="ml-2 text-xs text-[rgb(99,99,247)] font-medium">
                        ({{ backupInfo.newFileCount }} new)
                      </span>
                      <span v-else class="ml-2 text-xs text-green-400 font-medium">
                        (all scanned)
                      </span>
                    </div>
                  </div>

                  <div class="flex items-center gap-2">
                    <el-button
                      @click="startBackupScan"
                      type="primary"
                      size="small"
                      :disabled="backupScanProgress.status === 'scanning' || backupScanProgress.status === 'discovering' || backupInfo.newFileCount === 0"
                    >
                      {{ backupInfo.newFileCount === 0 ? 'Up to Date' : 'Scan Now' }}
                    </el-button>
                    <el-button
                      @click="clearBackupRecords"
                      size="small"
                      :disabled="backupScanProgress.status === 'scanning' || backupScanProgress.status === 'discovering'"
                      title="Clear scan history to re-process all files"
                    >
                      Reset
                    </el-button>
                  </div>
                </div>

                <!-- Scan Progress -->
                <div
                  v-if="backupScanProgress.status === 'scanning' || backupScanProgress.status === 'discovering'"
                  class="p-4 bg-[rgb(99,99,247)]/10 border border-[rgb(99,99,247)]/20 rounded-lg space-y-3"
                >
                  <div class="flex items-center justify-between text-sm">
                    <span class="text-[rgb(99,99,247)] font-medium">
                      {{ backupScanProgress.status === 'discovering' ? 'Discovering files...' : `Scanning file ${backupScanProgress.currentFileIndex} of ${backupScanProgress.totalFiles}` }}
                    </span>
                    <span class="text-gray-400">{{ backupProgressPercent }}%</span>
                  </div>

                  <!-- Progress bar -->
                  <div class="w-full bg-theme-bg-dark rounded-full h-2 overflow-hidden">
                    <div
                      class="bg-[rgb(99,99,247)] h-2 rounded-full transition-all duration-300 ease-out"
                      :style="{ width: backupProgressPercent + '%' }"
                    ></div>
                  </div>

                  <div class="flex items-center justify-between text-xs text-gray-400">
                    <span class="truncate max-w-[60%]" :title="backupScanProgress.currentFile">
                      {{ backupScanProgress.currentFile }}
                    </span>
                    <span>{{ formatBytes(backupScanProgress.bytesProcessed) }} / {{ formatBytes(backupScanProgress.totalBytes) }}</span>
                  </div>
                </div>

                <!-- Scan Complete -->
                <div
                  v-else-if="backupScanProgress.status === 'complete' && backupScanProgress.totalFiles > 0"
                  class="p-4 bg-green-900/20 border border-green-500/20 rounded-lg"
                >
                  <div class="flex items-center gap-2 text-sm text-green-400">
                    <svg class="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                    </svg>
                    <span>
                      Scan complete — processed {{ backupScanProgress.totalFiles }} file{{ backupScanProgress.totalFiles !== 1 ? 's' : '' }}
                      ({{ formatBytes(backupScanProgress.bytesProcessed) }})
                    </span>
                  </div>
                </div>

                <!-- Scan Error -->
                <div
                  v-else-if="backupScanProgress.status === 'error'"
                  class="p-4 bg-red-900/20 border border-red-500/20 rounded-lg"
                >
                  <div class="flex items-center gap-2 text-sm text-red-400">
                    <svg class="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span>Scan failed: {{ backupScanProgress.errorMessage || 'Unknown error' }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- Account Settings -->
        <section v-if="activeCategory === 'account'" class="space-y-6">
          <div class="mb-8">
            <h3 class="text-2xl font-bold text-theme-text-white mb-2">Account</h3>
            <p class="text-gray-400">Manage your account and authentication</p>
          </div>

          <div v-if="userState.isAuthLoading" class="bg-theme-bg-panel/80 rounded-lg p-8 border border-theme-border text-center">
            <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-[rgb(99,99,247)] mx-auto mb-4"></div>
            <p class="text-gray-400">Loading account status...</p>
          </div>

          <!-- Logged In View -->
          <div v-else-if="userState.isAuthenticated" class="space-y-6">
            <div class="bg-green-900/20 border border-green-500/30 rounded-lg p-6">
              <h4 class="text-lg font-semibold text-green-400 mb-2">Authenticated</h4>
              <p class="text-green-300">Logged in as: <strong>{{ userState.username || 'Unknown' }}</strong></p>
              <p class="text-green-200 text-sm mt-2">Authentication is managed globally across the application.</p>
            </div>

            <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
              <div class="flex items-center justify-between mb-2">
                <h4 class="text-lg font-semibold text-theme-text-white">Guest Mode Status</h4>
                <el-tag :type="isGuestMode ? 'warning' : 'success'">
                  {{ isGuestMode ? 'Active' : 'Inactive' }}
                </el-tag>
              </div>
              <p class="text-gray-400 text-sm">Shows whether the application is currently running in guest mode.</p>
            </div>


            <el-button @click="handleLogout" type="danger" class="px-6">
              Logout
            </el-button>
          </div>

          <!-- Guest Mode View -->
          <div v-else class="space-y-6">
            <div class="bg-orange-900/20 border border-orange-500/30 rounded-lg p-6">
              <h4 class="text-lg font-semibold text-orange-400 mb-2">Guest Mode</h4>
              <p class="text-orange-300 mb-4">Currently running in guest mode.</p>
              <p class="text-gray-300 text-sm mb-4">To login and access authenticated features, please use the main application window.</p>
              
              <el-button 
                @click="handleLoginRedirect" 
                type="primary" 
                class="px-6"
              >
                Login in Main App
              </el-button>
            </div>

            <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
              <h4 class="text-lg font-semibold text-theme-text-white mb-2">Authentication Info</h4>
              <p class="text-gray-400 text-sm">
                Authentication is now managed globally across all application windows. 
                This eliminates the need to login separately in different parts of the app.
              </p>
              <p class="text-gray-400 text-sm mt-2">
                Last known user: <strong>{{ userState.lastLoggedInUser || 'None' }}</strong>
              </p>
            </div>
          </div>
        </section>

        <!-- Debug Section -->
        <section v-if="activeCategory === 'debug'" class="space-y-6">
          <div class="mb-8">
            <h3 class="text-2xl font-bold text-theme-text-white mb-2">Debug Tools</h3>
            <p class="text-gray-400">Development and testing utilities</p>
          </div>

          <!-- Debug Tab Navigation -->
          <div class="debug-tab-navigation mb-6">
            <div class="flex space-x-1 p-1 bg-theme-bg-panel/50 rounded-lg">
              <button 
                @click="activeDebugTab = 'state'"
                :class="['tab-button', { 'tab-active': activeDebugTab === 'state' }]"
              >
                <el-icon><User /></el-icon>
                <span>State & Location</span>
              </button>
              <button 
                @click="activeDebugTab = 'actions'"
                :class="['tab-button', { 'tab-active': activeDebugTab === 'actions' }]"
              >
                <el-icon><Tools /></el-icon>
                <span>System Actions</span>
              </button>
            </div>
          </div>

          <!-- Tab Content -->
          <div class="debug-tab-content">
            <!-- State & Location Tab -->
            <div v-show="activeDebugTab === 'state'" class="space-y-6">
              <!-- User State Debug Section -->
              <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
            <h4 class="text-lg font-semibold text-theme-text-white mb-4">User State Debug</h4>
            <div class="space-y-3 text-sm font-mono">
              <div class="grid grid-cols-1 gap-2">
                <div class="flex">
                  <span class="text-gray-400 w-32">Username:</span>
                  <span class="text-theme-text-light">{{ userState.username || 'null' }}</span>
                </div>
                <div class="flex">
                  <span class="text-gray-400 w-32">RSI Handle:</span>
                  <span class="text-theme-text-light">{{ userState.rsiHandle || 'null' }}</span>
                </div>
                <div class="flex">
                  <span class="text-gray-400 w-32">RSI Moniker:</span>
                  <span class="text-theme-text-light">{{ userState.rsiMoniker || 'null' }}</span>
                </div>
                <div class="flex">
                  <span class="text-gray-400 w-32">Authenticated:</span>
                  <span class="text-theme-text-light">{{ userState.isAuthenticated }}</span>
                </div>
                <div class="flex">
                  <span class="text-gray-400 w-32">Roles:</span>
                  <span class="text-theme-text-light">{{ userState.roles?.join(', ') || 'none' }}</span>
                </div>
                <div class="flex flex-col">
                  <span class="text-gray-400 w-32 mb-1">Avatar URL:</span>
                  <div class="pl-4">
                    <div class="break-all text-xs text-theme-text-light bg-theme-bg-dark p-2 rounded border">
                      {{ userState.avatar || 'null' }}
                    </div>
                    <div v-if="userState.avatar" class="mt-2">
                      <span class="text-gray-400 text-xs">Avatar Preview:</span>
                      <div class="mt-1">
                        <img 
                          :src="userState.avatar" 
                          alt="Avatar" 
                          class="w-12 h-12 rounded border-2 border-theme-border"
                          @error="(e: Event) => { 
                            console.error('Settings avatar preview FAILED to load:', userState.avatar); 
                            console.error('Error event:', e);
                            console.error('Image element:', e.target);
                          }"
                          @load="() => console.log('Settings avatar preview loaded successfully:', userState.avatar)"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Location Debug Section -->
          <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border mb-6">
            <h4 class="text-lg font-semibold text-theme-text-white mb-4">Location Debug</h4>
            <div class="space-y-3 text-sm font-mono">
              <div class="grid grid-cols-1 gap-2">
                <div class="flex">
                  <span class="text-gray-400 w-32">Current Location:</span>
                  <span class="text-theme-text-light">{{ currentLocationDisplayName || 'Loading...' }}</span>
                </div>
                <div class="flex">
                  <span class="text-gray-400 w-32">Raw Location ID:</span>
                  <span class="text-theme-text-light text-xs opacity-75">{{ locationState.currentLocation || 'Unknown' }}</span>
                </div>
                <div class="flex">
                  <span class="text-gray-400 w-32">History Count:</span>
                  <span class="text-theme-text-light">{{ locationState.historyCount || 0 }} changes</span>
                </div>
              </div>
              
              <!-- Recent Location History -->
              <div v-if="locationState.locationHistory?.length > 0" class="mt-6">
                <h5 class="text-theme-text-white font-semibold text-sm mb-3">Recent Location Changes</h5>
                <div class="max-h-64 overflow-y-auto bg-theme-bg-dark/50 rounded-lg border border-theme-border/50">
                  <div 
                    v-for="(entry, index) in locationState.locationHistory.slice(-10).reverse()" 
                    :key="index"
                    class="group hover:bg-white/5 transition-colors duration-150"
                  >
                    <div class="px-4 py-3 border-b border-theme-border/20 last:border-b-0">
                      <div class="flex justify-between items-center mb-1">
                        <span class="text-sm font-medium text-theme-text-white">
                          {{ locationHistoryDisplayNames.get(entry.location) || entry.location }}
                        </span>
                        <span class="text-xs text-theme-text-light/70 px-2 py-1 bg-theme-bg-panel/50 rounded">
                          {{ entry.source }}
                        </span>
                      </div>
                      <div class="flex justify-between items-center">
                        <div class="text-xs text-theme-text-light/50 flex items-center gap-1">
                          <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          {{ formatTimestamp(entry.timestamp) }}
                        </div>
                        <div class="text-xs text-theme-text-light/30 font-mono">{{ entry.location }}</div>
                      </div>
                    </div>
                  </div>
                  <div v-if="locationState.locationHistory.length === 0" class="px-4 py-8 text-center text-theme-text-light/50 text-sm">
                    No location changes recorded
                  </div>
                </div>
              </div>
              
              <div class="flex gap-3 mt-4">
                <button 
                  @click="refreshLocationState" 
                  class="px-4 py-2 bg-theme-accent text-white rounded-md hover:bg-theme-accent/80 transition-colors duration-150 text-sm font-medium flex items-center gap-2"
                >
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  Refresh
                </button>
                <button 
                  @click="clearLocationHistory" 
                  class="px-4 py-2 bg-yellow-600/80 text-white rounded-md hover:bg-yellow-600 transition-colors duration-150 text-sm font-medium flex items-center gap-2"
                >
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                  Clear History
                </button>
              </div>
            </div>
          </div>

            </div>

            <!-- System Actions Tab -->
            <div v-show="activeDebugTab === 'actions'">
              <DebugActions />
            </div>
          </div>
        </section>

        <!-- About Section -->
        <section v-if="activeCategory === 'about'" class="space-y-6">
          <div class="mb-8">
            <h3 class="text-2xl font-bold text-theme-text-white mb-2">About</h3>
            <p class="text-gray-400">Application information and version details</p>
          </div>

          <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
            <h4 class="text-lg font-semibold text-theme-text-white mb-2">Application Version</h4>
            <p class="text-theme-text-light font-mono">{{ version }}</p>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

<style>
/* Element Plus overrides to match application theme */
:deep(.el-switch.is-checked .el-switch__core) {
  background-color: rgb(99, 99, 247) !important;
  border-color: rgb(99, 99, 247) !important;
}

:deep(.el-switch__core) {
  background-color: var(--color-theme-border) !important;
  border-color: var(--color-theme-border) !important;
}

:deep(.el-radio__input.is-checked .el-radio__inner) {
  background-color: rgb(99, 99, 247) !important;
  border-color: rgb(99, 99, 247) !important;
}

:deep(.el-radio__inner) {
  background-color: transparent !important;
  border-color: var(--color-theme-border) !important;
}

:deep(.el-radio__label) {
  color: currentColor !important;
}

:deep(.el-input__wrapper) {
  background-color: var(--color-theme-bg-dark) !important;
  border-color: var(--color-theme-border) !important;
  box-shadow: 0 0 0 1px var(--color-theme-border) inset !important;
}

:deep(.el-input.is-focus .el-input__wrapper) {
  border-color: rgb(99, 99, 247) !important;
  box-shadow: 0 0 0 1px rgb(99, 99, 247) inset !important;
}

:deep(.el-input__inner) {
  color: var(--color-theme-text-light) !important;
}

:deep(.el-input__inner::placeholder) {
  color: #6b7280 !important;
}

:deep(.el-button--primary) {
  background-color: rgb(99, 99, 247) !important;
  border-color: rgb(99, 99, 247) !important;
}

:deep(.el-button--primary:hover) {
  background-color: rgb(77, 77, 234) !important;
  border-color: rgb(77, 77, 234) !important;
}

:deep(.el-button--danger) {
  background-color: #dc2626 !important;
  border-color: #dc2626 !important;
}

:deep(.el-button--danger:hover) {
  background-color: #b91c1c !important;
  border-color: #b91c1c !important;
}

:deep(.el-tag--warning) {
  background-color: rgba(251, 191, 36, 0.2) !important;
  color: #fbbf24 !important;
  border-color: rgba(251, 191, 36, 0.3) !important;
}

:deep(.el-tag--success) {
  background-color: rgba(34, 197, 94, 0.2) !important;
  color: #22c55e !important;
  border-color: rgba(34, 197, 94, 0.3) !important;
}

/* Hide default Element Plus notification styles that conflict */
:deep(.el-notification) {
  background-color: var(--color-theme-bg-panel) !important;
  border-color: var(--color-theme-border) !important;
  color: var(--color-theme-text-light) !important;
}

:deep(.el-notification .el-notification__title) {
  color: var(--color-theme-text-white) !important;
}

:deep(.el-notification .el-notification__content) {
  color: var(--color-theme-text-light) !important;
}
</style>

<style scoped>
/* Debug Tab Styles */
.debug-tab-navigation .tab-button {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 10px 16px;
  border: none;
  background: transparent;
  color: #9ca3af;
  font-size: 14px;
  font-weight: 500;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.debug-tab-navigation .tab-button:hover {
  background-color: rgba(99, 102, 241, 0.1);
  color: #e5e7eb;
}

.debug-tab-navigation .tab-button.tab-active {
  background-color: rgba(99, 102, 241, 0.2);
  color: rgb(99, 102, 241);
  font-weight: 600;
}

.debug-tab-navigation .el-icon {
  font-size: 16px;
}

.debug-tab-content {
  animation: fadeIn 0.3s ease-in-out;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>