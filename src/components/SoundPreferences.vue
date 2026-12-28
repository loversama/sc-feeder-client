<template>
  <SettingsCard title="Play event sounds" anchor="sounds">
    <template #action>
      <el-switch v-model="soundPreferences.enabled" aria-label="Play event sounds" @change="updatePreferences" />
    </template>
    <template #description>
      {{ soundPreferences.enabled ? 'Choose a sound for each kind of event. Purchases, places, travel and objectives are silent until you pick one.' : 'No sounds are played.' }}
    </template>

    <transition name="fade">
      <div v-if="soundPreferences.enabled" class="snd-list">
        <div v-for="(config, eventType) in eventTypes" :key="eventType" class="snd-row">
          <span class="snd-label">{{ config.label }}</span>

          <el-select
            v-model="soundPreferences.eventSounds[eventType].type"
            size="small"
            class="snd-type"
            :aria-label="`${config.label} sound`"
            @change="handleTypeChange(eventType)"
          >
            <el-option value="default" label="Default" />
            <el-option value="custom" label="Custom..." />
            <el-option value="none" label="None" />
          </el-select>

          <el-button
            v-if="soundPreferences.eventSounds[eventType].type === 'custom'"
            size="small"
            class="snd-file"
            :title="soundPreferences.eventSounds[eventType].path || 'Choose a sound file'"
            @click="selectCustomSound(eventType)"
          >
            <el-icon><Folder /></el-icon>
            <span class="snd-file__name">{{ getTruncatedFileName(soundPreferences.eventSounds[eventType].path) || 'Choose File' }}</span>
          </el-button>

          <div class="snd-vol">
            <el-slider
              v-model="soundPreferences.eventSounds[eventType].volume"
              :min="0"
              :max="1"
              :step="0.1"
              :show-tooltip="false"
              size="small"
              :aria-label="`${config.label} volume`"
              :disabled="soundPreferences.eventSounds[eventType].type === 'none'"
              @change="updatePreferences"
            />
            <span class="snd-pct">{{ Math.round((soundPreferences.eventSounds[eventType].volume || 0.5) * 100) }}%</span>
          </div>

          <el-button
            class="snd-play"
            size="small"
            circle
            :title="`Play ${config.label}`"
            :aria-label="`Play ${config.label}`"
            :disabled="soundPreferences.eventSounds[eventType].type === 'none'"
            @click="testSound(eventType)"
          >
            <el-icon><CaretRight /></el-icon>
          </el-button>
        </div>
      </div>
    </transition>
  </SettingsCard>
</template>

<script setup lang="ts">
import { ref, onMounted, watch, nextTick } from 'vue';
import { ElMessage } from 'element-plus';
import { CaretRight, Folder } from '@element-plus/icons-vue';
import SettingsCard from './settings/SettingsCard.vue';
import type { SoundPreferences, SoundConfig } from '../../shared/types';
import { SOUND_SETTINGS, withAllSounds } from '../../shared/feed-events';

// Debounce helper
function debounce<T extends (...args: any[]) => any>(func: T, wait: number): T {
  let timeout: NodeJS.Timeout;
  return ((...args: Parameters<T>) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => func(...args), wait);
  }) as T;
}

// Props
const props = defineProps<{
  modelValue?: boolean; // For backward compatibility with the old toggle
}>();

// Emits
const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  'preferences-updated': [preferences: SoundPreferences];
}>();

// Every sound setting (labels and defaults live with the sound rules)
const eventTypes = SOUND_SETTINGS;

// State
const soundPreferences = ref<SoundPreferences>(withAllSounds({ enabled: true, eventSounds: {} as SoundPreferences['eventSounds'] }));

// Load sound preferences on mount
onMounted(async () => {
  try {
    if (window.logMonitorApi?.getSoundPreferences) {
      const prefs = await window.logMonitorApi.getSoundPreferences();
      
      soundPreferences.value = withAllSounds(prefs);
      
      // Emit the enabled state for backward compatibility
      emit('update:modelValue', prefs.enabled);
    }
  } catch (error) {
    console.error('Failed to load sound preferences:', error);
  }
});

// Watch for external changes to the modelValue (backward compatibility)
watch(() => props.modelValue, (newValue) => {
  if (newValue !== undefined && newValue !== soundPreferences.value.enabled) {
    soundPreferences.value.enabled = newValue;
    updatePreferences();
  }
});

