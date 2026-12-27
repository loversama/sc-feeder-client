<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch, shallowRef, watchEffect } from 'vue';
import UpdateBanner from './UpdateBanner.vue'; // Import the new UpdateBanner component
import SignedOutNotice from './SignedOutNotice.vue';
import ConnectionBanner from './ConnectionBanner.vue'; // Import the connection status banner
import type { IpcRendererEvent } from 'electron'; // Import IpcRendererEvent
import { Setting, Tickets, User, MapLocation, Reading, Connection, Monitor, Filter, QuestionFilled } from '@element-plus/icons-vue'; // Import icons
import { useEntityResolver, type ResolvedEntity } from '../composables/useEntityResolver';
import { useNavigationState } from '../composables/useNavigationState';
import OrgIcon from './OrgIcon.vue';
import { LEADERBOARD_IN_MENUS } from '../../shared/main-view';
import { navigationEventBus } from '../utils/navigation-event-bus';

// Using the interface from the main process instead
// Importing type only, no runtime dependency
import type { KillEvent, EventCategory } from '../../shared/types'; // Import from the new shared types file
import { isCombatEvent, soundKeyFor, withAllSounds } from '../../shared/feed-events';
import { feedItems } from '../../shared/feed-view';
import '../../shared/themes/fonts.css';
import FeedRow from './feed/FeedRow.vue';
import { newestFirst, olderThan, timeOf, trimLive } from '../../shared/feed-window';
import StoryEntry from './feed/StoryEntry.vue';
import { bumpStory, eventStory } from './feed/from-event';

// --- State Refs ---
const MAX_EVENTS_DISPLAY = 100; // Local constant for display limit
const allEvents = shallowRef<KillEvent[]>([]); // Unified event array - server determines what user sees (using shallowRef for performance)
const isAuthenticated = ref<boolean>(false); // Track auth status for UI display
const playSoundEffects = ref<boolean>(true); // Sound effects enabled by default
const isOffline = ref<boolean>(false); // Track offline mode setting
type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
const connectionStatus = ref<ConnectionStatus>('connecting'); // Start with 'connecting' on app startup
const connectionAttempts = ref<number>(0); // Track connection attempts for progressive messaging
const nextReconnectDelay = ref<number>(0); // Track the actual reconnect delay from server
const connectionTimeout = ref<NodeJS.Timeout | null>(null); // Timeout to prevent stuck connection
const connectionStartTime = ref<number>(Date.now()); // Track when connection started
const resourcePath = ref<string>(''); // To store the path provided by main process
const currentGameMode = ref<'PU' | 'AC' | 'Unknown'>('Unknown'); // Added for stable game mode
const searchQuery = ref<string>(''); // Explicitly type and initialize
const logStatus = ref<string>('Initializing...'); // Log file monitoring status
const currentPlayerShip = ref<string>('');
const killFeedListRef = ref<HTMLDivElement | null>(null); // Ref for the list container
const recentlyUpdatedIds = ref<Set<string>>(new Set()); // Track updated event IDs for animation
const eventFilter = ref<'all' | 'local'>('all'); // Filter for showing all events or local only
const discoveredCategories = ref<Record<string, EventCategory>>({}); // Discovered event categories
const selectedCategories = ref<string[]>([]); // Selected category filters

// New infinite scroll and search state
const isLoadingMore = ref<boolean>(false);
const hasMoreEvents = ref<boolean>(true);
const isSearching = ref<boolean>(false);
const searchResults = shallowRef<KillEvent[]>([]);
const searchOffset = ref<number>(0);
const totalEventsLoaded = ref<number>(0);
const isUsingSearch = ref<boolean>(false);
const loadMoreTriggerDistance = 200; // Pixels from bottom to trigger load more

// Enhanced scroll state management
const scrollDetectionEnabled = ref<boolean>(false);
const lastScrollTime = ref<number>(0);
const scrollThrottleMs = 100; // Throttle scroll events to 100ms
const containerReady = ref<boolean>(false); // Track if container is properly sized

// Scroll-to-top button state
const showScrollToTop = ref<boolean>(false);
const SCROLL_TO_TOP_THRESHOLD = 4000; // Show button after ~50 events worth of scrolling

// Sliding window state management
const currentWindowOffset = ref<number>(0); // Tracks position in overall event stream
const MAX_UI_EVENTS = 1000; // Maximum events in UI at once
const RESET_THRESHOLD = 200; // Events deep before triggering reset on scroll-to-top
const pendingUnload = ref<boolean>(false); // Track pending unload operations


let cleanupFunctions: (() => void)[] = [];

// --- Entity Resolution ---
const { resolveEntity, isLoading: isResolvingEntities } = useEntityResolver();

// --- Unified Navigation State ---
const {
  isProfileActive,
  isLeaderboardActive,
  isMapActive,
  isEventsActive,
  isWikiActive,
  isOrgActive,
  navigateToSection,
  initializeListeners: initNavigationListeners,
  currentSection
} = useNavigationState();

// Force re-render key for navigation buttons
const navButtonsKey = ref(0);

// Debug: Watch for section changes
watchEffect(() => {
  console.log('[KillFeed] Navigation state changed:', {
    currentSection: currentSection.value,
    isProfileActive: isProfileActive.value,
    isLeaderboardActive: isLeaderboardActive.value,
    isMapActive: isMapActive.value,
    isEventsActive: isEventsActive.value,
    isWikiActive: isWikiActive.value
  });
  
  // Force re-render of navigation buttons when state changes
  navButtonsKey.value++;
});

watchEffect(() => {
  console.log('[KillFeed] Current section:', currentSection.value);
  console.log('[KillFeed] Active states:', {
    profile: isProfileActive.value,
    leaderboard: isLeaderboardActive.value,
    map: isMapActive.value
  });
});

// --- Local Icon State ---
const isSettingsActive = ref(false);

// --- Click Handlers ---
const openEventDetails = async (event: KillEvent) => {
  console.log('%c KILLFEED CLICK HANDLER ACTIVATED', 'background: #222; color: #bada55; font-size: 16px; padding: 4px;');
  console.log('Click detected. Opening details for event:', event.id);

  // Verify that logMonitorApi and openEventDetailsWindow exist
  if (!window.logMonitorApi) {
    console.error('logMonitorApi is not available on window!');
    console.table(Object.keys(window));
    alert("Error: logMonitorApi is not available. Please check console.");
    return;
  }

  if (!window.logMonitorApi.openEventDetailsWindow) {
    console.error('openEventDetailsWindow method is not available on logMonitorApi!');
    console.table(Object.keys(window.logMonitorApi));
    alert("Error: openEventDetailsWindow method is not available. Please check console.");
    return;
  }

  // An event voidlog.gg has opens its page there; any other, or with no connection, the details window.
  if (event.serverId && (await window.logMonitorApi.openServerEvent?.(event.serverId).catch(() => false))) return;

  // A plain copy: Vue's reactive objects cannot cross to the main process.
  const plain: KillEvent = JSON.parse(JSON.stringify(event));

  try {
    // Call the API method with a slight delay to ensure UI is responsive
    setTimeout(async () => {
      try {
        console.log('Calling openEventDetailsWindow...');
        const result = await window.logMonitorApi.openEventDetailsWindow(plain);
        console.log('Event details window opened successfully with result:', result);
      } catch (innerError: any) {
        console.error('Failed in delayed handler:', innerError);
        const errorMessage = innerError?.message || 'Unknown error';
        alert(`Error opening event details window: ${errorMessage}`);
      }
    }, 100);
  } catch (outerError: any) {
    console.error('Failed to set up event window opener:', outerError);
    const errorMessage = outerError?.message || 'Unknown error';
    alert(`Error setting up window open handler: ${errorMessage}`);
  }
};

const openSettingsWindow = () => {
  try {
    if (isSettingsActive.value) {
      console.log('Settings button clicked while active: Closing window.');
      window.logMonitorApi.closeSettingsWindow();
    } else {
      console.log('Settings button clicked while inactive: Opening window.');
      window.logMonitorApi.openSettingsWindow();
    }
  } catch (error) {
    console.error("Failed to toggle settings window:", error);
  }
}

const openProfile = async () => {
  console.log('[KillFeed] Profile button clicked', {
    currentSection: currentSection.value,
    isProfileActive: isProfileActive.value
  });
  
  // Immediately update key to show pending state
  navButtonsKey.value++;
  
  await navigateToSection('profile', 'killfeed');
  
  // Update again after navigation completes
  navButtonsKey.value++;
  
  console.log('[KillFeed] After navigation:', {
    currentSection: currentSection.value,
    isProfileActive: isProfileActive.value
  });
}

const openLeaderboard = async () => {
  console.log('[KillFeed] Leaderboard button clicked', {
    currentSection: currentSection.value,
    isLeaderboardActive: isLeaderboardActive.value
  });
  
  // Immediately update key to show pending state
  navButtonsKey.value++;
  
  await navigateToSection('leaderboard', 'killfeed');
  
  // Update again after navigation completes
  navButtonsKey.value++;
  
  console.log('[KillFeed] After navigation:', {
    currentSection: currentSection.value,
    isLeaderboardActive: isLeaderboardActive.value
  });
}

const openMap = async () => {
  console.log('[KillFeed] Map button clicked', {
    currentSection: currentSection.value,
    isMapActive: isMapActive.value
  });
  
  // Immediately update key to show pending state
  navButtonsKey.value++;
  
  await navigateToSection('map', 'killfeed');
  
  // Update again after navigation completes
  navButtonsKey.value++;
  
  console.log('[KillFeed] After navigation:', {
    currentSection: currentSection.value,
    isMapActive: isMapActive.value
  });
};

const openEvents = async () => {
  console.log('[KillFeed] Events button clicked', {
    currentSection: currentSection.value,
    isEventsActive: isEventsActive.value
  });
  
  // Immediately update key to show pending state
  navButtonsKey.value++;
  
  await navigateToSection('events', 'killfeed');
  
  // Update again after navigation completes
  navButtonsKey.value++;
  
  console.log('[KillFeed] After navigation:', {
    currentSection: currentSection.value,
    isEventsActive: isEventsActive.value
  });
};

const openOrg = () => navigateToSection('my-orgs', 'killfeed');

const openWiki = async () => {
  console.log('[KillFeed] Wiki button clicked', {
    currentSection: currentSection.value,
    isWikiActive: isWikiActive.value
  });
  
  // Immediately update key to show pending state
  navButtonsKey.value++;
  
  await navigateToSection('wiki', 'killfeed');
  
  // Update again after navigation completes
  navButtonsKey.value++;
  
  console.log('[KillFeed] After navigation:', {
    currentSection: currentSection.value,
    isWikiActive: isWikiActive.value
  });
};

// Generic function to open external website sections
const openExternalSection = async (section: string, customTitle?: string, customSize?: { width: number, height: number }) => {
  try {
    // Determine the correct URL based on environment
    const currentUrl = window.location.href;
    const isDev = currentUrl.includes('localhost') || currentUrl.includes('127.0.0.1');
    const baseUrl = isDev ? 'http://localhost:3001' : 'https://voidlog.gg';
    const websiteUrl = `${baseUrl}/${section}`;
    
    console.log(`Opening ${section}: ${websiteUrl} (dev mode: ${isDev})`);
    
    const result = await window.logMonitorApi.openExternalWebWindow(websiteUrl, {
      width: customSize?.width || 1400,
      height: customSize?.height || 900,
      title: customTitle || `VOIDLOG.GG - ${section.charAt(0).toUpperCase() + section.slice(1)}`,
      enableAuth: true
    });
    
    if (!result.success) {
      console.error(`Failed to open ${section} window:`, result.error);
      return false;
    } else {
      console.log(`${section} window opened successfully with ID:`, result.windowId);
      return true;
    }
  } catch (error) {
    console.error(`Failed to open ${section} window:`, error);
    return false;
  }
};

// --- Computed Properties ---

// While the window cannot be seen (hidden, minimised, covered by the game) the events are still collected, but the
// rows are not rebuilt: that happens once, when it is looked at again.
const onScreen = ref(document.visibilityState !== 'hidden');
let lastEvents: KillEvent[] = [];
const isAtTop = () => (killFeedListRef.value?.scrollTop ?? 0) < 100;
const seen = () => {
  const top = isAtTop();
  onScreen.value = document.visibilityState !== 'hidden';
  if (onScreen.value && top) nextTick(() => { if (killFeedListRef.value) killFeedListRef.value.scrollTop = 0; });
};
document.addEventListener('visibilitychange', seen);
onUnmounted(() => document.removeEventListener('visibilitychange', seen));

