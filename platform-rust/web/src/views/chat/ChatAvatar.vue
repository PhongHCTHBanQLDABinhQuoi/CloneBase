<template>
  <span class="av" :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.34)}px`, background: color || 'var(--accent)' }">
    {{ userInitials(clean) }}
    <span v-if="online" class="dot" title="Đang trực tuyến" />
  </span>
</template>

<script setup>
import { computed } from 'vue';
import { userInitials } from '@/utils/format';

const props = defineProps({
  name: { type: String, default: '' },
  color: { type: String, default: '' },
  size: { type: Number, default: 34 },
  online: { type: Boolean, default: false }
});
const clean = computed(() => String(props.name || '').replace(/^\s*\d+\s*[.)]\s*/, ''));
</script>

<style scoped>
.av { position: relative; border-radius: 50%; color: #fff; font-weight: 700; display: inline-grid; place-items: center; flex-shrink: 0; }
.dot { position: absolute; right: -1px; bottom: -1px; width: 10px; height: 10px; border-radius: 50%; background: var(--ok); border: 2px solid var(--surface); }
</style>
