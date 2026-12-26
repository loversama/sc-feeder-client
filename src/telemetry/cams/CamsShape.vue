<script setup lang="ts">
/** A person in 2D: our own drawn figure, never somebody else's armour. */
import PersonShape from '../figure/PersonShape.vue';
import { useTelemetry } from '../useTelemetry';
import type { Injuries } from '../../../shared/telemetry/injuries';

defineProps<{ injuries?: Injuries; /** Something of their gear is known: the list beside it says it. */ known?: boolean }>();
const { body } = useTelemetry();
</script>

<template>
  <PersonShape :body="body" :injuries="injuries" :unknown="!known" />
</template>
