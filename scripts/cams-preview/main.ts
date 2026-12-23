import { createApp } from 'vue';
import '../../src/telemetry/theme.css';
import Preview from './Preview.vue';
import { gearSet, wantedClasses } from '../../shared/telemetry/gear-set';

document.body.style.margin = '0';
// ?models=https://… : real models for the figures and guns
const models = new URLSearchParams(location.search).get('models');
if (models)
  (window as any).voidlogTelemetry = {
    gear: async (classes: string[]) => gearSet(new Map(Object.entries((await (await fetch(`${models}/api/gear-models?classes=${wantedClasses(classes).join(',')}`)).json()).items)) as Parameters<typeof gearSet>[0]),
    gearFile: async (name: string) => new Uint8Array(await (await fetch(`${models}/api/gear-models/f/${name}`)).arrayBuffer()),
  };

createApp(Preview).mount('#app');
