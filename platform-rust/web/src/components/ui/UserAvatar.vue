<template>
  <img v-if="src" :src="src" alt="" class="ua ua-img" :style="box" @error="failed = true" />
  <span v-else class="ua" :style="{ ...box, background: color || 'var(--accent)' }">{{ userInitials(name) }}</span>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { userInitials } from '@/utils/format';

const props = defineProps({
  name: { type: String, default: '' },
  url: { type: String, default: null },
  color: { type: String, default: null },
  size: { type: Number, default: 28 }
});

const failed = ref(false);
watch(() => props.url, () => { failed.value = false; });
const src = computed(() => (failed.value ? null : props.url));
const box = computed(() => ({ width: `${props.size}px`, height: `${props.size}px`, fontSize: `${Math.round(props.size * 0.4)}px` }));
</script>

<style scoped>
.ua { border-radius: 50%; color: #fff; display: inline-grid; place-items: center; font-weight: 700; flex-shrink: 0; }
.ua-img { object-fit: cover; }
</style>
