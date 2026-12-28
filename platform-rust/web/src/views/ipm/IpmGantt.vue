<template>
  <div v-if="rows.length" class="gt" role="img" :aria-label="summary">
    <div v-for="r in rows" :key="r.id" class="gt-row">
      <span class="gt-name" :title="r.name">{{ r.name }}</span>
      <span class="gt-track">
        <span v-if="todayPct !== null" class="gt-today" :style="{ left: `${todayPct}%` }"></span>
        <span class="gt-bar" :class="{ done: r.done, late: r.late }" :style="{ left: `${r.from}%`, width: `${r.width}%` }"></span>
        <span v-if="r.actual !== null" class="gt-actual" :style="{ left: `${r.actual}%` }"></span>
      </span>
    </div>
    <div class="gt-axis faint tabular"><span>{{ fmtDate(min) }}</span><span>{{ fmtDate(max) }}</span></div>
    <p class="faint gt-note">Thanh: từ mốc trước đến ngày kế hoạch · chấm: ngày thực tế · vạch đứng: hôm nay.</p>
  </div>
</template>

<script setup>
// Biểu đồ Gantt của các mốc tiến độ (chỉ đọc). Số liệu chữ đã có ở danh sách mốc bên dưới.
import { computed } from 'vue';
import { fmtDate } from './ipmUtil';

const props = defineProps({
  milestones: { type: Array, default: () => [] },
  today: { type: String, default: '' }
});

const day = (s) => Math.round(Date.parse(`${s}T00:00:00Z`) / 86400000);
const dated = computed(() => props.milestones.filter((m) => m.planned_date).sort((a, b) => a.planned_date.localeCompare(b.planned_date)));
const all = computed(() => dated.value.flatMap((m) => [m.planned_date, m.actual_date].filter(Boolean)).sort());
const min = computed(() => all.value[0] || '');
const max = computed(() => all.value[all.value.length - 1] || '');
const span = computed(() => Math.max(1, day(max.value) - day(min.value)));
const pct = (s) => ((day(s) - day(min.value)) / span.value) * 100;
const todayPct = computed(() => (props.today && props.today >= min.value && props.today <= max.value ? pct(props.today) : null));
const rows = computed(() =>
  dated.value.map((m, i) => {
    const from = pct(i ? dated.value[i - 1].planned_date : m.planned_date);
    return {
      id: m.id,
      name: m.name,
      done: !!m.actual_date,
      late: !!m.late,
      from: Math.min(from, 98.5),
      width: Math.max(1.5, pct(m.planned_date) - from),
      actual: m.actual_date ? pct(m.actual_date) : null
    };
  })
);
const summary = computed(() => `Biểu đồ Gantt ${rows.value.length} mốc tiến độ từ ${fmtDate(min.value)} đến ${fmtDate(max.value)}`);
</script>

<style scoped>
.gt {
  margin-bottom: 14px;
}
.gt-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 0;
}
.gt-name {
  width: 34%;
  font-size: 12.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gt-track {
  position: relative;
  flex: 1;
  height: 12px;
  background: var(--surface-2);
}
.gt-bar {
  position: absolute;
  top: 2px;
  height: 8px;
  border-radius: var(--r-pill);
  background: var(--accent);
}
.gt-bar.done {
  background: var(--ok);
}
.gt-bar.late {
  background: var(--warn);
}
.gt-actual {
  position: absolute;
  top: 1px;
  width: 10px;
  height: 10px;
  margin-left: -5px;
  border-radius: 50%;
  border: 2px solid var(--ink);
}
.gt-today {
  position: absolute;
  top: -2px;
  bottom: -2px;
  width: 1px;
  background: var(--ink-faint);
}
.gt-axis {
  display: flex;
  justify-content: space-between;
  margin-left: calc(34% + 8px);
  font-size: 11.5px;
}
.gt-note {
  font-size: 11.5px;
  margin: 4px 0 0;
}
</style>
