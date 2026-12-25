<template>
  <div class="toc-stack">
    <section class="toc-card">
      <h3>Vắng mặt hôm nay ({{ todayItems.length }})</h3>
      <div v-if="!todayItems.length" class="faint">Hôm nay không có ai đăng ký nghỉ / công tác.</div>
      <div v-else class="toc-today-grid">
        <button
          v-for="x in todayItems"
          :key="`${x.id}-${x.user_id}`"
          type="button"
          class="toc-today-item"
          :disabled="!x.can_open"
          @click="x.can_open && $emit('open', x.id)"
        >
          <b>{{ x.full_name }}</b>
          <span class="faint">{{ x.department_name || '' }}</span>
          <span class="faint">{{ x.type_name }} · {{ x.from_time ? `${x.from_time}-${x.to_time}` : PART_LABELS[x.part] || x.part }}</span>
          <span v-if="x.location" class="faint">{{ x.location }}</span>
        </button>
      </div>
    </section>

    <section class="toc-card">
      <div class="toc-bar">
        <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center">
          <BaseButton variant="secondary" size="sm" aria-label="Kỳ trước" @click="shift(-1)"><AppIcon name="chevronLeft" :size="14" /></BaseButton>
          <BaseButton variant="secondary" size="sm" @click="goToday">Hôm nay</BaseButton>
          <BaseButton variant="secondary" size="sm" aria-label="Kỳ sau" @click="shift(1)"><AppIcon name="chevronRight" :size="14" /></BaseButton>
          <b style="margin-left: 8px">{{ periodLabel }}</b>
          <BaseButton :variant="mode === 'month' ? 'primary' : 'secondary'" size="sm" @click="setMode('month')">Tháng</BaseButton>
          <BaseButton :variant="mode === 'week' ? 'primary' : 'secondary'" size="sm" @click="setMode('week')">Tuần</BaseButton>
        </div>
        <span class="faint tabular">{{ halfDays }} buổi vắng</span>
        <DeptSelect v-model="deptId" placeholder="Tất cả phòng" style="width: 210px" @update:model-value="load" />
        <NCheckbox v-model:checked="showPending" @update:checked="load">Hiện đơn chờ duyệt</NCheckbox>
      </div>

      <div class="toc-grid">
        <div v-for="w in ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']" :key="w" class="toc-dow">{{ w }}</div>
        <div v-for="cell in cells" :key="cell.iso" :class="['toc-cell', { other: !cell.inMonth, weekend: cell.weekend, holiday: !!cell.holiday, today: cell.iso === today }]">
          <div class="toc-day tabular">{{ cell.day }} <span v-if="cell.holiday" class="toc-hol">{{ cell.holiday }}</span></div>
          <button
            v-for="(ev, idx) in cell.items"
            :key="idx"
            type="button"
            :disabled="!ev.can_open"
            :class="['toc-ev', { pending: ev.status === 'pending' }]"
            :title="`${ev.full_name} · ${ev.type_name} · ${when(ev)}`"
            @click="ev.can_open && $emit('open', ev.request_id)"
          >
            {{ ev.full_name }} ({{ ev.type_name }}, {{ when(ev) }})
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NCheckbox } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { fmtDate, pad2, PART_LABELS, todayIso } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

defineEmits(['open']);
const today = todayIso();
const cursor = ref(new Date());
const deptId = ref(null);
const showPending = ref(true);
const todayItems = ref([]);
const items = ref([]);
const holidays = ref({});

const mode = ref('month');
const iso = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const weekStart = computed(() => { const c = cursor.value; return new Date(c.getFullYear(), c.getMonth(), c.getDate() - ((c.getDay() + 6) % 7)); });
const periodLabel = computed(() => {
  if (mode.value === 'month') return `Tháng ${pad2(cursor.value.getMonth() + 1)}/${cursor.value.getFullYear()}`;
  return `Tuần ${fmtDate(range.value.from)} – ${fmtDate(range.value.to)}`;
});
const when = (e) => (e.from_time ? `${e.from_time}-${e.to_time}` : PART_LABELS[e.part] || e.part);
// Mỗi người mỗi ngày: nghỉ cả ngày = 2 buổi, nghỉ sáng/chiều/theo giờ = 1 buổi.
const halfDays = computed(() => items.value
  .filter((x) => String(x.date).slice(0, 10) >= range.value.from && String(x.date).slice(0, 10) <= range.value.to)
  .reduce((n, x) => n + (x.part === 'full' && !x.from_time ? 2 : 1), 0));
