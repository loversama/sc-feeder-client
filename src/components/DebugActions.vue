<script setup lang="ts">
import { ref } from 'vue'
import SettingsCard from './settings/SettingsCard.vue'

const isLoading = ref<boolean>(false)
const statusMessage = ref<string>('')
const activeTab = ref<string>('system') // Default to system tab

// --- Debug Action Handlers ---
const handleResetSessions = async () => {
  isLoading.value = true;
  statusMessage.value = 'Resetting sessions...';
  try {
    const success = await window.logMonitorApi.resetSessions();
    statusMessage.value = success ? 'Sessions reset successfully.' : 'Failed to reset sessions.';
  } catch (error: any) {
    console.error('Error resetting sessions:', error);
    statusMessage.value = `Error resetting sessions: ${error.message}`;
  } finally {
    isLoading.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 5000);
  }
}

const handleResetEvents = async () => {
  isLoading.value = true;
  statusMessage.value = 'Resetting kill events...';
  try {
    const success = await window.logMonitorApi.resetEvents();
    statusMessage.value = success ? 'Kill events reset successfully.' : 'Failed to reset events.';
  } catch (error: any) {
    console.error('Error resetting events:', error);
    statusMessage.value = `Error resetting events: ${error.message}`;
  } finally {
    isLoading.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 5000);
  }
}

const handleRescanLog = async () => {
  isLoading.value = true;
  statusMessage.value = 'Rescanning log file... This may take a moment.';
  try {
    const success = await window.logMonitorApi.rescanLog();
    if (!success) {
       statusMessage.value = 'Failed to initiate log rescan.';
       setTimeout(() => { statusMessage.value = ''; }, 5000);
    } else {
        statusMessage.value = 'Log rescan initiated...';
    }
  } catch (error: any) {
    console.error('Error rescanning log:', error);
    statusMessage.value = `Error rescanning log: ${error.message}`;
    setTimeout(() => { statusMessage.value = ''; }, 5000);
  } finally {
    // Loading managed by main process
  }
}

// --- Update Simulation Handlers ---
const handleSimulateUpdate = () => {
  window.logMonitorApi.debugSimulateUpdateAvailable();
  statusMessage.value = 'Update simulation started - check main window for update notification!';
  setTimeout(() => { statusMessage.value = ''; }, 3000);
}

const handleSimulateDownload = () => {
  window.logMonitorApi.debugSimulateUpdateDownload();
  statusMessage.value = 'Simulating update download in main window...';
  setTimeout(() => { statusMessage.value = ''; }, 3000);
}

const handleSimulateError = () => {
  window.logMonitorApi.debugSimulateUpdateError();
  statusMessage.value = 'Simulated an update error in main window';
  setTimeout(() => { statusMessage.value = ''; }, 3000);
}

const handleStopSimulation = () => {
  window.logMonitorApi.debugResetUpdateSimulation();
  statusMessage.value = 'Update simulation stopped and reset';
  setTimeout(() => { statusMessage.value = ''; }, 3000);
}

const handleSimulateInstall = () => {
  // Trigger download first, which will automatically complete
  window.logMonitorApi.debugSimulateUpdateDownload();
  statusMessage.value = 'Simulating download then install in main window...';
  setTimeout(() => { statusMessage.value = ''; }, 3000);
}

const handleCheckForUpdate = () => {
  window.logMonitorApi.debugSimulateUpdateChecking();
  statusMessage.value = 'Simulating update check in main window...';
  setTimeout(() => { statusMessage.value = ''; }, 3000);
}