/** The small broken ship on your own entries: a setting, followed at once. */
const shipPictures = ref(true);
void window.logMonitorApi?.getFeedShipPictures?.().then((on) => (shipPictures.value = on !== false), () => {});
// Old game logs were read, or the server sent what was missed: the newest rows again, unless the player is reading further down.
const stopReload = window.logMonitorApi?.onFeedReload?.(() => {
  if (isAtTop() && !isUsingSearch.value && currentWindowOffset.value === 0) void loadKillEvents().then(fillList);
});
onUnmounted(() => stopReload?.());
const stopShipPictures = window.logMonitorApi?.onFeedShipPictures?.((on) => (shipPictures.value = on));
onUnmounted(() => stopShipPictures?.());

// Show all events in the kill feed
const currentEvents = computed(() => {
  if (!onScreen.value) return lastEvents;
  let events: KillEvent[];
  
  // Determine which event source to use
  if (isUsingSearch.value) {
    events = searchResults.value;
  } else {
    events = allEvents.value;
  }

  // Apply event filter based on dropdown selection
  if (eventFilter.value === 'local') {
    // Hide server events, show only local events
    events = events.filter(event => !event.metadata?.source?.external && !event.metadata?.source?.server);
  }
  
  // Apply category filters if any are selected
  if (selectedCategories.value.length > 0) {
    events = events.filter(event => {
      // If event has no category, only show if "uncategorized" is selected
      if (!event.metadata?.category) {
        return selectedCategories.value.includes('uncategorized');
      }
      // Otherwise check if event's category is selected
      return selectedCategories.value.includes(event.metadata.category.id);
    });
  }
  
  return (lastEvents = events);
});

// For backward compatibility, keep the same computed name but now it just returns currentEvents
// since searching is handled separately via the EventStore
const sortedFilteredEvents = computed(() => newestFirst(currentEvents.value));

// What is on screen: activity rows, runs of small events folded together, kills and deaths
const myHandle = ref<string>('');
const items = computed(() => feedItems(sortedFilteredEvents.value, myHandle.value));
const openGroups = ref<Set<string>>(new Set());
const toggleGroup = (id: string) => {
  const next = new Set(openGroups.value);
  if (!next.delete(id)) next.add(id);
  openGroups.value = next;
};

// Watch for filter changes and reload events to ensure pagination consistency
watch(eventFilter, async (newFilter, oldFilter) => {
  if (newFilter !== oldFilter) {
    console.log(`[KillFeed] Event filter changed from '${oldFilter}' to '${newFilter}' - reloading events`);
    
    // Save the filter preference
    if (window.logMonitorApi && window.logMonitorApi.setEventFilter) {
      try {
        const result = await window.logMonitorApi.setEventFilter(newFilter);
        if (result.success) {
          console.log(`[KillFeed] Event filter preference saved: ${newFilter}`);
        } else {
          console.error(`[KillFeed] Failed to save event filter preference:`, result.error);
        }
      } catch (error) {
        console.error(`[KillFeed] Error saving event filter preference:`, error);
      }
    }
    
    // Clear search if active to avoid confusion
    if (isUsingSearch.value) {
      searchQuery.value = '';
      searchResults.value = [];
      isUsingSearch.value = false;
    }
    
    // Reset state and reload events
    currentWindowOffset.value = 0;
    hasMoreEvents.value = true;
    
    try {
      await loadKillEvents();
      console.log(`[KillFeed] Successfully reloaded events for '${newFilter}' filter`);
    } catch (error) {
      console.error('[KillFeed] Failed to reload events after filter change:', error);
    }
  }
});

// --- BADGE COMPUTED PROPERTIES ---
const isMonitoringActive = computed(() => {
  const statusCheck = logStatus.value.toLowerCase().includes('active') || logStatus.value.toLowerCase().includes('monitoring started');

  // Check if there are any events and if the most recent event is within the last 60 seconds
  const hasRecentEvent = currentEvents.value.length > 0 &&
                         (new Date().getTime() - new Date(currentEvents.value[0].timestamp).getTime()) < 60000;

  return statusCheck || hasRecentEvent;
});

const monitoringBadge = computed(() => ({
  text: isMonitoringActive.value ? 'Monitoring' : 'Not Monitoring',
  class: isMonitoringActive.value
    ? 'feed-state ok'
    : 'feed-state'
}));

const loginBadge = computed(() => {
  if (isOffline.value) {
    return {
      text: 'Offline',
      class: 'feed-state'
    };
  }
  // Use only isAuthenticated for "Logged In" status, regardless of connectionStatus
  if (isAuthenticated.value) {
    return {
      text: 'Signed In',
      class: 'feed-state ok'
    };
  }
  return {
    text: 'Guest',
    class: 'feed-state warn'
  };
});

const modeBadge = computed(() => {
  switch (currentGameMode.value) {
    case 'PU':
      return {
        text: 'PU',
        class: 'feed-state mode'
      };
    case 'AC':
      return {
        text: 'AC',
        class: 'feed-state mode'
      };
    default:
      return {
        text: '?',
        class: 'feed-state'
      };
  }
});

// Remove feedModeBadge - replaced with eventFilter dropdown

// Removed old statusIndicatorClass computed property

// Format time from ISO string to appropriate format based on age
const formatTime = (isoTime: string): string => {
  if (!isoTime) return '';
  try {
    const date = new Date(isoTime);
    const now = new Date();

    // Format options - Use correct literal types
    const timeOptions: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false };

    // If timestamp is from today, show only time
    if (date.toDateString() === now.toDateString()) {
      return date.toLocaleTimeString([], timeOptions);
    }

    // If from the current year, show date and time
    if (date.getFullYear() === now.getFullYear()) {
      return date.toLocaleDateString([], { day: 'numeric', month: 'short' }) +
             ' ' + date.toLocaleTimeString([], timeOptions);
    }

    // If older than a year, include year
    return date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) +
           ' ' + date.toLocaleTimeString([], timeOptions);
  } catch (e) {
    console.error("Error formatting time:", isoTime, e);
    return 'Invalid Time';
  }
};

// Removed toggleFeedMode and loadFeedModePreference functions

// Function to load sound effects setting - simplified version
const loadSoundEffectsSetting = async () => {
  try {
    // Default to enabled
    playSoundEffects.value = true;
    console.log('Sound effects enabled (default setting)');
  } catch (error) {
    console.error('Error with sound effects settings:', error);
  }
};

// Extract all entity IDs from events for batch processing
const extractEntityIds = (events: KillEvent[]): string[] => {
  const entityIds = new Set<string>();
  
  events.forEach(event => {
    // Add killers and victims
    event.killers?.forEach(id => entityIds.add(id));
    event.victims?.forEach(id => entityIds.add(id));
    
    // Add vehicles and weapons
    if (event.vehicleType) entityIds.add(event.vehicleType);
    if (event.vehicleModel) entityIds.add(event.vehicleModel);
    if (event.weapon) entityIds.add(event.weapon);
    
    // Add location for resolution using definitions.json
    if (event.location) entityIds.add(event.location);
  });
  
  return Array.from(entityIds).filter(id => id && id.trim());
};

// Eager resolution for event batches to minimize UI updates (unified approach)
const eagerResolveEventEntities = async (events: KillEvent[]): Promise<void> => {
  if (events.length === 0) return;
  
  console.log(`[Eager Resolution] Processing ${events.length} events...`);
  const startTime = performance.now();
  
  // Extract all unique entity IDs
  const entityIds = extractEntityIds(events);
  console.log(`[Eager Resolution] Found ${entityIds.length} unique entities to resolve`);
  
  // Unified batch resolve entities (includes both display names and NPC status)
  await resolveBatchEntities(entityIds);
  
  const endTime = performance.now();
  console.log(`[Eager Resolution] Completed in ${(endTime - startTime).toFixed(1)}ms`);
};

// Wait for definitions service to be ready (prevents race condition on app startup)
const waitForDefinitionsReady = async (): Promise<void> => {
  const maxWaitTime = 10000; // 10 seconds max wait
  const checkInterval = 100; // Check every 100ms
  let elapsed = 0;
  
  while (elapsed < maxWaitTime) {
    try {
      // Check if definitions service is ready by trying to get version
      if (window.logMonitorApi?.getDefinitionsVersion) {
        const version = await window.logMonitorApi.getDefinitionsVersion();
        if (version) {
          console.log(`[KillFeed] Definitions service ready (version: ${version})`);
          return;
        }
      }
    } catch (error) {
      // Service not ready yet, continue waiting
    }
    
    // Wait before checking again
    await new Promise(resolve => setTimeout(resolve, checkInterval));
    elapsed += checkInterval;
  }
  
  console.warn('[KillFeed] Definitions service not ready after 10 seconds, proceeding anyway');
};

// Enhanced kill events loading with eager resolution
const loadKillEvents = async () => {
  try {
    console.log('[KillFeed] 🚀 Starting initial event load...');
    
    // Load initial events from EventStore
    const serverEvents = await window.logMonitorApi.getGlobalKillEvents(25);
    console.log(`[KillFeed] Loaded ${serverEvents.length} events from server`);
    
    // Eager resolve all entities BEFORE displaying events
    if (serverEvents.length > 0) {
      await eagerResolveEventEntities(serverEvents);
    }
    
    // Update unified event array (this will trigger UI update with resolved entities)
    allEvents.value = serverEvents;
    console.log(`[KillFeed] Events displayed with pre-resolved entities`);
    
    // Double-check: if no entities were resolved (race condition fallback), force re-resolution
    const resolvedCount = Array.from(entityResolutionCache.value.values()).length;
    if (resolvedCount === 0 && serverEvents.length > 0) {
      console.warn('[KillFeed] No entities were resolved in eager resolution, retrying after 1 second...');
      setTimeout(async () => {
        console.log('[KillFeed] Retrying entity resolution for initial events...');
        await eagerResolveEventEntities(serverEvents);
      }, 1000);
    }

    // The first older page says whether there is more.
    hasMoreEvents.value = serverEvents.length > 0;

    console.log(`[KillFeed] ✅ Initial load complete: ${serverEvents.length} events, hasMoreEvents: ${hasMoreEvents.value}`);

    // Scroll to top after initial load and setup scroll detection
    nextTick(() => {
      if (killFeedListRef.value) {
        killFeedListRef.value.scrollTop = 0;
        
        // Validate container and enable scroll detection after a short delay
        setTimeout(() => {
          const isValid = validateScrollContainer();
          if (isValid) {
            scrollDetectionEnabled.value = true;
            console.log('[KillFeed] 🚀 Scroll detection enabled after initial load');
          } else {
            console.log('[KillFeed] ⚠️ Container not ready for scroll detection yet');
            // Retry validation in 1 second
            setTimeout(() => {
              if (validateScrollContainer()) {
                scrollDetectionEnabled.value = true;
                console.log('[KillFeed] 🚀 Scroll detection enabled after retry');
              }
            }, 1000);
          }
          
          // Stats section removed - clean up completed
        }, 500); // 500ms delay to ensure DOM is fully updated
      }
    });
  } catch (error) {
    console.error('[KillFeed] ⚠️ Failed to load kill events:', error);
    hasMoreEvents.value = false; // Assume no more events on error
  }
};

// --- Kills and deaths: card colour by cause (activity rows are drawn by FeedRow) ---
// What a story needs from this window; `openChoices`: what the player opened or closed, kept while the app runs.
const storyOptions = {
  get me() { return myHandle.value; },
  name: (id: string) => getEntityDisplayName(id),
  isNpc: (id: string) => isEntityNpc(id),
};
const openChoices = new Map<string, boolean>();

