<script setup lang="ts">
/** "Joined" / "Left" beside a name; fades out as its time ends. */
import type { PartyWord } from '../../../shared/overlay/party-words';

const props = defineProps<{ word: PartyWord }>();
// fixed when the word is put up: a later redraw must not restart or skip the fade
const delay = `${Math.max(0, props.word.until - Date.now() - 500)}ms`;
</script>

<template>
  <span class="word" :class="{ left: word.text !== 'Joined' }" :style="{ animationDelay: delay }" data-test="party-word">{{ word.text }}</span>
</template>

<style scoped>
.word {
  flex: none;
  white-space: nowrap;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--th-acc-hi, rgb(165, 165, 255));
  animation: word-out 0.5s linear forwards;
}
.word.left {
  color: #a1a1ae;
}
@keyframes word-out {
  to {
    opacity: 0;
  }
}
</style>
