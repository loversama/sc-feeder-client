<script setup lang="ts">
/**
 * The sign-in window. Discord goes through the player's own browser, email and password stay in here, and the app works
 * without an account. Always in VOIDLOG's own colours, whatever look the other windows wear.
 */
import { computed, nextTick, onUnmounted, reactive, ref } from 'vue';
import { signInWords, type SignInReason, type SignInResult } from '../../shared/sign-in-words';

type Step = 'start' | 'email' | 'browser' | 'done';
const api = window.logMonitorApi;

const step = ref<Step>('start');
const reason = ref<SignInReason | null>(null);
const busy = ref<'email' | 'guest' | null>(null);
const name = ref('');
const notOpened = ref(false);
/** What the last button in the waiting step did, shown for a moment. */
const did = ref<'opened' | 'copied' | null>(null);
const form = reactive({ identifier: '', password: '' });
const shown = ref(false);
const missing = ref<'identifier' | 'password' | null>(null);
const title = ref<HTMLElement>();
const discord = ref<HTMLButtonElement>();
const mail = ref<HTMLButtonElement>();
const identifier = ref<HTMLInputElement>();
const password = ref<HTMLInputElement>();

const heading = computed(() => ({ start: 'Sign in', email: 'Sign in with email', browser: notOpened.value ? 'The browser didn’t open' : 'Waiting for your browser', done: 'Signed in' })[step.value]);

/** The keyboard goes where the player goes on; the heading when there is only something to read. */
let target: () => HTMLElement | undefined = () => undefined;
function go(to: Step, focus: () => HTMLElement | undefined) {
  target = focus;
  step.value = to;
}
/** The old step fades out first, only then is the new one there. */
const entered = () => void nextTick(() => target()?.focus());

async function finish(r: SignInResult) {
  name.value = r.name ?? '';
  form.password = '';
  go('done', () => title.value);
  // The app starts behind this window, which stays a moment and then goes by itself.
  await api.authLoginSuccess();
  await api.authCloseLoginWindow();
}

let attempt = 0;
async function withDiscord() {
  const mine = ++attempt;
  reason.value = null;
  did.value = null;
  notOpened.value = false;
  go('browser', () => title.value);
  const r: SignInResult = await api.authLoginInBrowser().catch(() => ({ success: false }));
  if (r.success) return finish(r); // also when Cancel came a moment too late: the player is signed in
  if (mine !== attempt) return;
  reason.value = r.cancelled ? null : (r.reason ?? 'failed');
  go('start', () => discord.value);
}

function cancelBrowser() {
  attempt++;
  void api.authCancelBrowserLogin();
  go('start', () => discord.value);
}

let quiet: ReturnType<typeof setTimeout> | undefined;
function say(what: 'opened' | 'copied') {
  did.value = what;
  clearTimeout(quiet);
  quiet = setTimeout(() => (did.value = null), 4000);
}
async function openAgain() {
  notOpened.value = !(await api.authOpenBrowserAgain().catch(() => false));
  if (!notOpened.value) say('opened');
}
async function copyLink() {
  if (await api.authCopyBrowserLink().catch(() => false)) say('copied');
}
onUnmounted(api.onBrowserNotOpened(() => (notOpened.value = true)));

function withEmail() {
  reason.value = null;
  go('email', () => identifier.value);
}

function back() {
  if (busy.value) return;
  reason.value = null;
  missing.value = null;
  form.password = '';
  shown.value = false;
  go('start', () => mail.value);
}

async function submit() {
  if (busy.value) return;
  missing.value = !form.identifier.trim() ? 'identifier' : !form.password ? 'password' : null;
  if (missing.value) return (missing.value === 'identifier' ? identifier : password).value?.focus();
  busy.value = 'email';
  reason.value = null;
  const r: SignInResult = await api.authLogin(form.identifier.trim(), form.password).catch(() => ({ success: false }));
  busy.value = null;
  if (r.success) return finish(r);
  reason.value = r.reason ?? 'failed';
  await nextTick();
  if (reason.value === 'wrong') password.value?.select();
}

async function withoutAccount() {
  busy.value = 'guest';
  reason.value = null;
  try {
    await api.authContinueAsGuest();
  } finally {
    await api.authCloseLoginWindow();
    busy.value = null;
  }
}

const register = () => void api.openExternal('https://voidlog.gg/register');
const settings = () => void api.openSettingsWindow();

function escape() {
  if (step.value === 'email') back();
  else if (step.value === 'browser') cancelBrowser();
}
</script>