// Function to play sound effect for new kill events
const playKillSound = async (killEvent: KillEvent) => {
  const username = (await window.logMonitorApi?.getLastLoggedInUser?.()) || '';
  let hasNpc = false;
  if (isCombatEvent(killEvent) && window.logMonitorApi?.filterNpcs) {
    hasNpc = (await window.logMonitorApi.filterNpcs([...killEvent.killers, ...killEvent.victims])).length > 0;
  }
  const soundKey = soundKeyFor(killEvent, { username, hasNpc });
  if (!soundKey) return; // most rows are silent

  // Get sound preferences
  let soundPrefs: any;
  try {
    if (window.logMonitorApi?.getSoundPreferences) {
      soundPrefs = await window.logMonitorApi.getSoundPreferences();
    }
  } catch (error) {
    console.error('Failed to get sound preferences:', error);
  }
  
  // Fall back to old system if no preferences
  if (!soundPrefs) {
    if (!playSoundEffects.value) return;
    soundPrefs = withAllSounds({ enabled: true, eventSounds: {} as any });
  }
  
  if (!soundPrefs.enabled) return;
  
  // Get sound configuration for this event type
  const soundConfig = soundPrefs.eventSounds[soundKey];
  if (!soundConfig || soundConfig.type === 'none') return;
  
  try {
    let audioPlayed = false;
    
    if (soundConfig.type === 'custom' && soundConfig.path) {
      // Play custom sound
      try {
        const soundUrl = `file://${soundConfig.path}`;
        console.debug(`Playing custom sound: ${soundUrl}`);
        
        const audio = new Audio(soundUrl);
        audio.volume = soundConfig.volume || 0.5;
        
        // Test if the audio file exists by trying to load it
        await new Promise((resolve, reject) => {
          audio.addEventListener('canplaythrough', resolve, { once: true });
          audio.addEventListener('error', reject, { once: true });
          audio.load();
        });
        
        // Try to play the sound
        try {
          await audio.play();
          console.debug(`Sound played successfully: ${soundConfig.path}`);
          audioPlayed = true;
        } catch (playError) {
          console.error('Failed to play custom sound:', playError);
        }
      } catch (error) {
        console.error('Error loading custom sound:', error);
      }
    }
    
    // If custom sound failed or using default sound
    if (!audioPlayed && soundConfig.type === 'default') {
      // Try multiple sound formats in order of preference
      const soundFormats = ['mp3', 'm4a', 'wav'];

      for (const format of soundFormats) {
        if (audioPlayed) break;

        // Define soundPath outside the try block so it's accessible in catch
        let soundPath = soundConfig.path;

        try {
          // Handle sound variations
          if (!soundPath) continue;  // Skip if no path is defined
          let volumeMultiplier = 1.0;

          // Map sound variations to the base sound file
          if (soundPath.endsWith('-low')) {
            soundPath = soundPath.replace('-low', '');
            volumeMultiplier = 0.5; // Reduce volume for subtle effect
          } else if (soundPath.endsWith('-high')) {
            soundPath = soundPath.replace('-high', '');
            volumeMultiplier = 1.5; // Increase volume for intense effect
          }

          // Get the proper sound URL for both dev and production
          let soundUrl: string;
          try {
            const resourcePath = await window.logMonitorApi.getResourcePath();
            // Normalize path separators for file:// URLs (use forward slashes)
            const normalizedPath = resourcePath.replace(/\\/g, '/');
            // In production, use file:// protocol with resource path
            soundUrl = `file://${normalizedPath}/sounds/${soundPath}.${format}`;
            console.debug(`Using production sound path: ${soundUrl}`);
          } catch (error) {
            // Fallback to development path if getResourcePath fails
            soundUrl = new URL(`/sounds/${soundPath}.${format}`, window.location.href).href;
            console.debug(`Using development sound path: ${soundUrl}`);
          }

          console.debug(`Attempting to play sound from: ${soundUrl}`);
          
          const audio = new Audio(soundUrl);
          audio.volume = Math.min(1.0, (soundConfig.volume || 0.5) * volumeMultiplier);
          
          // Test if the audio file exists by trying to load it
          await new Promise((resolve, reject) => {
            audio.addEventListener('canplaythrough', resolve, { once: true });
            audio.addEventListener('error', reject, { once: true });
            audio.load();
          });
          
          // Try to play the sound
          try {
            await audio.play();
            console.debug(`Sound played successfully: ${soundPath}.${format}`);
            audioPlayed = true;
          } catch (playError) {
            // If play fails due to autoplay policy, try playing on next user interaction
            console.warn(`Sound play failed for ${format}:`, playError);
            
            // Common reasons:
            // 1. Autoplay blocked - user hasn't interacted with the page yet
            // 2. File not found - check if the sound file exists
            // 3. Format not supported
            
            // Try to play on next user interaction if autoplay was blocked
            if ((playError as Error).name === 'NotAllowedError') {
              const playOnInteraction = async () => {
                try {
                  await audio.play();
                  console.debug(`Sound played after user interaction: ${soundPath}.${format}`);
                  document.removeEventListener('click', playOnInteraction);
                  document.removeEventListener('keydown', playOnInteraction);
                } catch (e) {
                  console.error(`Failed to play ${format} sound even after user interaction:`, e);
                }
              };
              
              document.addEventListener('click', playOnInteraction, { once: true });
              document.addEventListener('keydown', playOnInteraction, { once: true });
              audioPlayed = true; // Mark as handled even if delayed
            }
          }
        } catch (loadError) {
          console.debug(`Sound file not found or failed to load: ${soundPath}.${format}`);
          // Continue to next format
        }
      }
    }
    
    if (!audioPlayed) {
      console.error('No sound file could be played. Ensure sound files exist in /public/sounds/');
    }
  } catch (err) {
    console.error('Error initializing sound system:', err);
  }
};

// Enhanced entity resolution with persistent caching (includes NPC status)
const entityResolutionCache = ref<Map<string, ResolvedEntity>>(new Map());
const entityDisplayCache = ref<Map<string, string>>(new Map()); // Backward compatibility
const persistentCacheKey = 'sc-feeder-entity-cache';
const cacheVersion = 'v2'; // Increment to invalidate old caches

// Load persistent cache on startup
const loadPersistentCache = () => {
  try {
    const stored = localStorage.getItem(persistentCacheKey);
    if (stored) {
      const data = JSON.parse(stored);
      if (data.version === cacheVersion) {
        // Load new format (v2+) with full resolution data
        if (data.resolvedEntities) {
          console.log(`[Cache] Loading ${Object.keys(data.resolvedEntities).length} cached resolved entities from localStorage`);
          entityResolutionCache.value = new Map(Object.entries(data.resolvedEntities));
          // Also populate display cache for backward compatibility
          const displayEntries: [string, string][] = Object.entries(data.resolvedEntities).map(([id, entity]: [string, any]) => [id, entity.displayName]);
          entityDisplayCache.value = new Map(displayEntries);
          return true;
        }
        // Load old format (v1) with just display names
        if (data.entities) {
          console.log(`[Cache] Loading ${Object.keys(data.entities).length} cached display names from localStorage (legacy format)`);
          entityDisplayCache.value = new Map(Object.entries(data.entities));
          return true;
        }
      }
    }
  } catch (error) {
    console.warn('[Cache] Failed to load persistent cache:', error);
  }
  return false;
};

// Save cache to localStorage
const savePersistentCache = () => {
  try {
    const data = {
      version: cacheVersion,
      timestamp: Date.now(),
      resolvedEntities: Object.fromEntries(entityResolutionCache.value),
      entities: Object.fromEntries(entityDisplayCache.value) // Backward compatibility
    };
    localStorage.setItem(persistentCacheKey, JSON.stringify(data));
  } catch (error) {
    console.warn('[Cache] Failed to save persistent cache:', error);
  }
};

// Fallback cleanup function (synchronous, from original cleanShipName)
const cleanEntityNameFallback = (name: string | undefined): string => {
  if (!name) return 'Unknown';
  
  // First, remove numeric suffixes (like _123456789) - CRITICAL for NPCs
  let cleaned = name.replace(/^(.+?)_\d+$/, '$1');
  
  // Handle manufacturer prefixes for ships
  const parts = cleaned.split('_');
  if (parts.length > 1) {
    const manufacturers = ["ORIG", "CRUS", "RSI", "AEGS", "VNCL", "DRAK", "ANVL", "BANU", "MISC", "CNOU", "XIAN", "GAMA", "TMBL", "ESPR", "KRIG", "GRIN", "XNAA", "MRAI"];
    if (manufacturers.includes(parts[0])) {
      cleaned = parts.slice(1).join('_'); // Keep underscores for now
    }
  }
  
  // Convert all remaining underscores to spaces
  return cleaned.replace(/_/g, ' ');
};

// Synchronous function that returns immediate fallback, but triggers async resolution
const cleanShipName = (name: string | undefined): string => {
  if (!name) return 'Unknown';
  
  const cacheKey = name;
  
  // Return cached result if available
  if (entityDisplayCache.value.has(cacheKey)) {
    return entityDisplayCache.value.get(cacheKey)!;
  }
  
  // Start async resolution in background
  resolveEntityInBackground(name);
  
  // Return immediate fallback (this preserves the original behavior)
  return cleanEntityNameFallback(name);
};

// Batch resolution for multiple entities (used for eager loading) - returns full ResolvedEntity objects
const resolveBatchEntities = async (entityIds: string[]): Promise<Map<string, ResolvedEntity>> => {
  const results = new Map<string, ResolvedEntity>();
  const unknownEntities = entityIds.filter(id => !entityResolutionCache.value.has(id));
  
  if (unknownEntities.length === 0) {
    // Return cached entities
    entityIds.forEach(id => {
      const cached = entityResolutionCache.value.get(id);
      if (cached) {
        results.set(id, cached);
      }
    });
    return results;
  }
  
  console.log(`[Batch Resolution] Resolving ${unknownEntities.length} unknown entities...`);
  
  // Resolve all unknown entities in parallel
  const resolutionPromises = unknownEntities.map(async (entityId) => {
    try {
      const resolved = await resolveEntity(entityId);
      return { entityId, resolved };
    } catch (error) {
      console.warn(`Failed to resolve entity ${entityId}:`, error);
      // Return fallback resolved entity
      return {
        entityId,
        resolved: {
          displayName: cleanEntityNameFallback(entityId),
          isNpc: false,
          category: 'unknown' as const,
          matchMethod: 'fallback' as const,
          originalId: entityId
        }
      };
    }
  });
  
  const resolvedEntities = await Promise.all(resolutionPromises);
  
  // Update both caches with resolved entities
  const newResolutionCache = new Map(entityResolutionCache.value);
  const newDisplayCache = new Map(entityDisplayCache.value);
  
  resolvedEntities.forEach(({ entityId, resolved }) => {
    newResolutionCache.set(entityId, resolved);
    newDisplayCache.set(entityId, resolved.displayName); // Backward compatibility
    results.set(entityId, resolved);
  });
  
  entityResolutionCache.value = newResolutionCache;
  entityDisplayCache.value = newDisplayCache;
  
  // Save to persistent cache
  if (resolvedEntities.length > 0) {
    savePersistentCache();
  }
  
  console.log(`[Batch Resolution] Resolved ${resolvedEntities.length} entities with NPC status`);
  return results;
};

// Background resolution that updates the reactive cache (for individual entities)
const resolveEntityInBackground = async (entityId: string, serverEnriched?: any) => {
  const cacheKey = entityId;
  
  // Skip if already resolved
  if (entityResolutionCache.value.has(cacheKey)) {
    return;
  }
  
  
  try {
    const resolved = await resolveEntity(entityId, serverEnriched);
    
    
    // Update both caches
    const newResolutionCache = new Map(entityResolutionCache.value);
    const newDisplayCache = new Map(entityDisplayCache.value);
    
    newResolutionCache.set(cacheKey, resolved);
    newDisplayCache.set(cacheKey, resolved.displayName); // Backward compatibility
    
    entityResolutionCache.value = newResolutionCache;
    entityDisplayCache.value = newDisplayCache;
    
    // Save to persistent cache periodically
    if (Math.random() < 0.1) { // 10% chance to save (throttle saves)
      savePersistentCache();
    }
  } catch (error) {
    console.warn('Background entity resolution failed:', error);
    // Don't cache failures, just use the fallback
  }
};

// Helper to get the display name (either cached resolved or fallback)
const getEntityDisplayName = (entityId: string | undefined): string => {
  if (!entityId) {
    console.log(`[DISPLAY] Empty entityId -> 'Unknown'`);
    return 'Unknown';
  }
  
  // Check if we have a resolved entity with display name
  const resolvedEntity = entityResolutionCache.value.get(entityId);
  if (resolvedEntity) {
    console.log(`[DISPLAY] "${entityId}" -> "${resolvedEntity.displayName}" (from resolved entity cache)`);
    return resolvedEntity.displayName;
  }
  
  // Check display cache for pre-resolved names
  const cacheKey = entityId;
  if (entityDisplayCache.value.has(cacheKey)) {
    const cached = entityDisplayCache.value.get(cacheKey)!;
    console.log(`[DISPLAY] "${entityId}" -> "${cached}" (from displayCache)`);
    return cached;
  }
  
  const fallback = cleanEntityNameFallback(entityId);
  console.log(`[DISPLAY] "${entityId}" -> "${fallback}" (from cleanEntityNameFallback)`);
  return fallback;
};