const range = computed(() => {
  if (mode.value === 'week') {
    const s = weekStart.value;
    return { from: iso(s), to: iso(new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6)), first: s };
  }
  const y = cursor.value.getFullYear();
  const m = cursor.value.getMonth();
  const first = new Date(y, m, 1);
  const last = new Date(y, m + 1, 0);
  return {
    from: `${y}-${pad2(m + 1)}-01`,
    to: `${y}-${pad2(m + 1)}-${pad2(last.getDate())}`,
    first,
    last
  };
});

const cells = computed(() => {
  const { first } = range.value;
  const startDow = (first.getDay() + 6) % 7;
  const start = mode.value === 'week' ? first : new Date(first.getFullYear(), first.getMonth(), 1 - startDow);
  const arr = [];
  for (let i = 0; i < (mode.value === 'week' ? 7 : 42); i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = iso(d);
    arr.push({
      iso: key, day: d.getDate(), inMonth: mode.value === 'week' || d.getMonth() === first.getMonth(),
      weekend: d.getDay() === 0 || d.getDay() === 6,
      holiday: holidays.value[key] || '',
      items: items.value.filter((x) => String(x.date).slice(0, 10) === key)
    });
  }
  return arr;
});

function shift(delta) {
  const c = cursor.value;
  cursor.value = mode.value === 'week' ? new Date(c.getFullYear(), c.getMonth(), c.getDate() + 7 * delta) : new Date(c.getFullYear(), c.getMonth() + delta, 1);
  load();
}
function setMode(m) { mode.value = m; load(); }
function goToday() { cursor.value = new Date(); load(); }

async function load() {
  const [td, cal] = await Promise.allSettled([
    timeoffApi.today(),
    timeoffApi.calendar({ from: range.value.from, to: range.value.to, department_id: deptId.value || undefined, pending: showPending.value ? 1 : 0 })
  ]);
  if (td.status === 'fulfilled') todayItems.value = td.value?.items || [];
  if (cal.status === 'fulfilled') {
    items.value = cal.value?.items || [];
    const hmap = {};
    for (const h of cal.value?.holidays || []) hmap[h.date] = h.name;
    holidays.value = hmap;
  }
}
onMounted(load);
</script>

<style scoped>
.toc-stack { display: flex; flex-direction: column; gap: 14px; }
.toc-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; }
.toc-card h3 { margin: 0 0 10px; font-size: 14.5px; }
.toc-today-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
.toc-today-item { text-align: left; display: flex; flex-direction: column; gap: 2px; padding: 9px 11px; border-radius: var(--r-sm); border: 1px solid var(--border); background: var(--surface-2); font-size: 12.5px; }
.toc-bar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 12px; }
.toc-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); border-top: 1px solid var(--border); border-left: 1px solid var(--border); }
.toc-dow { padding: 6px; font-size: 12px; font-weight: 700; text-align: center; background: var(--surface-2); border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); }
.toc-cell { min-height: 82px; padding: 5px; border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 2px; }
.toc-cell.weekend { background: var(--surface-2); }
.toc-cell.holiday { background: var(--warn-soft); }
.toc-cell.today { background: var(--accent-soft); }
.toc-cell.other { opacity: 0.5; }
.toc-day { font-size: 11.5px; font-weight: 700; }
.toc-hol { color: var(--warn); font-size: 10px; font-weight: 600; }
.toc-ev { border: none; text-align: left; font-size: 10.5px; padding: 1px 4px; border-radius: 4px; background: var(--info-soft); color: var(--info); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.toc-ev:disabled { cursor: default; }
.toc-ev.pending { background: var(--surface-3); color: var(--ink-soft); border: 1px dashed var(--border-strong); }
</style>
