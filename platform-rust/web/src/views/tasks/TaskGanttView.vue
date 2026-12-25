<template>
  <div class="gt-wrap">
    <div class="gt-bar">
      <div class="gt-zoom">
        <BaseButton v-for="z in zooms" :key="z.key" :variant="zoom === z.key ? 'primary' : 'secondary'" size="sm" @click="zoom = z.key">
          {{ z.label }}
        </BaseButton>
      </div>
      <BaseButton variant="secondary" size="sm" @click="scrollToday">Hôm nay</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="$emit('export')">
        <AppIcon name="fileSpreadsheet" :size="14" />
        <span>Xuất Gantt Excel</span>
      </BaseButton>
    </div>

    <div v-if="!tasks.length" class="faint" style="padding: 20px; text-align: center">Không có công việc nào để hiển thị Gantt.</div>
    <div v-else class="gt-scroll" ref="scrollRef">
      <div class="gt-canvas" :style="{ width: `${LABEL_W + totalDays * dayPx}px` }">
        <!-- Header row -->
        <div class="gt-head">
          <div class="gt-sticky gt-head-lbl">Công việc</div>
          <div class="gt-timeline-head" :style="{ width: `${totalDays * dayPx}px` }">
            <div
              v-for="d in dayTicks"
              :key="d.iso"
              :class="['gt-tick', { weekend: d.weekend, today: d.iso === today }]"
              :style="{ width: `${dayPx}px` }"
            >
              <span v-if="zoom === 'week' || d.showLbl">{{ d.label }}</span>
            </div>
          </div>
        </div>

        <!-- Milestone diamonds row -->
        <div v-if="milestones.length" class="gt-row gt-ms-row">
          <div class="gt-sticky gt-row-lbl faint">Mốc dự án</div>
          <div class="gt-track" :style="{ width: `${totalDays * dayPx}px` }">
            <div
              v-for="m in milestones"
              :key="m.id"
              class="gt-diamond"
              :class="{ done: m.status === 'done', overdue: msOverdue(m) }"
              :style="{ left: `${dayOffset(m.date) * dayPx}px` }"
              :title="`${m.name} (${fmtDate(m.date)})`"
            />
          </div>
        </div>

        <!-- Task rows -->
        <div v-for="t in tasks" :key="t.id" class="gt-row" @click="$emit('open', t)">
          <div class="gt-sticky gt-row-lbl">
            <div class="gt-t-name">{{ t.title }}</div>
            <div class="faint">{{ t.code }} · {{ t.assignee_name || '—' }}</div>
          </div>
          <div class="gt-track" :style="{ width: `${totalDays * dayPx}px` }">
            <div class="gt-today-line" :style="{ left: `${todayOffset * dayPx}px` }" />
            <div
              v-if="barOf(t)"
              :class="['gt-bar-item', t.status, { overdue: t.overdue, nodue: !t.due_date }]"
              :style="{ left: `${barOf(t).left}px`, width: `${barOf(t).width}px` }"
              :title="`${t.title}: ${t.progress || 0}%`"
            >
              <div class="gt-bar-fill" :style="{ width: `${Math.min(100, Number(t.progress) || 0)}%` }" />
              <span class="gt-bar-txt">{{ t.progress || 0 }}%</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { fmtDate, pad2, todayIso } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({
  tasks: { type: Array, default: () => [] },
  milestones: { type: Array, default: () => [] }
});

defineEmits(['open', 'export']);

const LABEL_W = 240;
const zoom = ref('month');
const scrollRef = ref(null);
const today = todayIso();

const zooms = [
  { key: 'week', label: 'Tuần', px: 36 },
  { key: 'month', label: 'Tháng', px: 18 },
  { key: 'quarter', label: 'Quý', px: 8 }
];

const dayPx = computed(() => zooms.find((z) => z.key === zoom.value)?.px || 18);

const rangeStart = computed(() => {
  const dates = [];
  for (const t of props.tasks) {
    if (t.start_date) dates.push(new Date(String(t.start_date).slice(0, 10)));
    if (t.due_date) dates.push(new Date(String(t.due_date).slice(0, 10)));
  }
  for (const m of props.milestones) {
    if (m.date) dates.push(new Date(String(m.date).slice(0, 10)));
  }
  if (!dates.length) {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7);
  }
  const min = Math.min(...dates.map((x) => x.getTime()));
  const d = new Date(min);
  d.setDate(d.getDate() - 5);
  return d;
});

const totalDays = computed(() => {
  let maxMs = rangeStart.value.getTime() + 45 * 86400000;
  for (const t of props.tasks) {
    if (t.due_date) maxMs = Math.max(maxMs, new Date(String(t.due_date).slice(0, 10)).getTime() + 10 * 86400000);
  }
  for (const m of props.milestones) {
    if (m.date) maxMs = Math.max(maxMs, new Date(String(m.date).slice(0, 10)).getTime() + 10 * 86400000);
  }
  return Math.max(30, Math.min(240, Math.ceil((maxMs - rangeStart.value.getTime()) / 86400000)));
});

