<template>
  <div class="gp">
    <div class="gp-track" role="progressbar" :aria-valuenow="width" aria-valuemin="0" aria-valuemax="100">
      <div class="gp-fill" :class="tone" :style="{ width: `${width}%` }" />
    </div>
    <b class="gp-num tabular">{{ pct(value) }}</b>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { pct } from './goalsShared';

const props = defineProps({
  value: { type: Number, default: 0 },
  confidence: { type: String, default: null }
});

const width = computed(() => Math.min(100, Math.max(0, Number(props.value) || 0)));
const tone = computed(() => {
  if (width.value >= 100) return 'ok';
  if (props.confidence === 'off_track') return 'danger';
  if (props.confidence === 'at_risk') return 'warn';
  return '';
});
</script>

<style scoped>
.gp { display: flex; align-items: center; gap: 8px; min-width: 0; width: 100%; }
.gp-track { flex: 1; height: 7px; border-radius: 99px; background: var(--surface-3); overflow: hidden; }
.gp-fill { height: 100%; background: var(--accent); }
.gp-fill.ok { background: var(--ok); }
.gp-fill.warn { background: var(--warn); }
.gp-fill.danger { background: var(--danger); }
.gp-num { min-width: 44px; text-align: right; font-size: 12.5px; }
</style>
