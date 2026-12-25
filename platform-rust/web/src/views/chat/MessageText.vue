<template>
  <span class="mt"><template v-for="(p, i) in textParts(body)" :key="i"><a v-if="p.t === 'link'" :href="p.v" target="_blank" rel="noopener noreferrer">{{ p.v }}</a><b v-else-if="p.t === 'mention'">{{ p.v }}</b><template v-else>{{ p.v }}</template></template></span>
</template>

<script setup>
import { textParts } from './chatUtils';

defineProps({ body: { type: String, default: '' } });
</script>

<style scoped>
.mt { white-space: pre-wrap; overflow-wrap: anywhere; }
.mt a { color: var(--accent-strong); text-decoration: underline; }
.mt b { color: var(--accent-strong); font-weight: 600; }
</style>