// --- Sound Test Handler ---
const handleTestSound = async () => {
  statusMessage.value = 'Testing sound playback...';
  try {
    // Try multiple sound formats in order of preference
    const soundFormats = ['mp3', 'm4a', 'wav'];
    let audioPlayed = false;
    
    for (const format of soundFormats) {
      if (audioPlayed) break;
      
      try {
        const soundUrl = new URL(`/sounds/kill-event.${format}`, window.location.href).href;
        console.debug(`[Sound Test] Attempting to play: ${soundUrl}`);
        
        // Create a new Audio instance
        const audio = new Audio(soundUrl);
        audio.volume = 0.5;
        
        // Test if the audio file exists
        await new Promise((resolve, reject) => {
          audio.addEventListener('canplaythrough', resolve, { once: true });
          audio.addEventListener('error', reject, { once: true });
          audio.load();
        });
        
        // Try to play the sound
        await audio.play();
        console.debug(`[Sound Test] Successfully played: kill-event.${format}`);
        statusMessage.value = `Sound test successful! Playing: kill-event.${format}`;
        audioPlayed = true;
      } catch (error: any) {
        console.debug(`[Sound Test] Failed to play ${format}:`, error.message);
        
        if (error.name === 'NotAllowedError') {
          statusMessage.value = 'Sound blocked by browser. Click anywhere then try again.';
          audioPlayed = true; // Don't try other formats
        }
      }
    }
    
    if (!audioPlayed) {
      statusMessage.value = 'No sound file found. Add kill-event.mp3/m4a/wav to /public/sounds/';
    }
  } catch (err: any) {
    console.error('[Sound Test] Error:', err);
    statusMessage.value = `Sound test error: ${err.message}`;
  } finally {
    setTimeout(() => { statusMessage.value = ''; }, 5000);
  }
};

// --- Definitions Refresh Handlers ---
const handleRefreshDefinitions = async () => {
  isLoading.value = true;
  statusMessage.value = 'Force refreshing definitions from server...';
  try {
    const success = await window.logMonitorApi.forceRefreshDefinitions();
    if (success) {
      statusMessage.value = 'Definitions refreshed successfully! Kill feed entities will update with new names.';
    } else {
      statusMessage.value = 'Failed to refresh definitions from server.';
    }
  } catch (error: any) {
    console.error('Error refreshing definitions:', error);
    statusMessage.value = `Error refreshing definitions: ${error.message}`;
  } finally {
    isLoading.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 8000);
  }
}

const handleRefreshNpcList = async () => {
  isLoading.value = true;
  statusMessage.value = 'Force refreshing NPC ignore list from server...';
  try {
    const success = await window.logMonitorApi.forceRefreshNpcList();
    if (success) {
      statusMessage.value = 'NPC ignore list refreshed successfully! Kill feed NPC tags will update.';
    } else {
      statusMessage.value = 'Failed to refresh NPC ignore list from server.';
    }
  } catch (error: any) {
    console.error('Error refreshing NPC list:', error);
    statusMessage.value = `Error refreshing NPC list: ${error.message}`;
  } finally {
    isLoading.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 8000);
  }
}

const handleRefreshBoth = async () => {
  isLoading.value = true;
  statusMessage.value = 'Force refreshing definitions and NPC ignore list...';
  try {
    const [defSuccess, npcSuccess] = await Promise.all([
      window.logMonitorApi.forceRefreshDefinitions(),
      window.logMonitorApi.forceRefreshNpcList()
    ]);
    
    if (defSuccess && npcSuccess) {
      statusMessage.value = 'Both definitions and NPC list refreshed successfully! Kill feed will update.';
    } else if (defSuccess) {
      statusMessage.value = 'Definitions refreshed successfully, but NPC list failed.';
    } else if (npcSuccess) {
      statusMessage.value = 'NPC list refreshed successfully, but definitions failed.';
    } else {
      statusMessage.value = 'Failed to refresh both definitions and NPC list.';
    }
  } catch (error: any) {
    console.error('Error refreshing both:', error);
    statusMessage.value = `Error refreshing: ${error.message}`;
  } finally {
    isLoading.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 8000);
  }
}

// --- Startup System Diagnostics ---
const diagnosticResults = ref<any>(null);
const startupDiagnosticResults = ref<any>(null);
const isRunningDiagnostic = ref<boolean>(false);

const handleStartupDiagnostic = async () => {
  isRunningDiagnostic.value = true;
  statusMessage.value = 'Running comprehensive startup diagnostics...';
  try {
    const result = await window.logMonitorApi.invoke('startup-diagnose');
    startupDiagnosticResults.value = result;
    
    if (result.errors.length === 0 && result.warnings.length === 0) {
      statusMessage.value = 'Startup system diagnostics: ALL PASSED';
    } else {
      statusMessage.value = `Startup diagnostics: ${result.errors.length} errors, ${result.warnings.length} warnings found`;
    }
  } catch (error: any) {
    console.error('Error running startup diagnostics:', error);
    statusMessage.value = `Startup diagnostic failed: ${error.message}`;
  } finally {
    isRunningDiagnostic.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 8000);
  }
}

