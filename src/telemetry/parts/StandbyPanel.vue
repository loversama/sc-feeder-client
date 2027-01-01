<script setup lang="ts">
/** What the page shows when there is nothing live: why, and the one thing to do about it. */
import { computed, ref } from 'vue';
import ShipScope from './ShipScope.vue';
import CfgByHand from '../../components/CfgByHand.vue';
import { agoText, clockTime, eventView, IC, isNoiseEvent } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';
import { PASSPHRASE_WAITING } from '../../../shared/telemetry/page-types';

const { state, frame, events, now, person, personStatus, openPerson } = useTelemetry();

type Info = { title: string; text: string; action?: { label: string; run: () => unknown }; shares?: boolean };
const busy = ref(false);
const note = ref('');
const run = async (fn: () => unknown) => {
  busy.value = true;
  note.value = '';
  try {
    await fn();
  } finally {
    busy.value = false;
  }
};
const invoke = (ch: string, ...a: unknown[]) => window.logMonitorApi.invoke(ch, ...a) as Promise<any>;
/** The instructions for doing it by hand: because the player asked, or because the file was not written. */
const byHand = ref<{ paths?: string[]; why?: 'read-only' | 'refused' } | null>(null);
const enableCfg = () =>
  run(async () => {
    const r = await invoke('telemetry:enable-user-cfg');
    const not = (r?.results ?? []).filter((x: any) => x.byHand);
    if (r?.ok && !not.length) note.value = 'Done. Now start the game.';
    else byHand.value = { paths: r?.ok ? not.map((x: any) => x.path) : undefined, why: !r?.ok || not.some((x: any) => x.why === 'refused') ? 'refused' : 'read-only' };
  });
const openByHand = () =>
  run(async () => {
    // our own switch: without it the line in the file would change nothing here
    await invoke('telemetry:set-settings', { telemetryEnabled: true });
    byHand.value = {};
  });
/** Game closed: our switch and the game's, in one press. */
const turnBothOn = async () => {
  await invoke('telemetry:set-settings', { telemetryEnabled: true });
  await enableCfg();
};
/** The switch in the running game; it acts at once. */
const IN_GAME = 'In the game: Options > Comms, FOIP, VR & Head Tracking > Game Telemetry = Yes. This page connects by itself.';
const turnOn = () => run(() => invoke('telemetry:set-settings', { telemetryEnabled: true }));
const settings = { label: 'Open settings', run: () => window.logMonitorApi.openSettingsWindow?.() };

const info = computed<Info>(() => {
  const name = person.value?.username ?? '';
  const back = { label: 'Back', run: () => openPerson(null) };
  const party = !person.value?.org;
  const cfgOff = frame.value?.setup.cfgEnabled === false;
  const noPass = frame.value?.setup.passphrase === false;
  const running = !!frame.value?.setup.gameRunning;
  const both = { label: 'Turn on telemetry', run: turnBothOn };
  const inGame: Info = { title: 'Switch telemetry on in the game', text: IN_GAME };
  const passWait: Info = { title: "Waiting for the game's passphrase", text: 'Telemetry is on. The game saves its passphrase by itself; this page connects as soon as it has.' };
  const firstStart = !events.value.length;
  // without the folder there is no passphrase and no log: waiting would never end
  if (running && frame.value?.setup.folderFound === false && (state.value === 'game-off' || state.value === 'passphrase')) {
    return { title: 'Star Citizen folder not found', text: 'Choose the folder that contains LIVE, PTU and so on. This page connects by itself then.', action: { label: 'Choose', run: () => run(() => invoke('channels:select-root')) } };
  }
  switch (state.value) {
    case 'loading':
      return { title: '', text: '' };
    case 'broken':
      return { title: 'Telemetry did not start', text: 'Restart VOIDLOG.GG. If it happens again, the log file in Settings says why.' };
    case 'off':
      return !running && cfgOff
        ? { title: 'Telemetry is switched off', text: 'One button, then start the game.', action: both, shares: firstStart }
        : { title: 'Telemetry is switched off', text: 'Turn it on and this page fills in as soon as you are in the game.', action: { label: 'Turn on telemetry', run: turnOn } };
    case 'no-game':
      return cfgOff
        ? { title: 'One switch before you fly', text: "Star Citizen's telemetry is off. Turn it on here, then start the game.", action: both, shares: firstStart }
        : { title: 'Star Citizen is not running', text: 'This page comes alive on its own once you are in the game.' };
    case 'game-off':
      if (cfgOff) return inGame;
      return noPass ? passWait : { title: 'Waiting for your character', text: 'Star Citizen is running. Telemetry starts when your character is in the world.' };
    case 'passphrase':
      if (cfgOff) return inGame;
      // a refusal is only worth telling about once it has gone on (see PassphraseChoice)
      if (noPass || !frame.value?.setup.error || frame.value.setup.error === PASSPHRASE_WAITING) return passWait;
      return { title: 'The game refused the connection', text: frame.value.setup.error, action: settings };
    case 'spawning':
      return { title: 'Connected to the game', text: 'Your instruments show here when your character is in the world.' };
    case 'person-waiting':
      return { title: `Opening ${name}`, text: 'Getting the latest from VOIDLOG.GG.' };
    case 'person-gone':
      return { title: `${name} is not live`, text: party ? 'They left the game or the party, or stopped sharing.' : 'They left the game or stopped sharing. Their instruments come back on their own.', action: back };
    case 'person-denied':
      return { title: `No access to ${name}`, text: 'Telemetry is shared inside an organization. Sign in with an account that belongs to theirs.', action: back };
    case 'person-offline':
      return { title: 'VOIDLOG.GG does not answer', text: `${name}'s telemetry comes from the website. Trying again every few seconds.`, action: back };
    case 'person-error':
      return { title: 'VOIDLOG.GG answered with an error', text: `${name}'s telemetry could not be read${(personStatus.value ?? 0) >= 400 ? ` (error ${personStatus.value})` : ''}. Trying again every few seconds.`, action: back };
    default:
      return { title: '', text: '' };
  }
});
const recent = computed(() => events.value.filter((e) => !isNoiseEvent(e) && !/telemetry_(lost|started)/.test(e.type)).slice(0, 6).map(eventView));
</script>