// NPC detection cache for reactive updates
const npcStatusCache = ref<Map<string, boolean>>(new Map());
const npcCacheKey = 'sc-feeder-npc-cache';

// Load persistent NPC cache on startup
const loadPersistentNpcCache = () => {
  try {
    const stored = localStorage.getItem(npcCacheKey);
    if (stored) {
      const data = JSON.parse(stored);
      if (data.version === cacheVersion && data.npcs) {
        console.log(`[NPC Cache] Loading ${Object.keys(data.npcs).length} cached NPC statuses from localStorage`);
        npcStatusCache.value = new Map(Object.entries(data.npcs).map(([k, v]) => [k, Boolean(v)]));
        return true;
      }
    }
  } catch (error) {
    console.warn('[NPC Cache] Failed to load persistent NPC cache:', error);
  }
  return false;
};

// Save NPC cache to localStorage
const savePersistentNpcCache = () => {
  try {
    const data = {
      version: cacheVersion,
      timestamp: Date.now(),
      npcs: Object.fromEntries(npcStatusCache.value)
    };
    localStorage.setItem(npcCacheKey, JSON.stringify(data));
  } catch (error) {
    console.warn('[NPC Cache] Failed to save persistent NPC cache:', error);
  }
};

// Legacy NPC batch resolution - now replaced by unified entity resolution
// This function is kept for potential fallback use but should rarely be called
const resolveBatchNpcStatus = async (entityIds: string[]): Promise<Map<string, boolean>> => {
  console.warn('[NPC Batch] Using legacy NPC resolution - this should be rare with unified resolution');
  const results = new Map<string, boolean>();
  const unknownEntities = entityIds.filter(id => !npcStatusCache.value.has(id) && !entityResolutionCache.value.has(id));
  
  if (unknownEntities.length === 0) {
    return results; // All entities already cached
  }
  
  console.log(`[NPC Batch] Checking ${unknownEntities.length} unknown entities for NPC status...`);
  
  // Check all unknown entities in parallel
  if (window.logMonitorApi?.isNpcEntity) {
    const npcCheckPromises = unknownEntities.map(async (entityId) => {
      try {
        const isNpc = await window.logMonitorApi.isNpcEntity(entityId);
        return { entityId, isNpc };
      } catch (error) {
        console.warn(`Failed to check NPC status for ${entityId}:`, error);
        return { entityId, isNpc: false }; // Default to non-NPC on error
      }
    });
    
    const npcResults = await Promise.all(npcCheckPromises);
    
    // Update cache with results
    const newCache = new Map(npcStatusCache.value);
    npcResults.forEach(({ entityId, isNpc }) => {
      newCache.set(entityId, isNpc);
      results.set(entityId, isNpc);
    });
    
    npcStatusCache.value = newCache;
    
    // Save to persistent cache
    if (npcResults.length > 0) {
      savePersistentNpcCache();
    }
    
    const npcCount = npcResults.filter(r => r.isNpc).length;
    console.log(`[NPC Batch] Found ${npcCount} NPCs out of ${unknownEntities.length} checked entities`);
  }
  
  return results;
};

// Check if an entity is an NPC using resolved entity cache (unified approach)
const isEntityNpc = (entityId: string): boolean => {
  if (!entityId) return false;
  
  // CRITICAL: We need to check the ORIGINAL entity ID, not the cleaned display name
  // The template passes raw IDs from events, so this should work correctly
  
  // Check resolved entity cache first (most reliable)
  const resolvedEntity = entityResolutionCache.value.get(entityId);
  if (resolvedEntity) {
    console.log(`[NPC Check] ${entityId} -> ${resolvedEntity.isNpc ? 'NPC' : 'Player'} (from resolved cache, display: "${resolvedEntity.displayName}")`);
    return resolvedEntity.isNpc;
  }
  
  // Fallback to old NPC cache for backward compatibility
  if (npcStatusCache.value.has(entityId)) {
    const isNpc = npcStatusCache.value.get(entityId)!;
    console.log(`[NPC Check] ${entityId} -> ${isNpc ? 'NPC' : 'Player'} (from legacy NPC cache)`);
    return isNpc;
  }
  
  // If no cache hit, do immediate check using API (synchronous fallback)
  if (window.logMonitorApi?.isNpcEntity) {
    try {
      // For critical display, we need immediate results
      // This will use the backend definitionsService with proper patterns
      const result = window.logMonitorApi.isNpcEntity(entityId);
      if (result instanceof Promise) {
        // If it's async, start background resolution
        console.log(`[NPC Check] ${entityId} -> Starting async resolution...`);
        resolveEntityInBackground(entityId);
        return false; // Default to false while resolving
      } else {
        // Synchronous result available
        console.log(`[NPC Check] ${entityId} -> ${result ? 'NPC' : 'Player'} (from immediate API call)`);
        return result;
      }
    } catch (error) {
      console.warn(`[NPC Check] Error checking ${entityId}:`, error);
    }
  }
  
  // Start background resolution for unknown entities
  console.log(`[NPC Check] ${entityId} -> Unknown, starting background resolution...`);
  resolveEntityInBackground(entityId);
  
  // Return false by default (will update when background resolution completes)
  return false;
};

// Background NPC status check that updates the reactive cache (for individual entities)
const checkNpcStatusInBackground = async (entityId: string) => {
  try {
    if (window.logMonitorApi?.isNpcEntity) {
      const isNpc = await window.logMonitorApi.isNpcEntity(entityId);
      
      // Update the reactive cache
      const newCache = new Map(npcStatusCache.value);
      newCache.set(entityId, isNpc);
      npcStatusCache.value = newCache;
      
      // Save to persistent cache periodically
      if (Math.random() < 0.2) { // 20% chance to save (throttle saves)
        savePersistentNpcCache();
      }
    }
  } catch (error) {
    console.warn('NPC status check failed:', error);
  }
};



// Function to check authentication status
const checkAuthStatus = async () => {
  try {
    if (window.logMonitorApi?.authGetStatus) {
      const status = await window.logMonitorApi.authGetStatus();
      isAuthenticated.value = status.isAuthenticated;
      console.log(`[KillFeed] Auth status checked: ${isAuthenticated.value}`);
    } else {
      console.warn('[KillFeed] authGetStatus API not available.');
      isAuthenticated.value = false; // Assume not authenticated if API is missing
    }
  } catch (error) {
    console.error('[KillFeed] Error checking auth status:', error);
    isAuthenticated.value = false; // Assume not authenticated on error
  }
};


// Function to get initial offline mode status
const checkOfflineMode = async () => {
  try {
    if (window.logMonitorApi?.getApiSettings) {
      const settings = await window.logMonitorApi.getApiSettings();
      isOffline.value = settings.offlineMode;
      console.log(`[KillFeed] Offline mode status checked: ${isOffline.value}`);
    } else {
      console.warn('[KillFeed] getApiSettings API not available.');
      isOffline.value = false; // Assume online if API is missing
    }
  } catch (error) {
    console.error('[KillFeed] Error checking offline mode status:', error);
    isOffline.value = false; // Assume online on error
  }
};


// Function to get initial window states synchronously
const getInitialWindowStates = async () => {
  try {
    if (window.logMonitorApi?.getSettingsWindowStatus) {
      const settingsStatus = await window.logMonitorApi.getSettingsWindowStatus();
      console.log('[KillFeed] Initial settings status:', settingsStatus);
      isSettingsActive.value = settingsStatus.isOpen;
    } else {
      console.warn('[KillFeed] getSettingsWindowStatus API not available for initial check.');
    }

    // Initialize navigation listeners from unified state
    initNavigationListeners();
  } catch (error) {
    console.error('[KillFeed] Error getting initial window states:', error);
  }
};

// Search handling functions
const handleSearch = async (query: string) => {
  if (!query.trim()) {
    // Clear search mode and reset to normal event view
    isUsingSearch.value = false;
    searchResults.value = [];
    searchOffset.value = 0;
    // Note: Don't reset currentWindowOffset here - user might want to stay in their current position
    console.log('[KillFeed] Search cleared, returning to normal event view');
    return;
  }

  try {
    isSearching.value = true;
    isUsingSearch.value = true;
    searchOffset.value = 0;

    console.log(`[KillFeed] Searching for: "${query}"`);
    
    // Use EventStore search functionality via IPC
    const results = await window.logMonitorApi.searchEvents(query, 25, 0);
    searchResults.value = results.events;
    hasMoreEvents.value = results.hasMore;
    
    console.log(`[KillFeed] Search returned ${results.events.length} results`);
  } catch (error) {
    console.error('[KillFeed] Search failed:', error);
    searchResults.value = [];
    hasMoreEvents.value = false;
  } finally {
    isSearching.value = false;
  }
};

// Watch for search query changes
let searchTimeout: NodeJS.Timeout | null = null;
const debouncedSearch = (query: string) => {
  if (searchTimeout) {
    clearTimeout(searchTimeout);
  }
  searchTimeout = setTimeout(() => {
    handleSearch(query);
  }, 300); // 300ms debounce
};

// Initialize search watcher (will be set up in onMounted)
let unwatchSearch: (() => void) | null = null;

// Load discovered categories from config store
const loadDiscoveredCategories = async () => {
  if (window.logMonitorApi && window.logMonitorApi.getDiscoveredCategories) {
    try {
      const categories = await window.logMonitorApi.getDiscoveredCategories();
      discoveredCategories.value = categories;
      console.log(`[KillFeed] Loaded ${Object.keys(categories).length} discovered categories`);
    } catch (error) {
      console.error(`[KillFeed] Error loading discovered categories:`, error);
    }
  }
};

// Load selected category filters from config store
const loadSelectedCategories = async () => {
  if (window.logMonitorApi && window.logMonitorApi.getSelectedCategoryFilters) {
    try {
      const selected = await window.logMonitorApi.getSelectedCategoryFilters();
      selectedCategories.value = selected;
      console.log(`[KillFeed] Loaded ${selected.length} selected category filters`);
    } catch (error) {
      console.error(`[KillFeed] Error loading selected categories:`, error);
    }
  }
};

// Toggle a category filter
const toggleCategoryFilter = async (categoryId: string) => {
  if (window.logMonitorApi && window.logMonitorApi.toggleCategoryFilter) {
    try {
      await window.logMonitorApi.toggleCategoryFilter(categoryId);
      // Reload selected filters
      await loadSelectedCategories();
      // Clear events to trigger refresh from server
      allEvents.value = [];
      searchResults.value = [];
    } catch (error) {
      console.error(`[KillFeed] Error toggling category filter:`, error);
    }
  }
};

// Clear all category filters
const clearCategoryFilters = async () => {
  if (window.logMonitorApi && window.logMonitorApi.setSelectedCategoryFilters) {
    try {
      await window.logMonitorApi.setSelectedCategoryFilters([]);
      selectedCategories.value = [];
      // Clear events to trigger refresh from server
      allEvents.value = [];
      searchResults.value = [];
    } catch (error) {
      console.error(`[KillFeed] Error clearing category filters:`, error);
    }
  }
};

// Scroll container validation function
const validateScrollContainer = () => {
  if (!killFeedListRef.value) {
    return false;
  }
  
  const container = killFeedListRef.value;
  const scrollHeight = container.scrollHeight;
  const clientHeight = container.clientHeight;
  const canScroll = scrollHeight > clientHeight;
  
  // Container is ready if it has content and can scroll, or if it can't scroll but has events to load
  const isReady = (canScroll || (hasMoreEvents.value && currentEvents.value.length > 0));
  containerReady.value = isReady;
  
  return isReady;
};

// The list is only there while it has rows, so the scroll listener follows the element.
watch(killFeedListRef, (list, _before, onCleanup) => {
  if (!list) return;
  list.addEventListener('scroll', handleScroll, { passive: true });
  const observer = new ResizeObserver(() => { validateScrollContainer(); void fillList(); });
  observer.observe(list);
  scrollDetectionEnabled.value = true;
  onCleanup(() => {
    list.removeEventListener('scroll', handleScroll);
    observer.disconnect();
  });
}, { flush: 'post' });