const handleStartupTest = async () => {
  isRunningDiagnostic.value = true;
  statusMessage.value = 'Running comprehensive startup functionality test...';
  try {
    const result = await window.logMonitorApi.invoke('startup-test');
    
    if (result.success) {
      statusMessage.value = 'Startup functionality test completed successfully';
    } else {
      statusMessage.value = `Startup test failed: ${result.error}`;
    }
  } catch (error: any) {
    console.error('Error running startup test:', error);
    statusMessage.value = `Startup test failed: ${error.message}`;
  } finally {
    isRunningDiagnostic.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 8000);
  }
}

const handleGetStartupStatus = async () => {
  isRunningDiagnostic.value = true;
  statusMessage.value = 'Getting real-time startup status...';
  try {
    const status = await window.logMonitorApi.invoke('get-startup-status');
    
    console.log('Startup Status:', status);
    
    if (status.inSync) {
      statusMessage.value = `Startup status: Configured (${status.configStored}), OS Registered (${status.osRegistered}) - IN SYNC`;
    } else {
      statusMessage.value = `Startup status: Config (${status.configStored}) ≠ OS (${status.osRegistered}) - OUT OF SYNC`;
    }
  } catch (error: any) {
    console.error('Error getting startup status:', error);
    statusMessage.value = `Failed to get startup status: ${error.message}`;
  } finally {
    isRunningDiagnostic.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 5000);
  }
}

// --- Auto-Update System Diagnostics ---
const handleAutoUpdateDiagnostic = async () => {
  isRunningDiagnostic.value = true;
  statusMessage.value = 'Running comprehensive auto-update diagnostics...';
  try {
    const result = await window.logMonitorApi.invoke('autoupdate-diagnose');
    diagnosticResults.value = result;
    
    if (result.criticalIssues.length === 0 && result.errors.length === 0) {
      statusMessage.value = 'Auto-update diagnostics: ALL PASSED';
    } else {
      statusMessage.value = `Auto-update diagnostics: ${result.criticalIssues.length} critical, ${result.errors.length} errors, ${result.warnings.length} warnings`;
    }
  } catch (error: any) {
    console.error('Error running auto-update diagnostics:', error);
    statusMessage.value = `Auto-update diagnostic failed: ${error.message}`;
  } finally {
    isRunningDiagnostic.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 8000);
  }
}

const handleAutoUpdateTest = async () => {
  isRunningDiagnostic.value = true;
  statusMessage.value = 'Running comprehensive auto-update workflow test...';
  try {
    const result = await window.logMonitorApi.invoke('autoupdate-test');
    
    if (result.success) {
      statusMessage.value = 'Auto-update workflow test completed successfully - Check logs for detailed results';
    } else {
      statusMessage.value = `Auto-update test failed: ${result.error}`;
    }
  } catch (error: any) {
    console.error('Error running auto-update test:', error);
    statusMessage.value = `Auto-update test failed: ${error.message}`;
  } finally {
    isRunningDiagnostic.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 8000);
  }
}

const handleApplyAutoUpdateFixes = async () => {
  isRunningDiagnostic.value = true;
  statusMessage.value = 'Applying automated auto-update fixes...';
  try {
    const result = await window.logMonitorApi.invoke('autoupdate-fix');
    
    if (result.success) {
      statusMessage.value = `Auto-update fixes applied: ${result.applied.length} fixes successful`;
      if (result.applied.length > 0) {
        console.log('Applied fixes:', result.applied);
      }
    } else {
      statusMessage.value = `Auto-update fixes: ${result.applied.length} applied, ${result.failed.length} failed`;
      if (result.failed.length > 0) {
        console.error('Failed fixes:', result.failed);
      }
    }
  } catch (error: any) {
    console.error('Error applying auto-update fixes:', error);
    statusMessage.value = `Auto-update fix failed: ${error.message}`;
  } finally {
    isRunningDiagnostic.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 8000);
  }
}

