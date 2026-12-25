<template>
  <RouterLink v-if="to" :to="to" class="ml-link"><slot /></RouterLink>
  <component :is="tag" v-else><slot /></component>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { appLink } from './boardUtils';

const props = defineProps({
  link: { type: String, default: '' },
  tag: { type: String, default: 'div' }
});
const to = computed(() => appLink(props.link));
</script>

<style scoped>
.ml-link { color: inherit; }
</style>
