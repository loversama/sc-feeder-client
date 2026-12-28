<script setup lang="ts">
/** One quiet line when the server ended the login, instead of carrying on as a guest without a word. */
import { onMounted, onUnmounted, ref } from 'vue';

const lost = ref(false);
let off: (() => void) | undefined;
onMounted(async () => {
  off = window.logMonitorApi.onAuthStatusChanged?.((_e, s) => { lost.value = !!s.loginLost; });
  lost.value = !!(await window.logMonitorApi.authGetStatus?.())?.loginLost;
});
onUnmounted(() => off?.());
const signIn = () => void window.logMonitorApi.authShowLogin();
const later = () => void window.logMonitorApi.authDismissLost();
</script>

<template>
  <div v-if="lost" class="signed-out" role="status">
    <span class="text">You're signed out. Until you sign in, your events are not added to your profile or shared with your orgs.</span>
    <button class="go" @click="signIn">Sign in</button>
    <button class="later" @click="later">Later</button>
  </div>
</template>

<style scoped>
.signed-out { display: flex; align-items: center; gap: 12px; padding: 8px 16px; border-bottom: 1px solid var(--th-line, #262626); border-left: 2px solid #d08a42; background: var(--th-raise, #1c1b19); font-size: 12.5px; line-height: 1.4; color: var(--th-dim, #c9cdd3); }
.text { flex: 1; min-width: 0; }
button { flex: none; background: none; border: 0; padding: 4px 2px; cursor: pointer; border-radius: 2px; }
.go { color: var(--th-acc-hi, #a5a5ff); font-weight: 600; }
.later { color: var(--th-dim, #9aa0a8); }
button:hover { text-decoration: underline; }
button:focus-visible { outline: 1px solid var(--th-acc-hi, #a5a5ff); outline-offset: 1px; }
</style>
