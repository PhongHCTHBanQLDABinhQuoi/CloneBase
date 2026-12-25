<template>
  <div class="cal-wrap">
    <div class="cal-head">
      <div class="cal-nav">
        <BaseButton variant="secondary" size="sm" @click="shiftMonth(-1)"><AppIcon name="chevronLeft" :size="15" /></BaseButton>
        <BaseButton variant="secondary" size="sm" @click="goToday">Tháng này</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="shiftMonth(1)"><AppIcon name="chevronRight" :size="15" /></BaseButton>
      </div>
      <h3>Tháng {{ monthLabel }}</h3>
    </div>

    <div class="cal-grid">
      <div v-for="w in ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']" :key="w" class="cal-dow">{{ w }}</div>
      <div
        v-for="cell in cells"
        :key="cell.iso"
        :class="['cal-cell', { other: !cell.inMonth, today: cell.iso === today }]"
      >
        <div class="cal-day tabular">{{ cell.day }}</div>
        <button
          v-for="t in cell.tasks.slice(0, 4)"
          :key="t.id"
          type="button"
          :class="['cal-ev', { overdue: t.overdue, done: t.status === 'done' }]"
          @click="$emit('open', t)"
        >
          {{ t.title }}
        </button>
        <button v-if="cell.tasks.length > 4" type="button" class="cal-more" @click="$emit('pick-day', cell.iso)">
          +{{ cell.tasks.length - 4 }} việc khác
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { pad2, todayIso } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({
  tasks: { type: Array, default: () => [] }
});

const emit = defineEmits(['open', 'pick-day', 'range-change']);

const today = todayIso();
const cursor = ref(new Date());
const monthLabel = computed(() => `${pad2(cursor.value.getMonth() + 1)}/${cursor.value.getFullYear()}`);

function emitRange() {
  const y = cursor.value.getFullYear();
  const m = cursor.value.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  emit('range-change', {
    due_from: `${y}-${pad2(m + 1)}-01`,
    due_to: `${y}-${pad2(m + 1)}-${pad2(last)}`
  });
}
watch(cursor, emitRange);

const byDate = computed(() => {
  const m = new Map();
  for (const t of props.tasks || []) {
    if (!t.due_date) continue;
    const key = String(t.due_date).slice(0, 10);
    if (!m.has(key)) m.set(key, []);
    m.get(key).push(t);
  }
  return m;
});

const cells = computed(() => {
  const y = cursor.value.getFullYear();
  const m = cursor.value.getMonth();
  const first = new Date(y, m, 1);
  const startDow = (first.getDay() + 6) % 7; // Mon=0
  const start = new Date(y, m, 1 - startDow);
  const arr = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const iso = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    arr.push({ iso, day: d.getDate(), inMonth: d.getMonth() === m, tasks: byDate.value.get(iso) || [] });
  }
  return arr;
});

function shiftMonth(delta) {
  cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + delta, 1);
}
function goToday() { cursor.value = new Date(); }
</script>

<style scoped>
.cal-wrap { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; }
.cal-head { display: flex; align-items: center; gap: 14px; margin-bottom: 12px; }
.cal-nav { display: flex; gap: 6px; }
.cal-head h3 { margin: 0; font-size: 16px; }
.cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); border-top: 1px solid var(--border); border-left: 1px solid var(--border); }
.cal-dow { padding: 7px; font-size: 12px; font-weight: 700; text-align: center; background: var(--surface-2); border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); }
.cal-cell { min-height: 98px; padding: 6px; border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 3px; }
.cal-cell.other { background: var(--surface-2); opacity: 0.65; }
.cal-cell.today { background: var(--accent-soft); }
.cal-day { font-size: 12px; font-weight: 700; color: var(--ink-soft); }
.cal-ev {
  border: none; background: var(--info-soft); color: var(--info);
  border-radius: var(--r-xs); padding: 2px 5px; font-size: 12px; text-align: left;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cal-ev.overdue { background: var(--danger-soft); color: var(--danger); }
.cal-ev.done { background: var(--ok-soft); color: var(--ok); }
.cal-more { border: none; background: transparent; color: var(--accent-strong); font-size: 12px; font-weight: 600; text-align: left; padding: 0 3px; }
</style>