<template>
  <div class="sign-in" :class="`at-${step}`" @keydown.esc="escape">
    <header class="bar">
      <div class="window-drag" />
      <span class="word">VOIDLOG<i>.GG</i></span>
    </header>

    <div class="art" aria-hidden="true"><img src="/voidlog-icon-colour.png" alt="" /></div>

    <main>
      <Transition name="step" mode="out-in" @enter="entered">
        <section :key="step" class="step" :aria-labelledby="`h-${step}`">
          <h1 :id="`h-${step}`" ref="title" tabindex="-1">{{ heading }}</h1>

          <template v-if="step === 'start'">
            <p v-if="reason" class="fault" role="alert">
              {{ signInWords(reason) }}
              <button v-if="reason === 'offline'" type="button" class="link" @click="settings">Settings</button>
            </p>
            <button ref="discord" type="button" class="btn discord" :disabled="!!busy" @click="withDiscord">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" /></svg>
              Continue with Discord
            </button>
            <button ref="mail" type="button" class="btn line" :disabled="!!busy" @click="withEmail">Use email and password</button>
            <button type="button" class="btn bare" :disabled="!!busy" :aria-busy="busy === 'guest' || undefined" @click="withoutAccount">
              <span v-if="busy === 'guest'" class="spin" aria-hidden="true" />{{ busy === 'guest' ? 'Starting…' : 'Continue without an account' }}
            </button>
          </template>

          <form v-else-if="step === 'email'" novalidate @submit.prevent="submit">
            <label for="identifier">Username or email</label>
            <input id="identifier" ref="identifier" v-model="form.identifier" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" :readonly="!!busy" :aria-invalid="missing === 'identifier' || undefined" @input="missing = null" />
            <label for="password">Password</label>
            <div class="secret">
              <input id="password" ref="password" v-model="form.password" :type="shown ? 'text' : 'password'" autocomplete="current-password" :readonly="!!busy" :aria-invalid="missing === 'password' || reason === 'wrong' || undefined" :aria-describedby="reason ? 'fault' : undefined" @input="missing = null" />
              <button type="button" :aria-pressed="shown" aria-label="Show password" @click="shown = !shown">{{ shown ? 'Hide' : 'Show' }}</button>
            </div>
            <p v-if="reason" id="fault" class="fault" role="alert">
              {{ signInWords(reason) }}
              <button v-if="reason === 'offline'" type="button" class="link" @click="settings">Settings</button>
            </p>
            <button type="submit" class="btn main" :aria-busy="!!busy || undefined"><span v-if="busy" class="spin" aria-hidden="true" />{{ busy ? 'Signing in…' : 'Sign in' }}</button>
            <div class="foot">
              <button type="button" class="link" @click="back">Back</button>
              <span>No account yet? <button type="button" class="link" @click="register">Register</button></span>
            </div>
          </form>

          <template v-else-if="step === 'browser'">
            <button type="button" class="btn line" @click="openAgain">{{ did === 'opened' ? 'Opened again' : 'Open the browser again' }}</button>
            <button type="button" class="btn line" @click="copyLink">{{ did === 'copied' ? 'Link copied' : 'Copy the link' }}</button>
            <button type="button" class="btn bare" @click="cancelBrowser">Cancel</button>
            <p class="sr" role="status">{{ notOpened ? 'The browser didn’t open' : did === 'opened' ? 'Opened again' : did === 'copied' ? 'Link copied' : '' }}</p>
          </template>

          <p v-else class="who" role="status">{{ name }}</p>
        </section>
      </Transition>
    </main>
  </div>
</template>

<style>
/* the window buttons lie over the page, which has the whole window (custom-electron-titlebar would push it down) */
.cet-container { position: relative !important; top: 0 !important; overflow: hidden !important; }
</style>

