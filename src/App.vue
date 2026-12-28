<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import Navigation from './components/Navigation.vue'
import KillFeedPage from './pages/KillFeedPage.vue'
import ControlsPage from './pages/ControlsPage.vue'
import SpendingPage from './pages/SpendingPage.vue'
import TelemetryButton from './components/TelemetryButton.vue'
import MapSharePrompt from './components/MapSharePrompt.vue'
import PartyNotice from './components/PartyNotice.vue'

const MAIN_TABS = [
  { id: 'kill-feed', label: 'Feed' },
  { id: 'spending', label: 'Spending' },
  { id: 'controls', label: 'Controls' },
]

// Window controls are now handled by custom-electron-titlebar

// --- Page Navigation ---
const activePage = ref<string>('kill-feed') // Default page

onMounted(async () => {
  try {
    let lastPage = await window.logMonitorApi.getLastActivePage()
    // Default to kill-feed if the last page was the removed settings page
    if (lastPage === 'settings') {
      lastPage = 'kill-feed';
      window.logMonitorApi.setLastActivePage('kill-feed'); // Update stored preference
    }
    if (lastPage) {
      activePage.value = lastPage
    }
  } catch (error) {
    console.error('Failed to get last active page:', error)
  }
})

const changePage = (page: string) => {
  // Prevent changing to the removed settings page
  if (page === 'settings') {
    console.warn("Attempted to navigate to removed 'settings' page. Ignoring.");
    return;
  }
  activePage.value = page
  window.logMonitorApi.setLastActivePage(page)
    .catch(error => console.error('Failed to save active page preference:', error))
}

// Listener for page change requests from the main process (via tray menu)
const handlePageChange = (_event: Electron.IpcRendererEvent, page: unknown) => {
  // Prevent changing to the removed settings page via IPC
  if (page && typeof page === 'string' && page !== 'settings') {
    changePage(page);
  } else if (page === 'settings') {
     console.warn("Received request to change to removed 'settings' page via IPC. Ignoring.");
  }
};

onMounted(() => {
  try {
    window.ipcRenderer.on('change-page', handlePageChange);
    console.log('Page change listener added.');
  } catch (err) {
    console.error('Error setting up page change listener:', err);
  }
});

onUnmounted(() => {
  try {
    window.ipcRenderer.removeListener('change-page', handlePageChange);
    console.log('Page change listener removed.');
  } catch (err) {
    console.error('Error removing page change listener:', err);
  }
  try {
     window.logMonitorApi.removeAllListeners();
     console.log('Called removeAllListeners.');
  } catch (err) {
     console.error('Error calling removeAllListeners:', err);
  }
});
</script>

<template>
  <div class="flex flex-col h-screen w-screen overflow-hidden bg-theme-bg-dark text-theme-text-light">
    <!-- Header with Navigation -->
    <div class="header-container">
      <Navigation :activePage="activePage" @change-page="changePage" />
    </div>

    <!-- Main tabs -->
    <div class="main-tabs" role="tablist">
      <button
        v-for="t in MAIN_TABS"
        :key="t.id"
        role="tab"
        class="main-tab"
        :class="{ active: activePage === t.id || (t.id === 'kill-feed' && !MAIN_TABS.some((m) => m.id === activePage)) }"
        @click="changePage(t.id)"
      >{{ t.label }}</button>
      <TelemetryButton />
    </div>

    <PartyNotice />
    <MapSharePrompt />

    <!-- Page content -->
    <main class="flex-1 min-h-0">
      <!-- The feed stays mounted (keeps its listeners and scroll position) while another tab is open -->
      <ControlsPage v-if="activePage === 'controls'" />
      <SpendingPage v-else-if="activePage === 'spending'" />
      <KillFeedPage v-show="activePage !== 'controls' && activePage !== 'spending'" />
    </main>
  </div>
</template>

<style>
/* Main tabs (Feed / Controls) */
.main-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 6px 12px 0;
  border-bottom: 1px solid var(--th-line, #272727);
  background: var(--color-theme-bg-dark);
}
.main-tab {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: .04em;
  text-transform: uppercase;
  color: var(--th-faint, #8a8a8a);
  background: none;
  border: 0;
  border-bottom: 2px solid transparent;
  padding: 6px 12px 7px;
  cursor: pointer;
}
.main-tab:hover { color: var(--th-text, #e5e7eb); }
.main-tab.active { color: var(--th-strong, #fff); border-bottom-color: var(--th-acc, rgb(99, 99, 247)); }

/* Header layout */
.header-container {
  position: relative;
  display: flex;
  align-items: center;
}


/* Make the title bar draggable */
.nav-container {
    height: 84px !important;
    border-bottom: 1px solid var(--th-line, #272727);
}

.app-title.cet-drag-region {
  top: 15px;
  left: 8px;
  margin-bottom: 20px;
  height: 75px;
}

.cet-container {
  position: relative !important;
  top: 0 !important;
  bottom: 0;
  overflow: auto;
  z-index: 1;
}

.cet-drag-region {
  z-index: 1 !important;
}
    
/* The window buttons in the top right corner, at the usual caption height, not centred in the 84 px header. */
.cet-titlebar { height: 32px !important; pointer-events: none; }
.cet-titlebar .cet-window-controls { pointer-events: auto; height: 32px; }
.cet-titlebar .cet-control-icon { height: 32px; }
.cet-menubar {
  display: none !important;
}

.cet-icon {
  display: none !important;
}

.title-bar {
  -webkit-app-region: drag;
  user-select: none;
}

.window-controls {
  -webkit-app-region: no-drag;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: 100%;
  padding: 0 0.5rem;
}

.window-controls button,
.title-bar .flex-grow a {
  -webkit-app-region: no-drag;
}

.window-controls button {
  background: transparent;
  border: none;
  border-radius: 0.25rem;
  padding: 0.25rem 0.5rem;
  color: var(--color-theme-text-light);
  transition: background-color 0.2s ease;
}

.window-controls button:hover {
  background-color: rgba(255, 255, 255, 0.1);
}

.window-controls button.close-button:hover {
  background-color: rgb(220, 38, 38);
  color: var(--color-theme-text-white);
}

::-webkit-scrollbar {
  width: 0.5rem;
  height: 0.5rem;
}

::-webkit-scrollbar-track {
  background-color: var(--color-theme-bg-dark);
}

::-webkit-scrollbar-thumb {
  background-color: var(--color-theme-bg-panel);
  border-radius: 0.25rem;
  border: 1px solid var(--color-theme-border);
}

::-webkit-scrollbar-thumb:hover {
  background-color: var(--color-theme-border);
}

body {
  margin: 0;
}
</style>