// Throttled scroll handler for infinite scroll
const handleScroll = (event: Event) => {
  const now = Date.now();
  
  // Throttle scroll events
  if (now - lastScrollTime.value < scrollThrottleMs) {
    return;
  }
  lastScrollTime.value = now;
  
  // Only process if scroll detection is enabled and container is ready
  if (!scrollDetectionEnabled.value || !validateScrollContainer()) {
    return;
  }
  
  const container = event.target as HTMLElement;
  if (!container) {
    console.warn('[KillFeed] Scroll event target is not an HTMLElement');
    return;
  }
  
  const scrollTop = container.scrollTop;
  const scrollHeight = container.scrollHeight;
  const clientHeight = container.clientHeight;
  
  // Ensure we have valid dimensions
  if (scrollHeight <= 0 || clientHeight <= 0) {
    console.warn('[KillFeed] Invalid container dimensions:', { scrollHeight, clientHeight });
    return;
  }
  
  // Calculate distance from bottom
  const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
  
  // Calculate scroll percentage (how far down we are)
  const scrollPercentage = (scrollTop + clientHeight) / scrollHeight;
  
  // Adaptive trigger distance based on viewport height
  const baseTriggerDistance = Math.max(100, Math.min(300, clientHeight * 0.15));
  const adaptiveTriggerDistance = Math.max(baseTriggerDistance, 200);
  
  // Check if near bottom using both pixel distance and percentage
  const isNearBottom = distanceFromBottom <= adaptiveTriggerDistance || scrollPercentage >= 0.90;
  
  // Also check if scrollbar is at absolute bottom
  const isAtBottom = distanceFromBottom <= 5;
  
  // Update scroll-to-top button visibility
  showScrollToTop.value = scrollTop > SCROLL_TO_TOP_THRESHOLD;
  
  // Special handling for absolute bottom
  if (isAtBottom && !isLoadingMore.value && hasMoreEvents.value) {
    console.log('[KillFeed] User scrolled to bottom - loading more events');
    loadMoreEvents();
    return;
  }
  
  // Trigger load more when near bottom
  if (isNearBottom && !isLoadingMore.value && hasMoreEvents.value) {
    console.log('[KillFeed] Near bottom - loading more events');
    loadMoreEvents();
  }
};

/**
 * Rows load on scrolling, but a list shorter than its window cannot scroll, and a page that folds into one group
 * leaves it as short as it was: load on until the list reaches past the window's end.
 */
let filling = false;
const fillList = async () => {
  if (filling) return;
  filling = true;
  try {
    for (let i = 0; i < 40; i++) {
      await nextTick();
      const el = killFeedListRef.value;
      if (!el || !onScreen.value || isLoadingMore.value || !hasMoreEvents.value || allEvents.value.length >= MAX_UI_EVENTS) return;
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 200) return;
      await loadMoreEvents();
    }
  } finally {
    filling = false;
  }
};

const loadMoreEvents = async () => {
  if (isLoadingMore.value || !hasMoreEvents.value) {
    return;
  }

  try {
    isLoadingMore.value = true;
    console.log('[KillFeed] 📥 Starting to load more events...');

    if (isUsingSearch.value && searchQuery.value.trim()) {
      // Load more search results
      const offset = searchResults.value.length;
      console.log(`[KillFeed] Loading more search results (offset: ${offset})`);
      const results = await window.logMonitorApi.searchEvents(searchQuery.value, 25, offset);
      
      // Eager resolve entities for search results BEFORE adding to display
      if (results.events.length > 0) {
        await eagerResolveEventEntities(results.events);
      }
      
      searchResults.value = [...searchResults.value, ...results.events];
      
      // Schedule search results cleanup to prevent jitter
      scheduleSearchUnload();
      
      hasMoreEvents.value = results.hasMore;
      console.log(`[KillFeed] Loaded ${results.events.length} more search results (hasMore: ${results.hasMore})`);
    } else {
      // Load more regular events via EventStore
      const from = olderThan(allEvents.value);
      const results = from ? await window.logMonitorApi.loadEventsBefore(from.time, from.ids) : { events: [], hasMore: false };

      // Add new events to existing array (avoiding duplicates) - BACK TO ORIGINAL FAST METHOD
      const newEventIds = new Set(allEvents.value.map(e => e.id));
      const uniqueNewEvents = results.events.filter(e => !newEventIds.has(e.id));
      
      // Eager resolve entities for new events BEFORE adding to display
      if (uniqueNewEvents.length > 0) {
        await eagerResolveEventEntities(uniqueNewEvents);
      }
      
      allEvents.value = [...allEvents.value, ...uniqueNewEvents];
      
      // Maintain sliding window of MAX_UI_EVENTS
      if (allEvents.value.length > MAX_UI_EVENTS) {
        const excessCount = allEvents.value.length - MAX_UI_EVENTS;
        allEvents.value = allEvents.value.slice(excessCount);
        currentWindowOffset.value += excessCount;
        console.log(`[KillFeed] 🪟 Sliding window: removed ${excessCount} oldest events, window now at offset ${currentWindowOffset.value}`);
      }
      
      hasMoreEvents.value = results.hasMore;
      
      console.log(`[KillFeed] 🚀 Added ${uniqueNewEvents.length} new events, offset: ${currentWindowOffset.value}, hasMore: ${results.hasMore}`);
    }
    
    // Re-validate container after loading new events
    nextTick(() => {
      validateScrollContainer();
      void fillList();
    });
    
  } catch (error) {
    console.error('[KillFeed] ⚠️ Failed to load more events:', error);
    // On error, disable hasMoreEvents temporarily and retry after delay
    hasMoreEvents.value = false;
    
    // Re-enable after 5 seconds to allow for retry
    setTimeout(() => {
      if (!hasMoreEvents.value) {
        console.log('[KillFeed] Re-enabling hasMoreEvents after error timeout');
        hasMoreEvents.value = true;
      }
    }, 5000);
  } finally {
    isLoadingMore.value = false;
    console.log('[KillFeed] ✅ Load more events completed, isLoadingMore reset to false');
  }
};

// Batched unloading to prevent jitter during sliding window operations
const scheduleUnload = () => {
  if (pendingUnload.value) return; // Already scheduled
  
  pendingUnload.value = true;
  requestAnimationFrame(() => {
    if (allEvents.value.length > MAX_UI_EVENTS) {
      const excessCount = allEvents.value.length - MAX_UI_EVENTS;
      allEvents.value = allEvents.value.slice(excessCount);
      currentWindowOffset.value += excessCount;
      console.log(`[KillFeed] 🪟 Smooth unload: removed ${excessCount} oldest events, window now at offset ${currentWindowOffset.value}`);
    }
    pendingUnload.value = false;
  });
};

const scheduleSearchUnload = () => {
  requestAnimationFrame(() => {
    if (searchResults.value.length > MAX_UI_EVENTS) {
      const excessCount = searchResults.value.length - MAX_UI_EVENTS;
      searchResults.value = searchResults.value.slice(excessCount);
      console.log(`[KillFeed] 🪟 Smooth search unload: removed ${excessCount} oldest results, maintaining ${MAX_UI_EVENTS} window`);
    }
  });
};

// Smart scroll to top functionality
const scrollToTop = async () => {
  if (!killFeedListRef.value) return;
  
  // Check if we're deep in the event history
  if (currentWindowOffset.value > RESET_THRESHOLD) {
    console.log(`[KillFeed] 🔄 Deep in history (offset: ${currentWindowOffset.value}), resetting to recent events`);
    
    try {
      // Reset to recent events
      isLoadingMore.value = true;
      currentWindowOffset.value = 0;
      
      // Load fresh recent events (100 events to give good context)
      const results = await window.logMonitorApi.loadMoreEvents(100, 0);
      
      // Immediate update for reset (no delay needed)
      allEvents.value = results.events;
      hasMoreEvents.value = results.hasMore;
      
      // Jump to top immediately (no animation for reset)
      killFeedListRef.value.scrollTo({ top: 0, behavior: 'instant' });
      
      // Re-validate container after reset to ensure infinite scroll still works
      nextTick(() => {
        validateScrollContainer();
        if (!scrollDetectionEnabled.value) {
          scrollDetectionEnabled.value = true;
        }
      });
      
      console.log(`[KillFeed] ✅ Reset complete: loaded ${results.events.length} recent events, back to top`);
    } catch (error) {
      console.error('[KillFeed] ❌ Failed to reset to recent events:', error);
    } finally {
      isLoadingMore.value = false;
    }
  } else {
    // We're close to recent events, just smooth scroll to top
    console.log(`[KillFeed] 📜 Smooth scrolling to top (offset: ${currentWindowOffset.value})`);
    killFeedListRef.value.scrollTo({
      top: 0,
      behavior: 'smooth'
    });
  }
};

// Handle manual reconnection request from ConnectionBanner
const handleManualReconnect = () => {
  console.log('[KillFeed] Manual reconnect requested');
  // Clear any existing connection timeout
  if (connectionTimeout.value) {
    clearTimeout(connectionTimeout.value);
    connectionTimeout.value = null;
  }
  // Send reconnect request to main process
  if (window.logMonitorApi?.reconnectToServer) {
    window.logMonitorApi.reconnectToServer();
  }
};

// Handle stuck connection timeout
const handleConnectionTimeout = () => {
  console.warn('[KillFeed] Connection timeout - stuck in connecting state for over 10 seconds');
  
  // Check if we're still stuck in connecting state
  if (connectionStatus.value === 'connecting') {
    const timeSinceStart = Date.now() - connectionStartTime.value;
    console.log(`[KillFeed] Connection has been stuck for ${Math.round(timeSinceStart / 1000)}s`);
    
    // Force a status check or reconnection
    if (window.logMonitorApi?.checkConnectionStatus) {
      console.log('[KillFeed] Requesting connection status check');
      window.logMonitorApi.checkConnectionStatus();
    } else if (window.logMonitorApi?.reconnectToServer) {
      console.log('[KillFeed] Forcing reconnection due to timeout');
      // Change status to disconnected to show proper UI
      connectionStatus.value = 'disconnected';
      connectionAttempts.value = connectionAttempts.value + 1;
      // Trigger reconnection
      window.logMonitorApi.reconnectToServer();
    } else {
      // Fallback: just change status to error
      console.error('[KillFeed] No reconnection API available, marking as error');
      connectionStatus.value = 'error';
    }
  }
  
  connectionTimeout.value = null;
};