const handleRunAllDiagnostics = async () => {
  isRunningDiagnostic.value = true;
  statusMessage.value = 'Running ALL system diagnostics (startup + auto-update)...';
  try {
    // Run both diagnostics in parallel
    const [startupResult, updateResult] = await Promise.all([
      window.logMonitorApi.invoke('startup-diagnose'),
      window.logMonitorApi.invoke('autoupdate-diagnose')
    ]);
    
    startupDiagnosticResults.value = startupResult;
    diagnosticResults.value = updateResult;
    
    const totalIssues = startupResult.errors.length + startupResult.warnings.length + 
                       updateResult.criticalIssues.length + updateResult.errors.length + updateResult.warnings.length;
    
    if (totalIssues === 0) {
      statusMessage.value = 'ALL DIAGNOSTICS PASSED: Startup Auto-Update ';
    } else {
      statusMessage.value = `System diagnostics completed with ${totalIssues} total issues found`;
    }
    
    console.log('Startup Diagnostic Results:', startupResult);
    console.log('Auto-Update Diagnostic Results:', updateResult);
    
  } catch (error: any) {
    console.error('Error running all diagnostics:', error);
    statusMessage.value = `Comprehensive diagnostic failed: ${error.message}`;
  } finally {
    isRunningDiagnostic.value = false;
    setTimeout(() => { statusMessage.value = ''; }, 10000);
  }
}
</script>

