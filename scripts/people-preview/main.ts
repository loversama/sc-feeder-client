import { createApp } from 'vue';
import '../../src/telemetry/theme.css';
import Preview from './Preview.vue';
import { gearSet, wantedClasses } from '../../shared/telemetry/gear-set';

document.body.style.margin = '0';
// ?models=https://… : real models for the figures and guns
const models = new URLSearchParams(location.search).get('models');
const get = async (path: string) => (await fetch(`${models}/api/gear-models${path}`));
/** The rest of the bridge answers nothing: `on…` hands back a way to stop listening. */
const silent = (name: string) => (name.startsWith('on') ? () => () => {} : async () => undefined);
if (models)
  (window as any).voidlogTelemetry = new Proxy(
    {
      gear: async (classes: string[]) => gearSet(new Map(Object.entries((await (await get(`?classes=${wantedClasses(classes).join(',')}`)).json()).items)) as Parameters<typeof gearSet>[0]),
      gearFile: async (name: string) => new Uint8Array(await (await get(`/f/${name}`)).arrayBuffer()),
    } as Record<string, unknown>,
    { get: (own, name) => (typeof name === 'string' ? (own[name] ?? silent(name)) : undefined) },
  );

createApp(Preview).mount('#app');