onMounted(async () => { // Make onMounted async
  // Get initial states synchronously FIRST
  await getInitialWindowStates();
  
  // Set initial connection timeout since app starts in 'connecting' state
  if (connectionStatus.value === 'connecting') {
    console.log('[KillFeed] Setting initial 10 second connection timeout');
    connectionStartTime.value = Date.now();
    connectionTimeout.value = setTimeout(handleConnectionTimeout, 10000);
  }
  
  // Listen to navigation events directly from event bus
  const cleanupNavListener = navigationEventBus.on('all', (event) => {
    if (event.type === 'navigate' || event.type === 'state-change') {
      console.log('[KillFeed] Received navigation event from bus:', event);
      // Force update of navigation state
      navButtonsKey.value++;
      
      // If the event has a section, verify our state matches
      if (event.section !== undefined && event.section !== currentSection.value) {
        console.warn('[KillFeed] State mismatch detected, forcing refresh');
        // Force a re-evaluation of computed properties
        nextTick(() => {
          navButtonsKey.value++;
        });
      }
    }
  });
  
  // Store cleanup function
  (window as any).__killFeedNavCleanup = cleanupNavListener;
  
  // Load saved event filter preference
  if (window.logMonitorApi && window.logMonitorApi.getEventFilter) {
    try {
      const savedFilter = await window.logMonitorApi.getEventFilter();
      eventFilter.value = savedFilter;
      console.log(`[KillFeed] Loaded event filter preference: ${savedFilter}`);
    } catch (error) {
      console.error(`[KillFeed] Error loading event filter preference:`, error);
      // Keep default 'all' if error
    }
  }
  
  // Load discovered categories and selected filters
  await loadDiscoveredCategories();
  await loadSelectedCategories();
  
  // 🔍 DEBUG: Test navigation system availability
  console.log('🔍 NAVIGATION SYSTEM DEBUG:', {
    hasWindow: typeof window !== 'undefined',
    hasElectronAPI: !!window.electronAPI,
    hasNavigation: !!(window.electronAPI && window.electronAPI.navigation),
    hasNavigationRequest: !!(window.electronAPI && window.electronAPI.navigation && window.electronAPI.navigation.request),
    electronAPIKeys: window.electronAPI ? Object.keys(window.electronAPI) : 'undefined',
    navigationKeys: (window.electronAPI && window.electronAPI.navigation) ? Object.keys(window.electronAPI.navigation) : 'undefined'
  });

  // Then proceed with setting up listeners and loading data
  Promise.all([
    checkAuthStatus(),
    checkOfflineMode(), // Check offline mode
    // Fetch resource path
    (async () => {
        try {
            if (window.logMonitorApi?.getResourcePath) {
                resourcePath.value = await window.logMonitorApi.getResourcePath();
                console.log(`[KillFeed] Resource path loaded: ${resourcePath.value}`);
            } else {
                 console.warn('[KillFeed] getResourcePath API not available.');
            }
        } catch (error) {
             console.error('[KillFeed] Error getting resource path:', error);
        }
    })(),
    loadSoundEffectsSetting(),
    (async () => { myHandle.value = (await window.logMonitorApi?.getLastLoggedInUser?.()) || ''; })(),
    // Add listener for auth status changes
    (() => {
      if (window.logMonitorApi?.onAuthStatusChanged) {
        const cleanup = window.logMonitorApi.onAuthStatusChanged((_event, status) => {
          console.log('[KillFeed] Received auth status update:', status);
          isAuthenticated.value = status.isAuthenticated;
        });
        cleanupFunctions.push(cleanup);
      } else {
        console.warn('[KillFeed] onAuthStatusChanged API not available.');
      }
    })(),
    // Add listener for connection status changes
    (() => {
      if (window.logMonitorApi?.onConnectionStatusChanged) {
        const cleanup = window.logMonitorApi.onConnectionStatusChanged((_event: any, status: string, attempts?: number, delay?: number) => {
          console.log('[KillFeed] Received connection status update:', status, 'attempts:', attempts, 'delay:', delay);
          
          // Clear existing timeout if any
          if (connectionTimeout.value) {
            clearTimeout(connectionTimeout.value);
            connectionTimeout.value = null;
          }
          
          connectionStatus.value = status as ConnectionStatus;
          if (attempts !== undefined) {
            connectionAttempts.value = attempts;
          }
          if (delay !== undefined) {
            nextReconnectDelay.value = delay;
          }
          
          // Set timeout if we're in connecting state
          if (status === 'connecting') {
            connectionStartTime.value = Date.now();
            console.log('[KillFeed] Starting 10 second connection timeout');
            connectionTimeout.value = setTimeout(handleConnectionTimeout, 10000);
          }
        });
        cleanupFunctions.push(cleanup);
      } else {
        console.warn('[KillFeed] onConnectionStatusChanged API not available.');
      }
    })(),
    // Add listener for stable game mode updates
    (() => {
      if (window.logMonitorApi?.onGameModeUpdate) {
        const cleanup = window.logMonitorApi.onGameModeUpdate((_event: IpcRendererEvent, mode: 'PU' | 'AC' | 'Unknown') => {
          console.log('[KillFeed] Received game mode update:', mode);
          currentGameMode.value = mode;
        });
        cleanupFunctions.push(cleanup);
      } else {
         console.warn('[KillFeed] onGameModeUpdate API not available.');
      }
    })(),
    // Add listener for Settings window status
    (() => {
      if (window.logMonitorApi?.onSettingsWindowStatus) {
        const cleanup = window.logMonitorApi.onSettingsWindowStatus((_event, status: { isOpen: boolean }) => {
          console.log('[KillFeed] Received settings window status update:', status);
          isSettingsActive.value = status.isOpen;
        });
        cleanupFunctions.push(cleanup);
      } else {
        console.warn('[KillFeed] onSettingsWindowStatus API not available.');
      }
    })(),
    // Navigation state is now managed by unified state management
    // Navigation state is now managed by unified state management
 ]).then(async () => {
    // Load persistent caches before loading events
    console.log('[KillFeed] Loading persistent caches...');
    loadPersistentCache();
    loadPersistentNpcCache();
    
    // Wait for definitions service to be ready before loading events
    console.log('[KillFeed] Waiting for definitions service to initialize...');
    await waitForDefinitionsReady();
    
    // Set up listener for definitions updates (from debug refresh buttons)
    if (window.logMonitorApi?.onIpcMessage) {
      const cleanup = window.logMonitorApi.onIpcMessage('definitions-updated', async () => {
        console.log('[KillFeed] Definitions updated, invalidating entity caches...');
        // Clear caches to force re-resolution with new definitions
        entityResolutionCache.value.clear();
        entityDisplayCache.value.clear();
        npcStatusCache.value.clear();
        
        // Re-resolve all visible entities
        if (allEvents.value.length > 0) {
          console.log('[KillFeed] Re-resolving entities with updated definitions...');
          await eagerResolveEventEntities(allEvents.value);
          console.log('[KillFeed] Entity re-resolution complete');
        }
      });
      cleanupFunctions.push(cleanup);
    }
    
    // Load events after checking auth, offline mode, caches, and definitions
    return loadKillEvents();
  });

 // Listen for events from local parsing and server filtering
 cleanupFunctions.push(
    window.logMonitorApi.onKillFeedEvent(async (_event, data: { event: KillEvent, source: 'server' | 'local', isNew?: boolean, announce?: boolean } | null) => {
      if (data === null) {
        // Handle signal to clear events
        console.log("Received signal to clear kill events.");
        allEvents.value = [];
        return;
      }

      // Declare variables needed outside the try block
      let killEvent: KillEvent | null = null;
      let wasNewEvent = false;

      try {
        // Ensure data has the expected structure { event, source }
        if (!data || typeof data !== 'object' || !('event' in data) || !('source' in data)) {
          console.error('Received invalid data structure in kill feed event handler:', data);
          return;
        }

        killEvent = data.event;

        // Validate the event object itself
        if (!killEvent || !killEvent.id || !killEvent.timestamp) {
          console.error('Received invalid kill event object:', killEvent);
          return;
        }

        // Update current player's ship if included
        if (killEvent.playerShip) {
          currentPlayerShip.value = killEvent.playerShip;
        }

        // entries that turned out to be this same moment leave the list
        const folded = new Set(killEvent.metadata?.mergedFrom);
        if (allEvents.value.some((ev) => folded.has(ev.id))) allEvents.value = allEvents.value.filter((ev) => !folded.has(ev.id));

        // Find existing event by ID in unified event array
        const existingIndex = allEvents.value.findIndex((ev: KillEvent) => ev.id === killEvent!.id);

        if (existingIndex !== -1) {
          // Existing event found - REPLACE it (e.g., local event gets server verification)
          console.log(`Updated existing event: ${killEvent.id}`);
          
          // Eager resolve entities for the updated event
          await eagerResolveEventEntities([killEvent]);
          
          const updatedEvents = [...allEvents.value];
          updatedEvents[existingIndex] = killEvent;
          allEvents.value = updatedEvents;
          
          // Trigger update animation
          const eventId = killEvent.id;
          recentlyUpdatedIds.value.add(eventId);
          setTimeout(() => recentlyUpdatedIds.value.delete(eventId), 1000);
        } else {
          // A re-read Game.log repeats old events: one further back than the rows on screen is not news.
          const at = timeOf(killEvent);
          if (data.isNew === false && allEvents.value.length > 0 && allEvents.value.every((ev) => at < timeOf(ev))) return;

          // Eager resolve entities for the new event BEFORE adding to display
          await eagerResolveEventEntities([killEvent]);
          
          // (the same event may have arrived again while its names were being resolved)
          const list = [killEvent, ...allEvents.value.filter((ev) => ev.id !== killEvent!.id)];
          const kept = trimLive(list, { atTop: isAtTop(), windowOffset: currentWindowOffset.value, searching: isUsingSearch.value, filtered: eventFilter.value !== 'all' || selectedCategories.value.length > 0 });
          allEvents.value = kept;
          // what was cut is saved on this PC and loads again on scrolling down
          if (kept.length < list.length) hasMoreEvents.value = true;
          wasNewEvent = true;

          // Sound only for what just happened, not for history
          if (data.announce) playKillSound(killEvent).catch((e) => console.error('[KillFeed] Sound failed:', e));
        }

      } catch (error) {
        console.error('Error processing kill feed event:', error);
      }

      // Only auto-scroll to top if user is already near the top
      if (killEvent && wasNewEvent && killFeedListRef.value) {
        const isNearTop = killFeedListRef.value.scrollTop < 100;
        if (isNearTop) {
          nextTick(() => {
            if (killFeedListRef.value) killFeedListRef.value.scrollTop = 0;
          });
        }
      }
    })
  );

  // Listen for log status updates
  cleanupFunctions.push(
    window.logMonitorApi.onLogStatus((_event, status) => {
      logStatus.value = status;

      // Check for player ship updates in status messages
      if (status.includes('Current ship:')) {
        const shipMatch = status.match(/Current ship: ([A-Z0-9_]+)/i);
        if (shipMatch && shipMatch[1]) {
          currentPlayerShip.value = shipMatch[1];
        }
      }
    })
  );

  // Set up search watcher using Vue's reactivity
  unwatchSearch = watch(searchQuery, (newQuery) => {
    debouncedSearch(newQuery);
  });


  // No longer need the cleanup for the interval
});

onUnmounted(() => {
  // Clean up search watcher
  if (unwatchSearch) {
    unwatchSearch();
  }
  
  // Clean up scroll listener
  if (killFeedListRef.value) {
    killFeedListRef.value.removeEventListener('scroll', handleScroll);
  }
  
  // Clean up connection timeout
  if (connectionTimeout.value) {
    clearTimeout(connectionTimeout.value);
    connectionTimeout.value = null;
  }
  
  // Clean up other listeners
  cleanupFunctions.forEach(cleanup => cleanup());
});

</script>