<style scoped>
.sign-in {
  --ground: #0b0b0e; --panel: #131317; --raise: #1c1c23; --line: rgba(255, 255, 255, 0.14); --text: #ececf1; --dim: #a9a9b6; --acc: #8484fc; --acc-hi: #a5a5ff; --bad: #f87171;
  position: relative; display: flex; flex-direction: column; height: 100vh; overflow: hidden auto; background: var(--ground); color: var(--text); font: 400 14px/1.5 Inter, system-ui, sans-serif;
}
.sign-in ::selection { background: var(--acc); color: var(--ground); }
.bar { position: sticky; top: 0; z-index: 2; flex: none; display: flex; align-items: center; height: var(--window-bar); padding-left: 28px; background: linear-gradient(rgba(11, 11, 14, 0.85), transparent); }
.word { font-size: 14px; font-weight: 700; color: #fff; }
.word i { font-style: normal; color: var(--acc-hi); }

/* The mark, large and cut by the window's edge. It turns while we wait for the browser. */
.art { position: absolute; top: 0; right: 0; width: 100%; height: calc(100% - 210px); min-height: 220px; overflow: hidden; -webkit-mask-image: linear-gradient(#000 35%, transparent); mask-image: linear-gradient(#000 35%, transparent); pointer-events: none; }
.art img { position: absolute; top: -110px; right: -120px; width: 460px; max-width: none; height: auto; opacity: 0.62; transition: opacity 0.5s; animation: turn 24s linear infinite paused; }
.at-browser .art img { opacity: 0.95; animation-play-state: running; }
.at-done .art img { opacity: 1; }
.at-email .art img { opacity: 0.3; }
@keyframes turn { to { transform: rotate(-360deg); } }

main { position: relative; z-index: 1; flex: 1 0 auto; display: flex; flex-direction: column; justify-content: flex-end; padding: 8px 28px 24px; }
.step, form { display: flex; flex-direction: column; }
/* as high as the first step, so the heading stays where it is */
.step { width: 100%; max-width: 400px; min-height: 210px; margin: 0 auto; }
h1 { margin: 0 0 20px; font-size: 28px; line-height: 1.2; font-weight: 750; letter-spacing: -0.02em; color: #fff; outline: none; text-wrap: balance; }

.btn { display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; min-height: 44px; padding: 8px 16px; border: 1px solid transparent; border-radius: 2px; font: 600 14px/1.3 Inter, system-ui, sans-serif; cursor: pointer; transition: background-color 0.12s, border-color 0.12s, color 0.12s; }
.btn + .btn { margin-top: 10px; }
.discord { min-height: 48px; background: #5865f2; color: #fff; font-size: 15px; }
.discord:hover { background: #4752c4; }
.line { background: var(--panel); border-color: var(--line); color: var(--text); }
.line:hover { background: var(--raise); border-color: rgba(255, 255, 255, 0.28); }
.bare { background: none; color: var(--dim); }
.bare:hover { color: #fff; }
.main { margin-top: 20px; background: var(--acc); color: var(--ground); }
.main:hover { background: var(--acc-hi); }
.btn:disabled { cursor: default; opacity: 0.55; }
.btn[aria-busy] { opacity: 1; cursor: default; }
.link { padding: 4px 0; border: 0; background: none; font: inherit; font-weight: 600; color: var(--acc-hi); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.link:hover { color: #fff; }
button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }

label { margin-bottom: 6px; font-size: 13px; font-weight: 600; }
input { box-sizing: border-box; width: 100%; height: 42px; margin-bottom: 14px; padding: 0 12px; border: 1px solid rgba(255, 255, 255, 0.24); border-radius: 2px; background: var(--ground); color: #fff; font: 400 15px/1 Inter, system-ui, sans-serif; }
input:focus { outline: 2px solid var(--acc); outline-offset: -1px; }
input[aria-invalid] { border-color: var(--bad); }
.secret { position: relative; }
.secret input { margin-bottom: 0; padding-right: 68px; }
.secret button { position: absolute; inset: 0 0 0 auto; padding: 0 14px; border: 0; background: none; font: 600 13px/1 Inter, system-ui, sans-serif; color: var(--dim); cursor: pointer; }
.secret button:hover { color: #fff; }
.secret button:focus-visible { outline-offset: -4px; }

.fault { margin: 0 0 16px; padding-left: 12px; border-left: 2px solid var(--bad); color: #fff; }
form .fault { margin: 14px 0 0; }
.fault .link { margin-left: 6px; }
.foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 16px; margin-top: 14px; font-size: 13px; color: var(--dim); }
.who { margin: -12px 0 16px; font-size: 16px; color: var(--dim); overflow-wrap: anywhere; }
.sr { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); }
.spin { width: 14px; height: 14px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.step-enter-active, .step-leave-active { transition: opacity 0.14s, transform 0.14s ease-out; }
.step-enter-from { opacity: 0; transform: translateY(6px); }
.step-leave-to { opacity: 0; }

/* Wide: the mark on the left, the words on the right */
@media (min-width: 760px) {
  main { justify-content: center; padding: 8px 6vw 56px 54vw; }
  .step { margin: 0; }
  .art { width: 62%; right: auto; left: 0; height: 100%; -webkit-mask-image: linear-gradient(90deg, #000 45%, transparent); mask-image: linear-gradient(90deg, #000 45%, transparent); }
  .art img { width: max(118vh, 640px); top: 50%; right: 14%; margin-top: calc(max(118vh, 640px) / -2); }
}
@media (prefers-reduced-motion: reduce) {
  .art img { animation: none; }
  .spin { animation-duration: 2.4s; }
  .step-enter-active, .step-leave-active { transition: none; }
}
</style>
