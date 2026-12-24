<template>
  <div v-if="info" class="drv-quota">
    <span v-if="info.unlimited">{{ label }}: đã dùng <b>{{ fmtSize(info.used) }}</b>, không giới hạn</span>
    <template v-else>
      <span>{{ label }}: đã dùng <b>{{ fmtSize(info.used) }}</b> trên {{ fmtSize(info.quota_bytes) }}</span>
      <div class="drv-bar"><div :class="['drv-fill', tone]" :style="{ width: `${Math.min(100, info.pct)}%` }" /></div>
      <span class="tabular faint">{{ String(info.pct).replace('.', ',') }}%</span>
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { fmtSize } from './driveUtils';

const props = defineProps({
  info: { type: Object, default: null }, // { quota_bytes, used, unlimited, pct }
  label: { type: String, default: '' }
});
const tone = computed(() => (props.info?.pct >= 95 ? 'danger' : props.info?.pct >= 80 ? 'warn' : ''));
</script>

<style scoped>
.drv-quota { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 13px; }
.drv-bar { flex: 1; min-width: 120px; max-width: 320px; height: 7px; border-radius: 4px; background: var(--border); overflow: hidden; }
.drv-fill { height: 100%; background: var(--accent-strong); }
.drv-fill.warn { background: #d98b1f; }
.drv-fill.danger { background: #c93b3b; }
</style>