function dayOffset(val) {
  if (!val) return 0;
  const d = new Date(String(val).slice(0, 10));
  return Math.floor((d.getTime() - rangeStart.value.getTime()) / 86400000);
}

// Chi tiết dự án trả mốc thô (chỉ `date`, `status`); chỉ tuyến /api/tasks/milestones mới kèm cờ `overdue`.
function msOverdue(m) {
  if (typeof m.overdue === 'boolean') return m.overdue;
  return m.status === 'pending' && Boolean(m.date) && String(m.date).slice(0, 10) < today;
}

const todayOffset = computed(() => dayOffset(today));

const dayTicks = computed(() => {
  const arr = [];
  for (let i = 0; i < totalDays.value; i++) {
    const d = new Date(rangeStart.value.getTime() + i * 86400000);
    const iso = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const dow = d.getDay();
    arr.push({
      iso,
      weekend: dow === 0 || dow === 6,
      showLbl: d.getDate() === 1 || d.getDate() === 15 || (zoom.value === 'month' && dow === 1),
      label: zoom.value === 'week' ? `${d.getDate()}/${d.getMonth() + 1}` : (d.getDate() === 1 ? `T${d.getMonth() + 1}` : String(d.getDate()))
    });
  }
  return arr;
});

function barOf(t) {
  if (!t.start_date && !t.due_date) return null;
  const s = t.start_date ? dayOffset(t.start_date) : dayOffset(t.due_date) - 2;
  const e = t.due_date ? dayOffset(t.due_date) : s + 3;
  const left = Math.max(0, s * dayPx.value);
  const width = Math.max(dayPx.value, (e - s + 1) * dayPx.value);
  return { left, width };
}

function scrollToday() {
  if (!scrollRef.value) return;
  scrollRef.value.scrollLeft = Math.max(0, todayOffset.value * dayPx.value - 180);
}
</script>

<style scoped>
.gt-wrap { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); overflow: hidden; }
.gt-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 14px; border-bottom: 1px solid var(--border); background: var(--surface-2); }
.gt-zoom { display: flex; gap: 4px; }
.gt-scroll { overflow-x: auto; }
.gt-head, .gt-row { display: flex; border-bottom: 1px solid var(--border); }
.gt-row { cursor: pointer; }
.gt-row:hover { background: var(--row-hover); }
.gt-sticky {
  position: sticky; left: 0; width: 240px; flex-shrink: 0;
  background: var(--surface); border-right: 1px solid var(--border); padding: 7px 10px; z-index: 2;
}
.gt-head-lbl { font-size: 12px; font-weight: 700; color: var(--ink-soft); background: var(--surface-2); }
.gt-t-name { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gt-timeline-head { display: flex; background: var(--surface-2); }
.gt-tick { height: 32px; display: flex; align-items: center; justify-content: center; font-size: 10.5px; color: var(--ink-faint); border-right: 1px solid var(--grid-line); flex-shrink: 0; }
.gt-tick.weekend { background: var(--surface-3); }
.gt-tick.today { background: var(--accent-soft); color: var(--accent-strong); font-weight: 700; }
.gt-track { position: relative; min-height: 44px; flex-shrink: 0; }
.gt-today-line { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--accent); opacity: 0.45; }
.gt-bar-item {
  position: absolute; top: 10px; height: 24px; border-radius: var(--r-xs);
  background: var(--info-soft); border: 1px solid var(--info-border); overflow: hidden; display: flex; align-items: center;
}
.gt-bar-item.done { background: var(--ok-soft); border-color: var(--ok-border); }
.gt-bar-item.overdue { background: var(--danger-soft); border-color: var(--danger-border); }
.gt-bar-item.nodue { border-style: dashed; }
.gt-bar-fill { position: absolute; left: 0; top: 0; bottom: 0; background: var(--accent); opacity: 0.35; }
.gt-bar-item.done .gt-bar-fill { background: var(--ok); }
.gt-bar-item.overdue .gt-bar-fill { background: var(--danger); }
.gt-bar-txt { position: relative; z-index: 1; font-size: 10.5px; font-weight: 700; padding: 0 5px; color: var(--ink); }
.gt-ms-row .gt-track { min-height: 28px; }
.gt-diamond { position: absolute; top: 7px; width: 12px; height: 12px; transform: rotate(45deg); background: var(--accent); border: 1px solid var(--surface); }
.gt-diamond.done { background: var(--ok); }
.gt-diamond.overdue { background: var(--danger); }
</style>