// Update preferences in the backend (with debouncing)
const updatePreferencesImmediate = async () => {
  try {
    if (window.logMonitorApi?.setSoundPreferences) {
      // Create a clean copy to avoid circular references
      // Ensure all volumes are valid numbers
      const ensureValidVolume = (vol: any): number => {
        const v = parseFloat(vol);
        return isNaN(v) ? 0.5 : Math.max(0, Math.min(1, v));
      };
      
      const prefsToSave = {
        enabled: Boolean(soundPreferences.value.enabled),
        eventSounds: Object.fromEntries(
          (Object.keys(eventTypes) as Array<keyof typeof eventTypes>).map((k) => {
            const c = soundPreferences.value.eventSounds[k];
            return [k, { type: c.type || 'default', path: c.path || eventTypes[k].default.path, volume: ensureValidVolume(c.volume) }];
          }),
        ) as SoundPreferences['eventSounds'],
      };
      
      console.log('Saving sound preferences:', prefsToSave);
      const result = await window.logMonitorApi.setSoundPreferences(prefsToSave);
      console.log('Save result:', result);
      
      if (result) {
        emit('update:modelValue', soundPreferences.value.enabled);
        emit('preferences-updated', soundPreferences.value);
      } else {
        console.warn('setSoundPreferences returned false');
      }
    }
  } catch (error) {
    console.error('Failed to update sound preferences:', error);
    // Don't show error message for every update
  }
};

// Debounced version for volume changes
const updatePreferences = debounce(updatePreferencesImmediate, 300);

// Handle sound type change
const handleTypeChange = async (eventType: keyof typeof eventTypes) => {
  const newType = soundPreferences.value.eventSounds[eventType].type;
  
  if (newType === 'custom') {
    // Check if we already have a custom path
    const currentPath = soundPreferences.value.eventSounds[eventType].path;
    if (!currentPath || currentPath.startsWith('kill-event')) {
      // Set a placeholder path so the button shows
      soundPreferences.value.eventSounds[eventType].path = '';
    }
    // Just update preferences to save the type change
    updatePreferencesImmediate();
  } else if (newType === 'default') {
    // Reset to default sound when switching back
    const defaultPath = getDefaultPathForEventType(eventType);
    soundPreferences.value.eventSounds[eventType].path = defaultPath;
    updatePreferencesImmediate();
  } else if (newType === 'none') {
    // Just update when setting to none
    updatePreferencesImmediate();
  }
};

// Helper to get default path for event type
const getDefaultPathForEventType = (eventType: keyof typeof eventTypes): string => {
  return eventTypes[eventType].default.path;
};


// Select custom sound file (with error messages for button click)
const selectCustomSound = async (eventType: keyof typeof eventTypes) => {
  try {
    if (!window.logMonitorApi?.selectSoundFile) {
      console.error('selectSoundFile API not available');
      return;
    }
    
    console.log('Opening file selector...');
    const filePath = await window.logMonitorApi.selectSoundFile();
    console.log('File selected:', filePath);
    
    if (filePath) {
      soundPreferences.value.eventSounds[eventType].path = filePath;
      soundPreferences.value.eventSounds[eventType].type = 'custom';
      
      try {
        await updatePreferencesImmediate();
        ElMessage.success('Custom sound selected');
      } catch (saveError) {
        console.error('Failed to save preferences:', saveError);
        // Still keep the selection even if save failed
      }
    } else {
      console.log('File selection cancelled');
      // User cancelled - check if they have no valid custom path
      if (!soundPreferences.value.eventSounds[eventType].path || 
          soundPreferences.value.eventSounds[eventType].path === '' ||
          soundPreferences.value.eventSounds[eventType].path.startsWith('kill-event')) {
        // Revert to default since they don't have a custom sound selected
        soundPreferences.value.eventSounds[eventType].type = 'default';
        const defaultPath = getDefaultPathForEventType(eventType);
        soundPreferences.value.eventSounds[eventType].path = defaultPath;
        updatePreferencesImmediate();
      }
    }
  } catch (error) {
    console.error('Failed to select sound file:', error);
    ElMessage.error('Failed to select sound file');
    // Revert on error
    soundPreferences.value.eventSounds[eventType].type = 'default';
    const defaultPath = getDefaultPathForEventType(eventType);
    soundPreferences.value.eventSounds[eventType].path = defaultPath;
    updatePreferencesImmediate();
  }
};