<template>
  <div class="sb th-frame" :class="{ quiet: state === 'loading' }">
    <div v-if="byHand && !person" class="hand">
      <CfgByHand :key="`${byHand.why}${byHand.paths}`" :paths="byHand.paths" :why="byHand.why" @close="byHand = null" />
    </div>
    <div v-else class="c">
      <div class="dial"><ShipScope :hull="null" :shields="null" /><svg class="tl-ic" viewBox="0 0 24 24"><path :d="person ? IC.user : IC.ship" /></svg></div>
      <div class="t">
        <h2 class="th-heading">{{ info.title }}</h2>
        <p>{{ info.text }}</p>
        <p v-if="note" class="note" role="status">{{ note }}</p>
        <p v-if="info.shares" class="who">Your sharing settings stay as they are.</p>
        <button v-if="info.action" type="button" class="go" :disabled="busy" @click="info.action.run()">{{ info.action.label }}</button>
        <button v-if="!person && frame?.setup.cfgEnabled === false" type="button" class="by" :disabled="busy" @click="openByHand">Set it up by hand</button>
        <div v-if="!person && recent.length" class="last">
          <span class="tl-k">Last session</span>
          <div v-for="e in recent" :key="e.key" :class="e.severity"><time>{{ clockTime(e.at) }}</time><span>{{ e.text }}</span><em>{{ agoText(now, e.at) }} ago</em></div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sb { flex: 1; min-height: 0; container: sb / size; overflow: auto; background: radial-gradient(60% 70% at 50% 50%, color-mix(in srgb, var(--tl-acc) 7%, transparent), transparent), var(--tl-panel); border: 1px solid var(--tl-line); clip-path: var(--th-clip, none); }
.quiet .t { visibility: hidden; }
.c { min-height: 100%; display: grid; grid-template-columns: auto minmax(0, 46ch); align-items: center; justify-content: center; gap: clamp(24px, 6cqw, 110px); padding: 24px; }
.dial { position: relative; width: clamp(170px, min(56cqh, 34cqw), 620px); opacity: 0.75; }
.dial .tl-ic { position: absolute; inset: 0; margin: auto; width: 26%; height: 26%; stroke-width: 0.9; color: var(--tl-acc); }
h2 { margin: 0; font-family: var(--th-face-title, inherit); font-size: clamp(20px, 2.4cqw, 38px); line-height: 1.15; font-weight: 700; color: var(--tl-strong); text-wrap: balance; }
p { margin-top: 8px !important; color: var(--tl-dim); font-size: clamp(13.5px, 1.1cqw, 18px); }
.note { color: var(--tl-strong); }
.who { font-size: 12.5px; }
.go { display: inline-block; margin-top: 18px !important; padding: 9px 20px !important; background: var(--tl-acc) !important; color: var(--tl-on-acc) !important; font-weight: 700 !important; font-size: 14px !important; }
.by { display: inline-block; margin: 18px 0 0 12px !important; color: var(--tl-dim) !important; font-size: 13px !important; text-decoration: underline; text-underline-offset: 3px; }
.by:hover { color: var(--tl-strong) !important; }
.hand { min-height: 100%; display: grid; grid-template-columns: minmax(0, 76ch); justify-content: center; align-content: center; padding: 16px; }
.go:hover { background: var(--tl-acc-hi) !important; }
.go:disabled { opacity: 0.5; cursor: default; }
.last { margin-top: 28px; border-top: 1px solid var(--tl-line); padding-top: 12px; font-size: 12.5px; }
.last > div { display: grid; grid-template-columns: 42px minmax(0, 1fr) auto; gap: 8px; padding: 4px 0; color: var(--tl-text); }
.last time, .last em { font-style: normal; color: var(--tl-faint); }
.last .alert span { color: var(--tl-bad); }
@container sb (max-width: 620px) or (max-aspect-ratio: 1/1) {
  .c { grid-template-columns: minmax(0, 46ch); justify-items: center; text-align: center; align-content: center; }
  .dial { width: min(64cqw, 44cqh); }
  .last { text-align: left; }
}
</style>