<template>
  <div class="kill-feed-container">
    <!-- Update Banner Container with matching background -->
    <div class="update-banner-container">
      <UpdateBanner />
    </div>
    
    <SignedOutNotice />

    <!-- Connection Status Banner -->
    <div class="connection-banner-container">
      <ConnectionBanner 
        :status="connectionStatus"
        :connection-attempts="connectionAttempts"
        :next-reconnect-delay="nextReconnectDelay"
        :hide-when-update-active="true"
        @reconnect="handleManualReconnect"
      />
    </div>
    
    <!-- Controls bar -->
    <!-- Controls bar - Removed Mode Toggle, Search takes full width -->
    <div class="controls-container full-width-search">
      <input
        v-model="searchQuery"
        placeholder="Search your feed"
        class="search-input"
        type="text"
      >
    </div>

    <!-- Status bar with Pips -->
    <div class="status-bar">
      <div class="status-badges-container">
        <!-- Event Filter Dropdown -->
        <el-select 
          v-model="eventFilter" 
          size="small"
          class="event-filter-select"
          placeholder="Filter events"
        >
          <el-option 
            label="All Events" 
            value="all"
          >
            <span style="display: flex; align-items: center; gap: 6px;">
              <el-icon size="14"><Connection /></el-icon>
              All Events
            </span>
          </el-option>
          <el-option 
            label="Local Events" 
            value="local"
          >
            <span style="display: flex; align-items: center; gap: 6px;">
              <el-icon size="14"><Monitor /></el-icon>
              Local Events
            </span>
          </el-option>
        </el-select>
        
        <!-- Category Filter Dropdown -->
        <el-popover 
          placement="bottom-start" 
          :width="300"
          trigger="click"
          v-if="Object.keys(discoveredCategories).length > 0"
        >
          <template #reference>
            <el-button 
              size="small" 
              class="category-filter-button"
              :type="selectedCategories.length > 0 ? 'primary' : 'default'"
            >
              <el-icon style="margin-right: 4px;"><Filter /></el-icon>
              Categories
              <span v-if="selectedCategories.length > 0" class="category-count">
                ({{ selectedCategories.length }})
              </span>
            </el-button>
          </template>
          
          <div class="category-filter-content">
            <div class="category-filter-header">
              <h4>Filter by Category</h4>
              <el-link 
                v-if="selectedCategories.length > 0"
                type="primary" 
                @click="clearCategoryFilters"
                :underline="false"
              >
                Clear All
              </el-link>
            </div>
            
            <div class="category-filter-list">
              <!-- Uncategorized option -->
              <div 
                class="category-filter-item"
                @click="toggleCategoryFilter('uncategorized')"
              >
                <el-checkbox 
                  :model-value="selectedCategories.includes('uncategorized')"
                  @click.stop
                >
                  <span class="category-name">
                    <el-icon style="margin-right: 4px;"><QuestionFilled /></el-icon>
                    Uncategorized
                  </span>
                </el-checkbox>
              </div>
              
              <!-- Discovered categories -->
              <div 
                v-for="category in Object.values(discoveredCategories)" 
                :key="category.id"
                class="category-filter-item"
                @click="toggleCategoryFilter(category.id)"
              >
                <el-checkbox 
                  :model-value="selectedCategories.includes(category.id)"
                  @click.stop
                >
                  <span class="category-name">
                    <span v-if="category.icon" class="category-icon">{{ category.icon }}</span>
                    {{ category.name }}
                    <span v-if="category.count" class="category-count-badge">{{ category.count }}</span>
                  </span>
                </el-checkbox>
              </div>
            </div>
          </div>
        </el-popover>
        
        <span :class="loginBadge.class">{{ loginBadge.text }}</span>
        <span :class="monitoringBadge.class">{{ monitoringBadge.text }}</span>
        <span v-if="modeBadge.text !== '?'" :class="modeBadge.class">{{ modeBadge.text }}</span>
      </div>
      <!-- Right-aligned Icon Buttons (Order: Wiki, Map, Org, Profile, Settings; Leaderboard stands before Org when it is in the menus) -->
      <div class="status-icons-container" :key="navButtonsKey">
        <div
          @click="openWiki"
          @keydown.enter.prevent="openWiki"
          @keydown.space.prevent="openWiki"
          role="button"
          tabindex="0"
          aria-label="Wiki"
          class="status-icon-button"
          :class="{ active: isWikiActive }"
          title="Wiki"
        >
          <el-icon><Reading /></el-icon>
        </div>
        <div
          @click="openMap"
          @keydown.enter.prevent="openMap"
          @keydown.space.prevent="openMap"
          role="button"
          tabindex="0"
          aria-label="Map"
          class="status-icon-button"
          :class="{ active: isMapActive }"
          title="Map"
        >
          <el-icon><MapLocation /></el-icon>
        </div>
        <div
          v-if="LEADERBOARD_IN_MENUS"
          @click="openLeaderboard"
          @keydown.enter.prevent="openLeaderboard"
          @keydown.space.prevent="openLeaderboard"
          role="button"
          tabindex="0"
          aria-label="Leaderboard"
          class="status-icon-button"
          :class="{ active: isLeaderboardActive }"
          title="Leaderboard"
        >
          <el-icon><Tickets /></el-icon>
        </div>
        <div
          @click="openOrg"
          @keydown.enter.prevent="openOrg"
          @keydown.space.prevent="openOrg"
          role="button"
          tabindex="0"
          aria-label="Org"
          class="status-icon-button"
          :class="{ active: isOrgActive }"
          title="Org"
        >
          <el-icon><OrgIcon /></el-icon>
        </div>
        <div
          @click="openProfile"
          @keydown.enter.prevent="openProfile"
          @keydown.space.prevent="openProfile"
          role="button"
          tabindex="0"
          aria-label="Profile"
          class="status-icon-button"
          :class="{ active: isProfileActive }"
          title="Profile"
        >
          <el-icon><User /></el-icon>
        </div>
        <div
          @click="openSettingsWindow"
          @keydown.enter.prevent="openSettingsWindow"
          @keydown.space.prevent="openSettingsWindow"
          role="button"
          tabindex="0"
          aria-label="Settings"
          class="status-icon-button"
          :class="{ active: isSettingsActive }"
          title="Settings"
        >
          <el-icon><Setting /></el-icon>
        </div>
      </div>
    </div>

    <!-- Event List Area -->
    <!-- Check for no events first (using currentEvents based on mode) -->
    <div v-if="!currentEvents.length" class="no-events">
      No events recorded yet
    </div>
    <!-- Then check for no matching search results -->
    <div v-else-if="!sortedFilteredEvents.length" class="no-events">
      No events match your search
    </div>
    <!-- Otherwise, render the list -->
    <!-- Apply flex/scroll properties to this wrapper div -->
    <div v-else class="kill-feed-scroll-area"
         ref="killFeedListRef"
         tabindex="0"
         style="outline: none;">
        <!-- No transition-group: it measured and moved every row for each new one, also while minimised. -->
        <div class="feed-items-container">
        <div v-for="item in items" :key="item.type === 'group' ? item.id : item.event.id" class="feed-item">
        <!-- Small events that came in a run: one row that opens -->
        <div v-if="item.type === 'group'" class="activity-item">
          <button class="row-button" :aria-expanded="openGroups.has(item.id)" @click="toggleGroup(item.id)">
            <FeedRow :kind="item.kind" :title="item.title" :detail="item.detail" :amount="item.amount" :time="formatTime(item.timestamp)" :count="item.items.length" :open="openGroups.has(item.id)" />
          </button>
          <template v-if="openGroups.has(item.id)">
            <FeedRow v-for="i in item.items" :key="i.event.id" nested v-bind="i.row" :time="formatTime(i.event.timestamp)" />
          </template>
        </div>
        <!-- A crash the ship survived -->
        <StoryEntry v-else-if="item.event.eventType === 'ship_bump'" :story="bumpStory(item.event, storyOptions)" :time="formatTime(item.event.timestamp)" @open="openEventDetails(item.event)" />
        <!-- One activity row -->
        <div v-else-if="item.row" class="activity-item" :class="{ updated: recentlyUpdatedIds.has(item.event.id) }">
          <FeedRow v-bind="item.row" :time="formatTime(item.event.timestamp)" />
        </div>
        <!-- A kill, death or ship loss -->
        <StoryEntry
          v-else
          :class="{ updated: recentlyUpdatedIds.has(item.event.id) }"
          :story="eventStory(item.event, storyOptions)"
          :time="formatTime(item.event.timestamp)"
          :private="item.event.visibility === 'private'"
          :pictures="shipPictures"
          :open="openChoices.get(item.event.id)"
          :at-top="isAtTop()"
          @toggle="openChoices.set(item.event.id, $event)"
          @open="openEventDetails(item.event)"
        />
       </div> <!-- End of v-for element -->
       </div>
       
       <!-- Loading indicator for infinite scroll -->
       <div v-if="isLoadingMore" class="loading-indicator">
         <div class="loading-spinner"></div>
         <span>Loading more events...</span>
       </div>
       
       <!-- Search status indicator -->
       <div v-if="isSearching" class="search-indicator">
         <div class="loading-spinner"></div>
         <span>Searching...</span>
       </div>
       
       <!-- End of events indicator -->
       <div v-if="!hasMoreEvents && currentEvents.length > 0 && !isLoadingMore" class="end-indicator">
         <span>{{ isUsingSearch ? 'No more search results' : 'All events loaded' }}</span>
       </div>
       
     <!-- The v-else-if conditions are handled earlier, this closes the v-else div -->
    </div>

    <!-- Stats section removed -->

    <!-- Window Position Indicator (subtle debug info) -->
    <div v-if="currentWindowOffset > 0" class="window-position-indicator">
      Viewing events {{ currentWindowOffset + 1 }} - {{ currentWindowOffset + currentEvents.length }}
    </div>

    <!-- Scroll to Top Button -->
    <button 
      v-if="showScrollToTop"
      @click="scrollToTop"
      class="scroll-to-top-button"
      :class="{ 'deep-history': currentWindowOffset > RESET_THRESHOLD }"
      :title="currentWindowOffset > RESET_THRESHOLD ? 'Reset to recent events' : 'Scroll to top'"
      :aria-label="currentWindowOffset > RESET_THRESHOLD ? 'Reset to recent events' : 'Scroll to top'">
      {{ currentWindowOffset > RESET_THRESHOLD ? '⟲' : '↑' }}
    </button>

  </div> <!-- Close kill-feed-container -->
</template>

<style scoped>
.status-badges-container {
  display: flex;
  flex-wrap: wrap;
  min-width: 0;
  gap: 8px;
  align-items: center;
}

/* Event Filter Dropdown - Element Plus Select */
.event-filter-select {
  width: 110px;
}

/* Style the Element Plus select to match app theme */
.event-filter-select :deep(.el-input__wrapper) {
  background-color: color-mix(in srgb, var(--th-panel, #1a1a1a) 80%, transparent);
  border-color: var(--th-line, rgba(163, 163, 163, 0.2));
  box-shadow: none;
}

.event-filter-select :deep(.el-input__inner) {
  color: var(--th-dim, rgb(163, 163, 163));
  font-size: 0.75rem;
  font-weight: 500;
}

.event-filter-select :deep(.el-input__wrapper:hover) {
  border-color: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 50%, transparent);
}

.event-filter-select :deep(.el-input__wrapper.is-focus) {
  border-color: var(--th-acc, rgb(99, 99, 247));
}

.event-filter-select :deep(.el-select__caret) {
  color: var(--th-dim, rgb(163, 163, 163));
}

.event-filter-select :deep(.el-select__placeholder) {
  color: var(--th-faint, rgba(163, 163, 163, 0.6));
}

/* Category Filter Button */
.category-filter-button {
  background-color: color-mix(in srgb, var(--th-panel, #1a1a1a) 80%, transparent) !important;
  border-color: var(--th-line, rgba(163, 163, 163, 0.2)) !important;
  color: var(--th-dim, rgb(163, 163, 163)) !important;
  font-size: 0.75rem;
  font-weight: 500;
  height: 32px;
  padding: 0 12px;
}

.category-filter-button:hover {
  border-color: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 50%, transparent) !important;
  background-color: color-mix(in srgb, var(--th-panel, #1a1a1a) 90%, transparent) !important;
}

.category-filter-button.el-button--primary {
  background-color: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 15%, transparent) !important;
  border-color: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 50%, transparent) !important;
  color: var(--th-acc, rgb(99, 99, 247)) !important;
}

.category-filter-button .category-count {
  margin-left: 4px;
  font-weight: 600;
}

/* Fix Element Plus dropdown selected item background */
:global(.el-select-dropdown) {
  background-color: var(--th-panel, #1a1a1a) !important;
  border: 1px solid var(--th-line, rgba(163, 163, 163, 0.2)) !important;
}

:global(.el-select-dropdown__item) {
  color: var(--th-dim, rgb(163, 163, 163)) !important;
  background-color: transparent !important;
}

:global(.el-select-dropdown__item:hover) {
  background-color: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 10%, transparent) !important;
}

:global(.el-select-dropdown__item.selected) {
  color: var(--th-acc, rgb(99, 99, 247)) !important;
  background-color: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 15%, transparent) !important;
  font-weight: 600;
}

:global(.el-select-dropdown__item.selected::after) {
  display: none; /* Remove the default checkmark if present */
}

/* Category Filter Popover Content */
.category-filter-content {
  background-color: var(--th-panel, #1a1a1a);
  color: var(--th-dim, rgb(163, 163, 163));
}

.category-filter-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--th-line, rgba(163, 163, 163, 0.1));
}

.category-filter-header h4 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--th-dim, rgb(163, 163, 163));
}

.category-filter-list {
  max-height: 300px;
  overflow-y: auto;
}

.category-filter-item {
  padding: 6px 8px;
  margin: 2px 0;
  border-radius: 4px;
  cursor: pointer;
  transition: background-color 0.2s;
}

.category-filter-item:hover {
  background-color: var(--th-line-soft, rgba(163, 163, 163, 0.1));
}

.category-filter-item .el-checkbox {
  width: 100%;
}

.category-filter-item .el-checkbox__label {
  width: 100%;
  color: var(--th-dim, rgb(163, 163, 163)) !important;
}