// Test sound playback
const testSound = async (eventType: keyof typeof eventTypes) => {
  const config = soundPreferences.value.eventSounds[eventType];
  if (config.type === 'none') return;
  
  let audio: HTMLAudioElement | undefined;
  
  try {
    if (config.type === 'custom' && config.path) {
      // For custom sounds, test through IPC
      const success = await window.logMonitorApi.testSound(config.path, config.volume);
      
      if (!success) {
        ElMessage.error('Failed to load sound file');
        return;
      }
      
      // If test was successful, play the sound
      const soundUrl = `file://${config.path}`;
      audio = new Audio(soundUrl);
      audio.volume = config.volume || 0.5;
    } else {
      // For default sounds, try multiple formats
      const formats = ['mp3', 'm4a', 'wav'];
      let audioCreated = false;

      for (const format of formats) {
        try {
          const soundPath = config.path;

          // Get the proper sound URL for both dev and production
          let soundUrl: string;
          try {
            const resourcePath = await window.logMonitorApi.getResourcePath();
            // Normalize path separators for file:// URLs (use forward slashes)
            const normalizedPath = resourcePath.replace(/\\/g, '/');
            // In production, use file:// protocol with resource path
            soundUrl = `file://${normalizedPath}/sounds/${soundPath}.${format}`;
            console.debug(`Testing production sound path: ${soundUrl}`);
          } catch (error) {
            // Fallback to development path if getResourcePath fails
            soundUrl = new URL(`/sounds/${soundPath}.${format}`, window.location.href).href;
            console.debug(`Testing development sound path: ${soundUrl}`);
          }

          audio = new Audio(soundUrl);
          audio.volume = config.volume || 0.5;

          // Test if the file exists
          await new Promise((resolve, reject) => {
            audio!.addEventListener('canplaythrough', resolve, { once: true });
            audio!.addEventListener('error', reject, { once: true });
            audio!.load();
          });

          audioCreated = true;
          break;
        } catch (e) {
          // Continue to next format
        }
      }

      if (!audioCreated) {
        ElMessage.error('Failed to play sound - file may be missing');
        return;
      }
    }
    
    if (audio) {
      await audio.play();
      ElMessage.success(`Testing ${eventTypes[eventType].label} sound`);
    }
  } catch (error) {
    console.error('Failed to play test sound:', error);
    ElMessage.error('Failed to play sound');
  }
};

// Get filename from path
const getFileName = (path: string): string => {
  if (!path || path === 'kill-event') return '';
  return path.split(/[/\\]/).pop() || path;
};

// Get truncated filename for display
const getTruncatedFileName = (path: string): string => {
  const fileName = getFileName(path);
  if (!fileName) return '';
  
  // Truncate to 16 characters total (including extension)
  if (fileName.length > 16) {
    return fileName.slice(0, 13) + '...';
  }
  
  return fileName;
};
</script>

<style scoped>
.fade-enter-active, .fade-leave-active { transition: opacity 0.2s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

/* One line per event: name | sound | volume | play. In a narrow card: name and play, then sound, then volume. */
.snd-row {
  display: grid;
  grid-template-columns: minmax(120px, 1fr) 124px minmax(150px, 1.2fr) 28px;
  grid-template-areas: 'label type vol play' '. file file .';
  align-items: center;
  gap: 6px 14px;
  padding: 8px 0;
}
.snd-row + .snd-row { border-top: 1px solid var(--th-line, #1b1b21); }
.snd-row:not(:has(.snd-file)) { grid-template-areas: 'label type vol play'; }
.snd-label { grid-area: label; min-width: 0; color: var(--th-strong, #fff); font-size: 13px; font-weight: 500; }
.snd-type { grid-area: type; width: 100%; }
.snd-file { grid-area: file; justify-self: start; max-width: 100%; }
.snd-file__name { margin-left: 6px; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.snd-vol { grid-area: vol; display: flex; align-items: center; gap: 10px; min-width: 0; }
.snd-vol .el-slider { flex: 1; min-width: 0; }
.snd-pct { flex: none; width: 36px; text-align: right; color: var(--th-dim, #a1a1aa); font-size: 12px; font-variant-numeric: tabular-nums; }
.snd-play { grid-area: play; margin: 0; }

@container (max-width: 520px) {
  .snd-row, .snd-row:not(:has(.snd-file)) {
    grid-template-columns: minmax(0, 1fr) 28px;
    grid-template-areas: 'label play' 'type type' 'file file' 'vol vol';
  }
  .snd-row:not(:has(.snd-file)) { grid-template-areas: 'label play' 'type type' 'vol vol'; }
  .snd-type { width: 160px; }
}
</style>
