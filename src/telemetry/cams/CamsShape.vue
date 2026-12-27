<script setup lang="ts">
/** A person in 2D: our own drawn figure, never somebody else's armour. */
import PersonShape from '../figure/PersonShape.vue';
import type { GearBody } from '../../../shared/telemetry/gear-set';
import type { Injuries } from '../../../shared/telemetry/injuries';

/** `body`: that person's, never the viewer's. */
defineProps<{ body: GearBody; injuries?: Injuries; /** Something of their gear is known: the list beside it says it. */ known?: boolean }>();
</script>

<template>
  <PersonShape :body="body" :injuries="injuries" :unknown="!known" />
</template>