<template>
  <SettingsCard title="System actions" anchor="debug-actions" description="Diagnostics and data tools for testing. Some of them reset or clear data on this PC.">
  <div class="debug-container">
    <!-- Status Message -->
    <div 
      v-if="statusMessage" 
      class="status-message"
      :class="statusMessage.toLowerCase().includes('error') || statusMessage.toLowerCase().includes('failed')
        ? 'status-error'
        : 'status-info'"
    >
      {{ statusMessage }}
    </div>

    <!-- Tab Navigation -->
    <div class="tab-navigation">
      <div class="tab-buttons">
        <button 
          @click="activeTab = 'system'"
          :class="['tab-button', { 'tab-active': activeTab === 'system' }]"
        >
          System Tests
        </button>
        <button 
          @click="activeTab = 'data'"
          :class="['tab-button', { 'tab-active': activeTab === 'data' }]"
        >
          Data Actions
        </button>
        <button 
          @click="activeTab = 'updates'"
          :class="['tab-button', { 'tab-active': activeTab === 'updates' }]"
        >
          Update Testing
        </button>
        <button 
          @click="activeTab = 'advanced'"
          :class="['tab-button', { 'tab-active': activeTab === 'advanced' }]"
        >
          Advanced
        </button>
      </div>
    </div>

    <!-- Tab Content -->
    <div class="tab-content">

      <!-- System Tests Tab -->
      <div v-if="activeTab === 'system'" class="tab-panel">
        <!-- Comprehensive System Test -->
        <div class="section">
          <h4 class="section-title">
            <div class="section-indicator gold"></div>
            Production Readiness Check
          </h4>
          
          <div class="button-grid button-grid-1">
            <el-button 
              @click="handleRunAllDiagnostics" 
              :disabled="isRunningDiagnostic" 
              type="primary"
              class="debug-button mega-button"
              size="large"
            >
              <template #icon>
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                </svg>
              </template>
              RUN ALL DIAGNOSTICS (Startup + Auto-Update)
            </el-button>
          </div>
          
          <div class="guide-box mega-guide">
            <h5 class="guide-title">Before Production Deployment:</h5>
            <p class="guide-note">
              This comprehensive test verifies both startup and auto-update systems are ready for production.
              Results appear below and are logged to console for detailed analysis.
            </p>
            <div class="status-indicators">
              <div class="status-indicator" v-if="isRunningDiagnostic">
                <span class="status-spinner"></span>
                <span>Running comprehensive diagnostics...</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Startup System Diagnostics -->
        <div class="section">
          <h4 class="section-title">
            <div class="section-indicator purple"></div>
            Startup System
          </h4>
          
          <div class="button-grid button-grid-3">
            <el-button 
              @click="handleStartupDiagnostic" 
              :disabled="isRunningDiagnostic" 
              type="primary"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"></path>
                </svg>
              </template>
              Diagnose
            </el-button>
            
            <el-button 
              @click="handleStartupTest" 
              :disabled="isRunningDiagnostic" 
              type="success"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"></path>
                </svg>
              </template>
              Test
            </el-button>
            
            <el-button 
              @click="handleGetStartupStatus" 
              :disabled="isRunningDiagnostic" 
              type="info"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                </svg>
              </template>
              Status
            </el-button>
          </div>

          <!-- Startup Diagnostic Results Display -->
          <div v-if="startupDiagnosticResults" class="diagnostic-results">
            <h5 class="results-title">Startup Results:</h5>
            
            <div class="results-grid">
              <div class="result-section" :class="startupDiagnosticResults.isConfigured ? 'result-success' : 'result-error'">
                <span class="result-label">Configuration:</span>
                <span class="result-value">{{ startupDiagnosticResults.isConfigured ? 'Configured' : 'Not Configured' }}</span>
              </div>
              
              <div class="result-section" :class="startupDiagnosticResults.osRegistered ? 'result-success' : 'result-error'">
                <span class="result-label">OS Registration:</span>
                <span class="result-value">{{ startupDiagnosticResults.osRegistered ? 'Registered' : 'Not Registered' }}</span>
              </div>
              
              <div class="result-section" :class="startupDiagnosticResults.pathExists ? 'result-success' : 'result-error'">
                <span class="result-label">Path Valid:</span>
                <span class="result-value">{{ startupDiagnosticResults.pathExists ? 'Valid' : 'Invalid' }}</span>
              </div>
            </div>
            
            <div v-if="startupDiagnosticResults.errors.length > 0" class="result-errors">
              <h6 class="error-title">Errors:</h6>
              <ul class="error-list">
                <li v-for="error in startupDiagnosticResults.errors.slice(0, 3)" :key="error" class="error-item">{{ error }}</li>
              </ul>
            </div>
            
            <div v-if="startupDiagnosticResults.warnings.length > 0" class="result-warnings">
              <h6 class="warning-title">Warnings:</h6>
              <ul class="warning-list">
                <li v-for="warning in startupDiagnosticResults.warnings.slice(0, 2)" :key="warning" class="warning-item">{{ warning }}</li>
              </ul>
            </div>
          </div>
        </div>

        <!-- Auto-Update System Diagnostics -->
        <div class="section">
          <h4 class="section-title">
            <div class="section-indicator cyan"></div>
            Auto-Update System
          </h4>
          
          <div class="button-grid button-grid-3">
            <el-button 
              @click="handleAutoUpdateDiagnostic" 
              :disabled="isRunningDiagnostic" 
              type="primary"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"></path>
                </svg>
              </template>
              Diagnose
            </el-button>
            
            <el-button 
              @click="handleAutoUpdateTest" 
              :disabled="isRunningDiagnostic" 
              type="success"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14.828 14.828a4 4 0 01-5.656 0M9 10h1.586a1 1 0 01.707.293l2.414 2.414a1 1 0 00.707.293H15M9 10V9a2 2 0 012-2h2a2 2 0 012 2v1M9 10H5a2 2 0 00-2 2v6a2 2 0 002 2h14a2 2 0 002-2v-6a2 2 0 00-2-2h-4"></path>
                </svg>
              </template>
              Test
            </el-button>
            
            <el-button 
              @click="handleApplyAutoUpdateFixes" 
              :disabled="isRunningDiagnostic" 
              type="warning"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 100 4m0-4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 100 4m0-4v2m0-6V4"></path>
                </svg>
              </template>
              Apply Fixes
            </el-button>
          </div>

          <!-- Auto-Update Diagnostic Results Display -->
          <div v-if="diagnosticResults" class="diagnostic-results">
            <h5 class="results-title">Auto-Update Results:</h5>
            
            <div class="results-grid">
              <div class="result-section" :class="diagnosticResults.updateSystemHealth.canCheckUpdates ? 'result-success' : 'result-error'">
                <span class="result-label">Update Checks:</span>
                <span class="result-value">{{ diagnosticResults.updateSystemHealth.canCheckUpdates ? 'Working' : 'Failed' }}</span>
              </div>
              
              <div class="result-section" :class="diagnosticResults.buildConfiguration.installer === 'unknown' ? 'result-warning' : 'result-success'">
                <span class="result-label">Installer:</span>
                <span class="result-value">{{ diagnosticResults.buildConfiguration.installer.toUpperCase() }}</span>
              </div>
              
              <div class="result-section" :class="diagnosticResults.startupCompatibility.pathMismatch ? 'result-error' : 'result-success'">
                <span class="result-label">Startup Compat:</span>
                <span class="result-value">{{ diagnosticResults.startupCompatibility.pathMismatch ? 'Mismatch' : 'Compatible' }}</span>
              </div>
            </div>
            
            <div v-if="diagnosticResults.criticalIssues.length > 0" class="result-critical">
              <h6 class="critical-title">Critical Issues:</h6>
              <ul class="critical-list">
                <li v-for="issue in diagnosticResults.criticalIssues.slice(0, 2)" :key="issue" class="critical-item">{{ issue }}</li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      <!-- Data Actions Tab -->
      <div v-if="activeTab === 'data'" class="tab-panel">
        <!-- Log & Data Actions -->
        <div class="section">
          <h4 class="section-title">
            <div class="section-indicator orange"></div>
            Log & Data Management
          </h4>
          
          <div class="button-grid button-grid-3">
            <el-button 
              @click="handleResetSessions" 
              :disabled="isLoading" 
              type="warning"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
                </svg>
              </template>
              Reset Sessions
            </el-button>
            
            <el-button 
              @click="handleResetEvents" 
              :disabled="isLoading" 
              type="warning"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                </svg>
              </template>
              Clear Event Cache
            </el-button>
            
            <el-button 
              @click="handleRescanLog" 
              :disabled="isLoading" 
              type="info"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path>
                </svg>
              </template>
              Rescan Log File
            </el-button>
          </div>
          
          <div class="guide-box">
            <h5 class="guide-title">Data Management Tools:</h5>
            <ul class="guide-list">
              <li><strong>Reset Sessions:</strong> Clears all user session data</li>
              <li><strong>Clear Event Cache:</strong> Fixes location display issues</li>
              <li><strong>Rescan Log:</strong> Re-reads entire Game.log file</li>
            </ul>
          </div>
        </div>

        <!-- Definitions Refresh -->
        <div class="section">
          <h4 class="section-title">
            <div class="section-indicator green"></div>
            Entity Data Refresh
          </h4>
          
          <div class="button-grid button-grid-3">
            <el-button 
              @click="handleRefreshDefinitions" 
              :disabled="isLoading" 
              type="success"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
                </svg>
              </template>
              Refresh Definitions
            </el-button>
            
            <el-button 
              @click="handleRefreshNpcList" 
              :disabled="isLoading" 
              type="success"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                </svg>
              </template>
              Refresh NPC List
            </el-button>
            
            <el-button 
              @click="handleRefreshBoth" 
              :disabled="isLoading" 
              type="success"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
                </svg>
              </template>
              Refresh Both
            </el-button>
          </div>
          
          <div class="guide-box">
            <h5 class="guide-title">Entity Resolution Refresh:</h5>
            <p class="guide-note">
              Downloads latest entity mappings and NPC patterns from server. 
              Bypasses cache and forces fresh data download for improved kill feed accuracy.
            </p>
          </div>
        </div>
      </div>

      <!-- Update Testing Tab -->
      <div v-if="activeTab === 'updates'" class="tab-panel">
        <!-- Update System Simulation -->
        <div class="section">
          <h4 class="section-title">
            <div class="section-indicator blue"></div>
            Update System Simulation
          </h4>
          
          <div class="button-grid button-grid-3">
            <el-button 
              @click="handleCheckForUpdate" 
              type="info"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
                </svg>
              </template>
              Check for Update
            </el-button>
            
            <el-button 
              @click="handleSimulateUpdate" 
              type="primary"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path>
                </svg>
              </template>
              Simulate Update
            </el-button>
            
            <el-button 
              @click="handleSimulateDownload" 
              type="success"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M9 19l3 3m0 0l3-3m-3 3V10"></path>
                </svg>
              </template>
              Simulate Download
            </el-button>
          </div>
          
          <div class="button-grid button-grid-3">
            <el-button 
              @click="handleSimulateInstall" 
              type="warning"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"></path>
                </svg>
              </template>
              Simulate Install
            </el-button>
            
            <el-button 
              @click="handleSimulateError" 
              type="danger"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                </svg>
              </template>
              Simulate Error
            </el-button>
            
            <el-button 
              @click="handleStopSimulation" 
              type="info"
              class="debug-button"
            >
              <template #icon>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
                </svg>
              </template>
              Stop & Reset
            </el-button>
          </div>
          
          <div class="guide-box">
            <h5 class="guide-title">Update Simulation Guide:</h5>
            <ul class="guide-list">
              <li><strong>1. Check for Update:</strong> Simulates checking for updates</li>
              <li><strong>2. Simulate Update:</strong> Shows "update available" notification</li>
              <li><strong>3. Simulate Download:</strong> Shows download progress with realistic speed/size</li> 
              <li><strong>4. Simulate Install:</strong> Triggers download then install simulation</li>
              <li><strong>5. Simulate Error:</strong> Tests error handling and display</li>
              <li><strong>6. Stop & Reset:</strong> Clears all simulation state</li>
            </ul>
            <p class="guide-note">
              Watch the update notifications in the main window's top-right corner and the events window for real-time feedback!
            </p>
          </div>
        </div>
      </div>

      <!-- Advanced Tab -->
      <div v-if="activeTab === 'advanced'" class="tab-panel">
        <!-- Development Tools -->
        <div class="section">
          <h4 class="section-title">
            <div class="section-indicator red"></div>
            Development & Debug Tools
          </h4>
          
          <div class="guide-box warning-guide">
            <h5 class="guide-title">Advanced Debug Features</h5>
            <p class="guide-note">
              These tools are designed for development and advanced debugging. 
              Use with caution in production environments.
            </p>
          </div>
          
          <!-- Sound Testing -->
          <div class="section">
            <h4 class="section-title">
              <div class="section-indicator blue"></div>
              Sound System Testing
            </h4>
            
            <div class="button-grid button-grid-1">
              <el-button 
                @click="handleTestSound" 
                :disabled="isLoading" 
                type="primary"
                class="debug-button"
                size="large"
              >
                <template #icon>
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"></path>
                  </svg>
                </template>
                Test Kill Event Sound
              </el-button>
            </div>
            
            <div class="guide-box">
              <h5 class="guide-title">Sound Testing Guide:</h5>
              <ul class="guide-list">
                <li><strong>Supported formats:</strong> MP3, M4A, WAV</li>
                <li><strong>File location:</strong> /public/sounds/kill-event.[mp3|m4a|wav]</li>
                <li><strong>Volume:</strong> Set to 50% for testing</li>
              </ul>
              <p class="guide-note">
                If sound is blocked, click anywhere in the window first, then try again.
                The same sound will play when kill events occur in the feed.
              </p>
            </div>
          </div>
          
          <!-- Reserved for future advanced features -->
          <div class="placeholder-section">
            <h5 class="placeholder-title">More Coming Soon</h5>
            <p class="placeholder-text">
              Additional debugging features will be added here:
            </p>
            <ul class="placeholder-list">
              <li>Log level configuration</li>
              <li>Performance profiling</li>
              <li>Memory usage monitoring</li>
              <li>Network diagnostics</li>
              <li>Configuration editor</li>
            </ul>
          </div>
        </div>
      </div>

    </div>
  </div>
  </SettingsCard>
