<template>
  <div class="tr-toolbar">
    <NSelect v-model:value="by" :options="BY" class="tr-sel" @update:value="() => load()" />
    <NInputNumber v-model:value="year" :min="2000" :max="2100" :precision="0" clearable placeholder="Mọi năm" class="tr-sel" @update:value="() => load()" />
    <NSelect v-if="meta.perms.manage" v-model:value="dept" :options="allDeptOptions" clearable filterable placeholder="Toàn cơ quan" class="tr-sel" @update:value="() => load()" />
    <NSelect v-else-if="meta.perms.manager" v-model:value="dept" :options="managedDeptOptions" clearable placeholder="Phòng phụ trách" class="tr-sel" @update:value="() => load()" />
    <span class="tr-grow" />
    <BaseButton variant="ghost" size="sm" :loading="busy === 'xlsx'" @click="exportAs('xlsx')">Excel</BaseButton>
    <BaseButton variant="ghost" size="sm" :loading="busy === 'csv'" @click="exportAs('csv')">CSV</BaseButton>
  </div>
  <p v-if="data" class="faint">Phạm vi: {{ SCOPE[data.scope] || data.scope }}. Lọc năm theo ngày ghi danh.</p>
  <StateView :state="state" :message="message" icon="chart" :title="state === 'empty' ? 'Chưa có dữ liệu báo cáo' : ''" @retry="load">
    <DataTable :key="data?.by" :columns="cols" :rows="rows" row-key="_key" :clickable="false" :scroll-x="980">
      <template #cell-rate="{ value }"><span class="tabular">{{ pct(value) }}</span></template>
      <template #cell-avg_score="{ value }"><span class="tabular">{{ pct(value) }}</span></template>
      <template #cell-hours="{ value }"><span class="tabular">{{ num(value) }}</span></template>
      <template #cell-progress_pct="{ value }"><span class="tabular">{{ pct(value) }}</span></template>
      <template #cell-best_percent="{ value }"><span class="tabular">{{ pct(value) }}</span></template>
      <template #cell-due_date="{ value }">{{ fmtDate(value) }}</template>
      <template #cell-completed_at="{ value }">{{ fmtDate(value) }}</template>
      <template #cell-status="{ row }"><StatusChip :tone="enrChip(row, meta).tone">{{ enrChip(row, meta).label }}</StatusChip></template>
    </DataTable>
    <TruncationNotice :truncated="trunc.truncated" :shown="rows.length" :total="trunc.total" />
  </StateView>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import TruncationNotice from '@/components/shared/TruncationNotice.vue';
import { useDirectoryStore } from '@/stores/directory';
import { fmtDate } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { enrChip, num, pct, useAction, useLoader } from './trainingShared';

const props = defineProps({ meta: { type: Object, required: true } });
const dir = useDirectoryStore();
const { busy, run } = useAction();
const BY = [
  { value: 'course', label: 'Theo khóa học' }, { value: 'department', label: 'Theo phòng' },
  { value: 'person', label: 'Theo người' }, { value: 'detail', label: 'Chi tiết' },
  { value: 'ack', label: 'Xác nhận đã đọc quy chế theo phòng' }
];
const SCOPE = { self: 'của cá nhân bạn', departments: 'theo phòng', all: 'toàn cơ quan' };
const by = ref('course');
const year = ref(null);
const dept = ref(null);
const allDeptOptions = computed(() => dir.depts.map((d) => ({ value: d.id, label: d.name })));
// Trưởng phòng: chỉ bày phòng máy chủ cho xem (báo cáo theo phòng không lọc đã giới hạn đúng phạm vi).
const managedDeptOptions = ref([]);
async function loadManagedDepts() {
  try {
    const r = await trainingApi.reports({ by: 'department' });
    managedDeptOptions.value = (r?.rows || []).filter((x) => x.id).map((x) => ({ value: x.id, label: x.name }));
  } catch {
    managedDeptOptions.value = [];
  }
}
const query = () => ({ by: by.value, year: year.value, department_id: dept.value });
const trunc = reactive({ total: null, truncated: false });
const { data, state, message, load } = useLoader(async () => {
  const r = await trainingApi.reportsMeta(query());
  trunc.total = r.total;
  trunc.truncated = r.truncated;
  return r.data;
}, { isEmpty: (d) => !d?.rows?.length });
const rows = computed(() => (data.value?.rows || []).map((r, i) => ({ ...r, _key: r.id ?? (r.course_id ? `${r.course_id}-${r.department_id}` : `n${i}`) })));

const agg = [
  { key: 'enrolled', label: 'Ghi danh', width: 100, align: 'right' },
  { key: 'completed', label: 'Hoàn thành', width: 110, align: 'right' },
  { key: 'in_progress', label: 'Đang học', width: 100, align: 'right' },
  { key: 'overdue', label: 'Quá hạn', width: 90, align: 'right' },
  { key: 'rate', label: 'Tỷ lệ', width: 90, align: 'right' },
  { key: 'avg_score', label: 'Điểm TB', width: 90, align: 'right' },
  { key: 'hours', label: 'Giờ đã học', width: 100, align: 'right' }
];
const HEAD = {
  course: [{ key: 'title', label: 'Khóa học', minWidth: 240 }],
  department: [{ key: 'name', label: 'Phòng', minWidth: 220 }, { key: 'people', label: 'Số người', width: 100, align: 'right' }],
  person: [{ key: 'full_name', label: 'Họ và tên', minWidth: 180 }, { key: 'department_name', label: 'Phòng', width: 180 }]
};
const cols = computed(() => {
  const b = data.value?.by || 'course';
  if (b === 'ack') {
    return [
      { key: 'title', label: 'Quy chế, tài liệu', minWidth: 240 }, { key: 'name', label: 'Phòng', width: 200 },
      { key: 'enrolled', label: 'Được giao', width: 100, align: 'right' }, { key: 'acked', label: 'Đã xác nhận', width: 110, align: 'right' },
      { key: 'not_acked', label: 'Chưa xác nhận', width: 120, align: 'right' }, { key: 'rate', label: 'Tỷ lệ', width: 90, align: 'right' }
    ];
  }
  if (b !== 'detail') return [...HEAD[b], ...agg];
  return [
    { key: 'full_name', label: 'Họ và tên', minWidth: 160 }, { key: 'department_name', label: 'Phòng', width: 150 },
    { key: 'title', label: 'Khóa học', minWidth: 200 }, { key: 'due_date', label: 'Hạn', width: 110 },
    { key: 'progress_pct', label: 'Tiến độ', width: 90, align: 'right' }, { key: 'best_percent', label: 'Điểm', width: 80, align: 'right' },
    { key: 'status', label: 'Trạng thái', width: 130 }, { key: 'completed_at', label: 'Hoàn thành', width: 110 },
    { key: 'certificate_no', label: 'Chứng nhận', width: 140 }
  ];
});
const exportAs = (fmt) => run(fmt, () => trainingApi.exportReport(query(), fmt));
onMounted(() => {
  if (props.meta?.perms?.manage) dir.load();
  else if (props.meta?.perms?.manager) loadManagedDepts();
  load();
});
</script>
