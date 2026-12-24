<template>
  <div class="hp">
    <div class="hp-tiles">
      <StatTile label="Hồ sơ hiển thị" :value="rows.length" icon="users" />
      <StatTile label="Đang làm việc" :value="rows.filter((r) => (r.work_status || 'working') === 'working').length" icon="userCheck" tone="ok" />
      <StatTile label="Hợp đồng hết hạn ≤ 30 ngày" :value="expiring" icon="file" tone="warn" />
      <StatTile label="Đề xuất chờ duyệt" :value="pendingChanges ?? '—'" icon="inbox" tone="info" />
    </div>

    <FilterBar v-model="filters.q" placeholder="Tìm họ tên, mã, vị trí, ngạch..." @update:model-value="debounced">
      <DeptSelect v-model="filters.department_id" style="width: 190px" placeholder="Phòng ban" @update:model-value="apply" />
      <NSelect v-model:value="filters.staff_type" :options="toOptions(STAFF_TYPES)" clearable placeholder="Loại nhân sự" style="width: 170px" @update:value="apply" />
      <NSelect v-model:value="filters.work_status" :options="toOptions(WORK_STATUS)" clearable placeholder="Tình trạng" style="width: 160px" @update:value="apply" />
      <NSelect v-model:value="filters.job_position_id" :options="positionOpts" clearable filterable placeholder="Vị trí việc làm" style="width: 190px" @update:value="apply" />
      <NSelect v-model:value="filters.cf" :options="cfOpts" clearable placeholder="Trường tùy chỉnh" style="width: 170px" @update:value="apply" />
      <NInput v-if="filters.cf" v-model:value="filters.cfv" clearable placeholder="Giá trị" style="width: 140px" @update:value="debounced" />
      <label class="hp-check"><NCheckbox v-model:checked="filters.all" @update:checked="apply" /> Cả người đã nghỉ/khóa</label>
      <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>Trích ngang</span></BaseButton>
    </FilterBar>

    <StateView :state="viewState" icon="users" title="Không có hồ sơ trong phạm vi quyền xem" :message="error" @retry="load">
      <DataTable :columns="cols" :rows="rows" :scroll-x="980" @row-click="(r) => $emit('open', r.id)">
        <template #cell-full_name="{ row }">
          <b>{{ row.full_name || row.username || '—' }}</b>
          <div class="faint">{{ row.employee_code || row.username || '' }}<span v-if="row.title"> · {{ row.title }}</span></div>
        </template>
        <template #cell-work_status="{ row }">
          <StatusChip :tone="WORK_TONE[row.work_status || 'working']">{{ WORK_STATUS[row.work_status || 'working'] || row.work_status }}</StatusChip>
        </template>
        <template #cell-contract_end="{ row }">
          <div>{{ row.contract_type || '—' }}</div>
          <div class="faint">{{ row.contract_end ? `đến ${fmtDate(row.contract_end)}` : '' }}</div>
        </template>
        <template #cell-next_raise="{ row }">{{ fmtDate(row.next_raise) }}</template>
        <template #cell-job_position_name="{ row }">{{ row.job_position_name || row.job_position || '—' }}</template>
      </DataTable>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import StateView from '@/components/shared/StateView.vue';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso } from '@/utils/format';
import { hrmApi } from '@/api/hrm';
import { STAFF_TYPES, WORK_STATUS, WORK_TONE, toOptions, useLoader } from './hrmShared';

defineProps({ pendingChanges: { type: Number, default: null } });
defineEmits(['open']);
const toast = useToastStore();

const filters = reactive({ q: '', department_id: null, staff_type: null, work_status: null, job_position_id: null, cf: null, cfv: '', all: false });
const positionOpts = ref([]);
const cfOpts = ref([]);
let timer = null;

function query() {
  return {
    q: filters.q.trim(), department_id: filters.department_id, staff_type: filters.staff_type, work_status: filters.work_status,
    job_position_id: filters.job_position_id, cf: filters.cf, cfv: filters.cf ? filters.cfv : '', status: filters.all ? 'all' : ''
  };
}
const loader = useLoader(() => hrmApi.people(query()), []);
const { error, load } = loader;
const rows = computed(() => loader.data.value || []);
const viewState = loader.view(() => !rows.value.length);
const expiring = computed(() => {
  const limit = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  return rows.value.filter((r) => r.contract_end && r.contract_end >= todayIso() && r.contract_end <= limit).length;
});

const cols = [
  { key: 'full_name', label: 'Cán bộ', minWidth: 200 },
  { key: 'department_name', label: 'Phòng ban', width: 160 },
  { key: 'job_position_name', label: 'Vị trí việc làm', width: 170 },
  { key: 'contract_end', label: 'Hợp đồng', width: 170 },
  { key: 'next_raise', label: 'Nâng bậc dự kiến', width: 130 },
  { key: 'work_status', label: 'Tình trạng', width: 130 }
];

const apply = () => load();
function debounced() { clearTimeout(timer); timer = setTimeout(load, 300); }
async function exportCsv() {
  try { await hrmApi.exportPeople(query()); } catch (e) { toast.push(e.message, 'danger'); }
}

onMounted(async () => {
  load();
  const [p, c] = await Promise.allSettled([hrmApi.positions(), hrmApi.customFields.list(0)]);
  if (p.status === 'fulfilled') positionOpts.value = (p.value?.rows || []).map((x) => ({ value: x.id, label: `${x.code} – ${x.name}` }));
  if (c.status === 'fulfilled') cfOpts.value = (c.value?.rows || []).map((x) => ({ value: x.id, label: x.label }));
});
defineExpose({ reload: load });
</script>

<style scoped>
.hp-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.hp-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-soft); }
@media (max-width: 900px) { .hp-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