.category-name {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.category-icon {
  margin-right: 6px;
  font-size: 16px;
}

.category-count-badge {
  margin-left: auto;
  padding: 2px 6px;
  background-color: var(--th-line-soft, rgba(163, 163, 163, 0.2));
  border-radius: 10px;
  font-size: 11px;
  font-weight: 500;
}

/* Dark theme for dropdown menu matching app colors */
:global(.el-select-dropdown) {
  background-color: var(--th-panel, #1a1a1a) !important;
  border-color: var(--th-line, rgba(163, 163, 163, 0.2)) !important;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5) !important;
}

/* Dark theme for popover */
:global(.el-popover.el-popper) {
  background-color: var(--th-panel, #1a1a1a) !important;
  border-color: var(--th-line, rgba(163, 163, 163, 0.2)) !important;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5) !important;
}

:global(.el-popper__arrow::before) {
  background-color: var(--th-panel, #1a1a1a) !important;
  border-color: var(--th-line, rgba(163, 163, 163, 0.2)) !important;
}

:global(.el-select-dropdown__item) {
  color: var(--th-dim, rgb(163, 163, 163)) !important;
  font-size: 0.75rem !important;
  transition: all 0.2s ease !important;
}

:global(.el-select-dropdown__item:hover) {
  background-color: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 15%, transparent) !important;
  color: var(--th-acc, rgb(99, 99, 247)) !important;
}

:global(.el-select-dropdown__item.selected) {
  color: var(--th-acc, rgb(77, 77, 234)) !important;
  background-color: color-mix(in srgb, var(--th-acc, rgb(77, 77, 234)) 10%, transparent) !important;
  font-weight: 600 !important;
}

:global(.el-select-dropdown__item.selected:hover) {
  color: var(--th-acc, rgb(99, 99, 247)) !important;
  background-color: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 15%, transparent) !important;
}

/* Status as quiet words, like the state words on the Telemetry page. */
.feed-state { display: inline-flex; align-items: center; gap: 6px; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--th-faint, #858594); white-space: nowrap; }
.feed-state::before { content: ''; flex: none; width: 7px; height: 7px; background: currentColor; }
.feed-state.ok { color: #4ade80; }
.feed-state.warn { color: #fbbf24; }
.feed-state.mode { color: var(--th-acc-hi, #a5a5ff); }
.feed-state.mode::before { display: none; }
/* the narrowest window: closer set, so the words stay beside the icons */
@media (max-width: 479px) {
  .status-badges-container { gap: 6px; }
  .event-filter-select { width: 96px; }
  .feed-state { gap: 4px; letter-spacing: 0.04em; }
}

.status-bar {
  display: flex;
  padding: 8px 15px;
  background-color: var(--th-bg, #171717);  /* charcoal-900 */
  border-bottom: 1px solid var(--th-line, #262626);  /* charcoal-800 */
  justify-content: space-between;
  font-size: 0.8em;
  flex-shrink: 0;
  align-items: center;
}

/* Container for right-aligned icons */
.status-icons-container {
  display: flex;
  align-items: center;
  gap: 12px; /* Spacing between icons */
}
@media (max-width: 479px) { .status-icons-container { gap: 7px; } }

.status-icon-button {
  color: var(--th-dim, rgb(163, 163, 163));  /* charcoal-400 */
  font-size: 1.3em;
  cursor: pointer;
  transition: color 0.2s ease;
  display: flex;
  align-items: center;
}

.status-icon-button:focus-visible {
  outline: 2px solid var(--th-acc, rgb(99, 99, 247));
  outline-offset: 2px;
}

.status-icon-button:hover {
  color: var(--th-acc, rgb(99, 99, 247));  /* primary-500 */
}

.status-icon-button.active {
  color: var(--th-acc, rgb(99, 99, 247));  /* primary-500 */
  background-color: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 30%, transparent);
}
.kill-feed-container {
  display: flex;
  flex-direction: column;
  height: 100%; /* Use parent's full height */
  width: 100%;
  margin: 0;
  background-color: var(--th-panel, #1a1a1a);
  padding: 0;
  overflow: hidden;
  box-sizing: border-box;
  position: relative;
}

/* Ensure the Vue app root takes full height */
#app {
  height: 100vh;
  overflow: hidden;
}

.update-banner-container {
  background-color: var(--th-bg, #171717);
  flex-shrink: 0;
}

.connection-banner-container {
  background-color: var(--th-bg, #171717);
  flex-shrink: 0;
}

/* Controls container */
.controls-container {
  display: flex;
  padding: 12px 15px;
  background-color: var(--th-bg, #171717); /* charcoal-900 to match web content */
  border-bottom: 1px solid var(--th-line, #262626); /* charcoal-800 to match web content */
  flex-shrink: 0;
  align-items: center;
}

/* Mode Toggle Styles */
.mode-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0; /* Prevent the toggle from shrinking */
  padding-right: 8px;
}

.toggle-label {
  font-size: 0.85em;
  color: var(--th-dim, #999);
  transition: color 0.3s;
}

.toggle-label.active {
  color: var(--th-strong, #fff);
  font-weight: 600;
}

.toggle-button {
  position: relative;
  width: 42px;
  height: 20px;
  background-color: var(--th-raise, #333);
  border-radius: 12px;
  border: none;
  cursor: pointer;
  transition: background-color 0.3s;
  padding: 0;
}

.toggle-button.global-active {
  background-color: #2980b9; /* Blue for global mode */
}

.toggle-slider {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background-color: #e74c3c; /* Red for player mode */
  transition: transform 0.3s, background-color 0.3s;
}

.toggle-button.global-active .toggle-slider {
  transform: translateX(22px);
  background-color: var(--th-strong, #fff);
}

/* Search input takes available space */
.search-input {
  flex-grow: 1;
  padding: 8px 12px;
  background-color: var(--th-raise, #262626); /* charcoal-800 */
  border: 1px solid var(--th-line, #404040); /* charcoal-700 */
  color: var(--th-strong, white);
  border-radius: 4px;
  font-size: 0.9em;
}
.search-input:focus {
  outline: none;
  border-color: var(--th-acc, rgb(99, 99, 247)); /* primary-500 */
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 20%, transparent);
}
.search-input::placeholder {
  color: var(--th-faint, #777);
}

/* Ensure search input takes full width when toggle is removed */
.controls-container.full-width-search .search-input {
  width: 100%; /* Explicitly set width */
  flex-grow: 1; /* Keep flex-grow as well */
}

/* Status bar */
/* .status-bar styles moved up */

/* New Pip Styles */
.status-pips-container {
  display: flex;
  align-items: center;
  gap: 8px; /* Spacing between pips */
}

.status-pip {
  width: 20px; /* Adjust size as needed */
  height: 10px;
  border-radius: 3px; /* Rectangular pips */
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.7em;
  font-weight: bold;
  color: var(--th-strong, white);
  text-shadow: 1px 1px 1px rgba(0,0,0,0.5);
  line-height: 1; /* Ensure text fits vertically */
  overflow: hidden; /* Hide overflow text */
  white-space: nowrap; /* Prevent text wrapping */
}

.monitoring-pip { /* Only color, no text */
   width: 10px; /* Make monitoring pip smaller */
   border-radius: 50%; /* Make it round */
}

/* Pip Color States */
.status-green { background-color: #4caf50; }
.status-orange { background-color: #f39c12; }
.status-blue-pu { background-color: #3498db; }
.status-purple-ac { background-color: #9b59b6; }
.status-grey { background-color: #7f8c8d; }
.status-red { background-color: #e74c3c; } /* For errors if needed */


/* Stats section CSS removed */

/* Remove old log-status and status-indicator styles */
/*
.log-status { ... }
.status-indicator { ... }
.status-indicator.active { ... }
*/

/* Event List Area */
.no-events {
  color: var(--th-faint, #888);
  text-align: center;
  padding: 30px;
  font-style: italic;
  flex-grow: 1; /* Take remaining space */
}

.kill-feed-scroll-area {
  flex: 1 1 auto; /* Take remaining space in flex container */
  overflow-y: auto !important;
  overflow-x: hidden;
  min-height: 0;
  padding: 10px;
  box-sizing: border-box;
  position: relative;
  
  /* Enhanced scrolling behavior */
  scroll-behavior: smooth;
}

/* Visual indicators removed - clean production look */

/* Scrollbar styling */
.kill-feed-scroll-area::-webkit-scrollbar {
  width: 8px;
}

.kill-feed-scroll-area::-webkit-scrollbar-track {
  background: var(--th-panel, #222);
}

/* Make scrollbar thumb rectangular */
.kill-feed-scroll-area::-webkit-scrollbar-thumb {
  background-color: var(--th-raise, #444);
  border-radius: 0;
}

/* Subtle animation when pip appears (server confirmation) */
@keyframes subtle-pulse {
  0% {
    opacity: 0;
    transform: scale(0.8);
  }
  50% {
    opacity: 1;
    transform: scale(1.1);
  }
  100% {
    opacity: 0.8;
    transform: scale(1);
  }
} /* Gray */

.activity-item { background: var(--th-panel, #222); border-radius: 3px; overflow: hidden; }
.activity-item.updated { animation: highlight 1s ease-out; }
.row-button { display: block; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.row-button:hover { background: var(--th-raise, #2a2a2a); }
.row-button:focus-visible { outline: 2px solid var(--th-acc, rgb(99, 99, 247)); outline-offset: -2px; }

.avatar {
  margin-right: 6px;
  flex-shrink: 0;
}

/* The rows */
.feed-items-container {
  display: flex;
  flex-direction: column;
  gap: 5px; /* Reduced gap from 8px to 5px */
  padding-bottom: 100px; /* Increased padding from 20px to 100px to ensure all items are fully visible */
}

/* A new row fades in and nothing else moves: the feed is often open beside the game. */
.feed-item { min-width: 0; animation: feed-in 0.16s ease-out; }
@keyframes feed-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .feed-item { animation: none; } }

@keyframes highlight {
  0% { background-color: rgba(255, 255, 0, 0.3); } /* Start yellow highlight */
  100% { background-color: inherit; } /* Fade back to original */
}

/* Loading and status indicators */
.loading-indicator,
.search-indicator,
.end-indicator {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  color: var(--th-dim, #a1a1aa);
  font-size: 0.9em;
  gap: 8px;
}

.loading-spinner {
  width: 16px;
  height: 16px;
  border: 2px solid var(--th-line, #404040);
  border-top: 2px solid var(--th-acc, #6366f1);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}

.end-indicator {
  opacity: 0.7;
  font-style: italic;
}

.search-indicator {
  background-color: color-mix(in srgb, var(--th-acc, #6366f1) 10%, transparent);
  border-radius: 8px;
}

.loading-indicator {
  background-color: var(--th-line-soft, rgba(64, 64, 64, 0.1));
  border-radius: 8px;
}

/* Scroll to Top Button */
.scroll-to-top-button {
  position: fixed;
  bottom: 20px;
  right: 20px;
  width: 48px;
  height: 48px;
  background-color: var(--th-raise, #2a2a2a);
  border: 2px solid var(--th-line, #444);
  border-radius: 50%;
  color: var(--th-strong, #fff);
  font-size: 20px;
  font-weight: bold;
  cursor: pointer;
  transition: all 0.3s ease;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
}

.scroll-to-top-button:hover {
  background-color: var(--th-raise, #3a3a3a);
  border-color: var(--th-line, #666);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.4);
  transform: translateY(-2px);
}

.scroll-to-top-button:active {
  background-color: var(--th-panel, #1a1a1a);
  transform: translateY(0px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
}

/* Deep history state - indicates reset instead of scroll */
.scroll-to-top-button.deep-history {
  background-color: #3a2a0a;
  border-color: #6a5a1a;
  color: #ffd700;
}

.scroll-to-top-button.deep-history:hover {
  background-color: #4a3a1a;
  border-color: #8a7a2a;
  box-shadow: 0 6px 16px rgba(255, 215, 0, 0.2);
}

/* Window Position Indicator */
.window-position-indicator {
  position: fixed;
  top: 50%;
  right: 10px;
  transform: translateY(-50%);
  background-color: color-mix(in srgb, var(--th-raise, #2a2a2a) 90%, transparent);
  border: 1px solid var(--th-line, #444);
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 11px;
  color: var(--th-dim, #aaa);
  font-family: monospace;
  z-index: 999;
  pointer-events: none;
  opacity: 0.7;
  writing-mode: vertical-rl;
  text-orientation: mixed;
}

/* The feed stands on the dark of the telemetry pages, with square corners. */
.kill-feed-scroll-area { background: var(--th-bg, #0b0b0e); }
.feed-items-container { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; }
.activity-item { background: var(--th-panel, #131317); }
.story.updated { animation: highlight 1s ease-out; }
</style>
