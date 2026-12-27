<script setup lang="ts">
/** A name that opens its page on voidlog.gg, or, without a page, the same words as plain text. */
import { openWikiPage } from '../../composables/useWikiLinks';

defineProps<{ page?: string }>();
</script>

<template>
  <span v-if="page" class="wiki-name" role="link" tabindex="0" title="Open in the VOIDLOG wiki" @click.stop.prevent="openWikiPage(page)" @keydown.enter.stop.prevent="openWikiPage(page)" @keydown.space.stop.prevent="openWikiPage(page)" @mousedown.stop><slot /></span>
  <slot v-else />
</template>

<style>
/* Quiet until pointed at or focused: the text's own colour. */
.wiki-name { color: inherit; cursor: pointer; border-radius: 2px; }
.wiki-name:hover, .wiki-name:focus-visible { color: var(--th-acc-hi, #a5a5ff); text-decoration: underline; text-underline-offset: 2px; }
.wiki-name:focus-visible { outline: 1px solid var(--th-acc-hi, #a5a5ff); outline-offset: 1px; }
</style>
