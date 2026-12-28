<template>
  <figure v-if="points.length > 1" class="pc">
    <svg :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="summary">
      <g class="pc-grid">
        <template v-for="v in [0, 50, 100]" :key="v">
          <line :x1="PAD" :x2="W - 8" :y1="y(v)" :y2="y(v)" />
          <text :x="PAD - 6" :y="y(v) + 3" text-anchor="end">{{ v }}%</text>
        </template>
      </g>
      <polyline :points="line" />
      <circle v-for="(p, i) in points" :key="i" :cx="x(i)" :cy="y(p.value)" r="3.5"><title>{{ fmtDateTime(p.at) }}: {{ pct(p.value) }}</title></circle>
      <text :x="PAD" :y="H - 4">{{ fmtDate(points[0].at) }}</text>
      <text :x="W - 8" :y="H - 4" text-anchor="end">{{ fmtDate(points[points.length - 1].at) }}</text>
    </svg>
  </figure>
</template>

<script setup>
import { computed } from 'vue';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { pct } from './goalsShared';

const props = defineProps({ checkins: { type: Array, default: () => [] } });
const W = 420;
const H = 150;
const PAD = 40;
// Máy chủ trả mới nhất trước; đồ thị đọc từ cũ tới mới.
const points = computed(() => props.checkins
  .filter((c) => c.progress_after !== null && c.progress_after !== undefined)
  .map((c) => ({ at: c.created_at, value: Number(c.progress_after) }))
  .reverse());
const x = (i) => PAD + (i * (W - PAD - 8)) / Math.max(points.value.length - 1, 1);
const y = (v) => 8 + (1 - Math.min(100, Math.max(0, v)) / 100) * (H - 30);
const line = computed(() => points.value.map((p, i) => `${x(i)},${y(p.value)}`).join(' '));
const summary = computed(() => (points.value.length > 1
  ? `Tiến độ qua ${points.value.length} lần check-in, từ ${pct(points.value[0].value)} đến ${pct(points.value[points.value.length - 1].value)}`
  : ''));
</script>

<style scoped>
.pc { margin: 0 0 10px; }
.pc svg { width: 100%; height: auto; }
.pc polyline { fill: none; stroke: var(--accent); stroke-width: 2; }
.pc circle { fill: var(--accent); }
.pc-grid line { stroke: var(--border); }
.pc text { font-size: 10px; fill: var(--ink-faint); }
</style>