</template>

<style scoped>
/* Inside a SettingsCard: neutral buttons, the purple accent for the main action, red outline for resets. */
.debug-container > * + * { margin-top: 14px; }
.status-message { padding: 8px 12px; border-radius: 2px; font-size: 13px; }
.status-info { background: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 14%, transparent); border: 1px solid color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 35%, transparent); color: var(--th-acc-hi, #c7c7ff); }
.status-error { background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); color: #fca5a5; }

.tab-buttons { display: flex; flex-wrap: wrap; border-bottom: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); }
.tab-button { min-height: 36px; padding: 0 14px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--th-dim, #a1a1ae); font: inherit; font-size: 12.5px; font-weight: 600; white-space: nowrap; cursor: pointer; }
.tab-button:hover { color: var(--th-strong, #fff); }
.tab-button.tab-active { color: var(--th-strong, #fff); border-bottom-color: var(--th-acc, rgb(132, 132, 252)); }
.tab-panel > * + * { margin-top: 18px; }

.section > * + * { margin-top: 10px; }
.section-title { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--th-strong, #fff); font-size: 13.5px; font-weight: 600; }
.section-indicator { width: 3px; height: 14px; border-radius: 2px; background: var(--th-acc, rgb(132, 132, 252)); }
.section-indicator.red, .section-indicator.orange { background: #f87171; }

.button-grid { display: flex; flex-wrap: wrap; gap: 8px; }
.button-grid :deep(.el-button + .el-button) { margin-left: 0; }
.debug-button { --el-button-bg-color: transparent; --el-button-border-color: var(--th-line, rgba(255, 255, 255, 0.1)); --el-button-text-color: var(--th-text, #ececf1); --el-button-hover-bg-color: var(--th-raise, #1b1b21); --el-button-hover-border-color: var(--th-acc, rgb(132, 132, 252)); --el-button-hover-text-color: var(--th-strong, #fff); }
.debug-button.el-button--warning, .debug-button.el-button--danger { --el-button-bg-color: transparent; --el-button-border-color: rgba(239, 68, 68, 0.55); --el-button-text-color: #fca5a5; --el-button-hover-bg-color: #dc2626; --el-button-hover-border-color: #dc2626; }
.debug-button.is-disabled { opacity: 0.55; }
.debug-button :deep(svg) { width: 16px; height: 16px; }
.debug-button.mega-button { --el-button-bg-color: var(--th-acc, rgb(99, 99, 247)); --el-button-border-color: var(--th-acc, rgb(99, 99, 247)); --el-button-text-color: var(--th-strong, #fff); --el-button-hover-bg-color: var(--th-acc, rgb(132, 132, 252)); --el-button-hover-border-color: var(--th-acc, rgb(132, 132, 252)); max-width: 100%; height: auto; min-height: 36px; white-space: normal; text-align: left; }

.guide-box { padding: 10px 12px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; background: var(--th-panel, #0f0f13); font-size: 12.5px; color: var(--th-dim, #a1a1aa); }
.guide-title { margin: 0 0 4px; color: var(--th-text, #e5e7eb); font-size: 12.5px; font-weight: 600; }
.guide-note { margin: 0; }
.guide-list { margin: 0; padding-left: 18px; list-style: disc; }
.guide-list li + li { margin-top: 2px; }
.warning-guide { border-color: rgba(251, 191, 36, 0.35); }
.warning-guide .guide-title { color: #fbbf24; }
.status-indicators:empty { display: none; }
.status-indicator { display: flex; align-items: center; gap: 8px; margin-top: 6px; color: var(--th-acc-hi, #c7c7ff); }
.status-spinner { width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--th-line, #3f3f46); border-top-color: var(--th-acc, rgb(132, 132, 252)); animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.diagnostic-results { padding: 10px 12px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; background: var(--th-panel, #0f0f13); font-size: 12.5px; }
.diagnostic-results > * + * { margin-top: 8px; }
.results-title { margin: 0; color: var(--th-strong, #fff); font-size: 12.5px; font-weight: 600; }
.results-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 6px; }
.result-section { display: flex; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: 6px; background: var(--th-panel, #131317); border-left: 3px solid var(--th-line, #52525b); }
.result-section.result-success { border-left-color: #4ade80; }
.result-section.result-error { border-left-color: #f87171; }
.result-section.result-warning { border-left-color: #fbbf24; }
.result-label { color: var(--th-dim, #a1a1aa); }
.result-value { color: var(--th-strong, #fff); font-weight: 500; }
.critical-title, .error-title, .warning-title { margin: 0 0 4px; font-size: 12.5px; font-weight: 600; }
.critical-title, .error-title { color: #f87171; }
.warning-title { color: #fbbf24; }
.critical-list, .error-list, .warning-list { margin: 0; padding-left: 18px; list-style: disc; color: var(--th-text, #d4d4d8); }

.placeholder-section { padding: 12px; border: 1px dashed var(--th-line, #3f3f46); border-radius: 2px; color: var(--th-dim, #a1a1aa); font-size: 12.5px; }
.placeholder-title { margin: 0 0 4px; color: var(--th-text, #e5e7eb); font-weight: 600; }
.placeholder-text { margin: 0 0 6px; }
.placeholder-list { margin: 0; padding-left: 18px; list-style: disc; }
</style>
