<template>
  
    <PageHeader title="Thống kê công việc" subtitle="Kết quả thực hiện, thời lượng định mức và ma trận ưu tiên">
      <template #actions>
        <RouterLink to="/tasks"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Công việc</span></BaseButton></RouterLink>
        <BaseButton v-if="tab === 'kpi'" variant="secondary" @click="exportKpi('xlsx')">Xuất Excel</BaseButton>
        <BaseButton v-if="tab === 'kpi'" variant="secondary" @click="exportKpi('csv')">Xuất CSV</BaseButton>
        <BaseButton v-if="tab === 'kpi'" variant="ghost" @click="printPage"><AppIcon name="printer" :size="14" /><span>In</span></BaseButton>
        <BaseButton v-if="tab === 'hours'" variant="secondary" @click="exportHours">Xuất Excel</BaseButton>
      </template>
    </PageHeader>

    <div class="tr-tabs">
      <button v-for="t in tabList" :key="t.key" type="button" :class="['tr-tab', { active: tab === t.key }]" @click="tab = t.key">{{ t.label }}</button>
    </div>

    <div v-if="tab !== 'matrix'" class="tr-filters">
      <NDatePicker v-model:formatted-value="filters.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <NDatePicker v-model:formatted-value="filters.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <DeptSelect v-model="filters.department_id" placeholder="Tất cả phòng" style="width: 220px" />
      <BaseButton variant="primary" @click="load">Xem báo cáo</BaseButton>
    </div>
    <div v-else class="tr-filters">
      <NSelect v-model:value="matrixScope" :options="matrixScopeOpts" style="width: 190px" @update:value="load" />
      <NSelect v-if="labels.length" v-model:value="matrixLabelId" :options="labels.map((l) => ({ value: l.id, label: l.name }))" clearable placeholder="Tất cả nhãn" style="width: 180px" @update:value="load" />
      <span class="faint tabular">Tổng: <b>{{ matrixData?.total ?? 0 }}</b> việc</span>
    </div>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="tab === 'kpi'">
        <div class="tr-tiles">
          <StatTile label="Tổng công việc" :value="kpiTotals.total" />
          <StatTile label="Hoàn thành" :value="kpiTotals.completed" tone="done" />
          <StatTile label="Đúng hạn" :value="kpiTotals.onTime" tone="info" />
          <StatTile label="Đang quá hạn" :value="kpiTotals.overdueOpen" tone="danger" />
        </div>
        <DataTable :columns="kpiCols" :rows="kpiRows" @row-click="openPerson">
          <template #cell-completionRate="{ row }">{{ fmtPct(row.completionRate) }}</template>
          <template #cell-onTimeRate="{ row }">{{ fmtPct(row.onTimeRate) }}</template>
          <template #cell-qualityRate="{ row }">{{ fmtPct(row.qualityRate) }}</template>
          <template #cell-earlyRate="{ row }">{{ fmtPct(row.earlyRate) }}</template>
        </DataTable>
      </div>
      <div v-else-if="tab === 'hours'">
        <div v-if="hoursMeta" class="info-banner" style="margin-bottom: 12px">
          <span><b>{{ hoursMeta.working_days }}</b> ngày làm việc · <b>{{ hoursMeta.hours_per_day }}</b> giờ/ngày · Khả năng tối đa <b>{{ hoursMeta.capacity }}</b> giờ/người.</span>
        </div>
        <DataTable :columns="hourCols" :rows="hourRows" :clickable="false">
          <template #cell-load_pct="{ row }">{{ row.load_pct ?? 0 }}%</template>
        </DataTable>
      </div>
      <div v-else class="tr-matrix">
        <div v-for="q in quads" :key="q.key" class="tr-quad">
          <h4>{{ q.label }} ({{ matrixData?.counts?.[q.key] ?? 0 }})</h4>
          <RouterLink v-for="t in matrixData?.quadrants?.[q.key] || []" :key="t.id" :to="`/tasks/${t.id}`" class="tr-m-item">
            <b>{{ t.title }}</b>
            <span class="faint">{{ t.assignee_name || '' }}</span>
          </RouterLink>
          <div v-if="!(matrixData?.quadrants?.[q.key] || []).length" class="faint">Không có việc</div>
        </div>
      </div>
    </StateView>
  
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NDatePicker, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { useAuthStore } from '@/stores/auth';
import { todayIso, yearStartIso } from '@/utils/format';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatTile from '@/components/ui/StatTile.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const router = useRouter();
const toast = useToastStore();
const auth = useAuthStore();
const tabList = [
  { key: 'kpi', label: 'Kết quả thực hiện' },
  { key: 'hours', label: 'Thời lượng & mức tải' },
  { key: 'matrix', label: 'Ma trận ưu tiên' }
];
const tab = ref('kpi');
const filters = reactive({ from: yearStartIso(), to: todayIso(), department_id: null });
const loading = ref(true);
const errorMsg = ref('');
const kpiRows = ref([]);
const hourRows = ref([]);
const hoursMeta = ref(null);
const matrixData = ref(null);
const labels = ref([]);
const matrixScope = ref('mine');
const matrixLabelId = ref(null);
const matrixScopeOpts = computed(() => [
  { value: 'mine', label: 'Tôi chủ trì' },
  { value: 'assigned', label: 'Tôi giao' },
  { value: 'involved', label: 'Tôi liên quan' },
  { value: 'team', label: 'Nhân viên của tôi' },
  { value: 'dept', label: 'Phòng tôi' },
  ...(auth.hasPerm('tasks.view_all') || auth.user?.is_admin ? [{ value: 'all', label: 'Toàn cơ quan' }] : [])
]);
const fmtPct = (v) => (v === null || v === undefined ? '—' : `${v}%`);
const kpiTotals = computed(() => kpiRows.value.reduce((acc, r) => ({
  total: acc.total + (Number(r.total) || 0),
  completed: acc.completed + (Number(r.completed) || 0),
  onTime: acc.onTime + (Number(r.onTime) || 0),
  overdueOpen: acc.overdueOpen + (Number(r.overdueOpen) || 0)
}), { total: 0, completed: 0, onTime: 0, overdueOpen: 0 }));

const quads = [
  { key: 'do', label: '1. Khẩn cấp & Quan trọng (Làm ngay)' },
  { key: 'plan', label: '2. Quan trọng, không khẩn (Lập kế hoạch)' },
  { key: 'delegate', label: '3. Khẩn cấp, không quan trọng (Ủy quyền)' },
  { key: 'later', label: '4. Còn lại (Để sau)' }
];
const kpiCols = [
  { key: 'full_name', label: 'Nhân sự', minWidth: 165 },
  { key: 'total', label: 'Tổng', align: 'right', width: 65 },
  { key: 'completed', label: 'Xong', align: 'right', width: 70 },
  { key: 'onTime', label: 'Đúng hạn', align: 'right', width: 85 },
  { key: 'early', label: 'Vượt tiến độ', align: 'right', width: 105 },
  { key: 'overdueOpen', label: 'Quá hạn', align: 'right', width: 80 },
  { key: 'qualityOk', label: 'Đạt CL', align: 'right', width: 75 },
  { key: 'completionRate', label: 'TL xong', align: 'right', width: 80 },
  { key: 'onTimeRate', label: 'TL đúng hạn', align: 'right', width: 100 },
  { key: 'qualityRate', label: 'TL đạt CL', align: 'right', width: 90 },
  { key: 'earlyRate', label: 'TL vượt', align: 'right', width: 85 }
];
// Phạm vi "Tất cả" (máy chủ tự giới hạn) kèm đúng kỳ đang xem; mặc định "Tôi chủ trì" sẽ ra rỗng.
function openPerson(r) {
  router.push({ path: '/tasks', query: { scope: 'all', status: 'all', assignee_id: r.id, due_from: filters.from || undefined, due_to: filters.to || undefined } });
}
const hourCols = [
  { key: 'full_name', label: 'Nhân sự', minWidth: 180 },
  { key: 'hours_total', label: 'Tổng giờ', align: 'right', width: 95 },
  { key: 'hours_done', label: 'Đã xong (h)', align: 'right', width: 105 },
  { key: 'hours_open', label: 'Đang mở (h)', align: 'right', width: 105 },
  { key: 'hours_overdue', label: 'Quá hạn (h)', align: 'right', width: 105 },
  { key: 'load_pct', label: 'Mức tải', align: 'right', width: 90 }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    if (tab.value === 'kpi') {
      const r = await tasksApi.report({ ...filters });
      kpiRows.value = Array.isArray(r) ? r : (r?.rows || []);
    } else if (tab.value === 'hours') {
      const r = await tasksApi.hoursReport({ ...filters });
      hourRows.value = r?.rows || [];
      hoursMeta.value = r?.working_days !== undefined ? { working_days: r.working_days, hours_per_day: r.hours_per_day, capacity: r.capacity } : null;
    } else {
      if (!labels.value.length) labels.value = await tasksApi.labels().catch(() => []);
      matrixData.value = await tasksApi.matrix({ scope: matrixScope.value, label_id: matrixLabelId.value || '' });
    }
  } catch (e) { errorMsg.value = e.message || 'Không tải được báo cáo.'; }
  finally { loading.value = false; }
}
async function exportKpi(format = 'xlsx') { try { await tasksApi.exportReport({ ...filters }, format); } catch (e) { toast.push(e.message, 'error'); } }
async function exportHours() { try { await tasksApi.exportHoursReport({ ...filters }); } catch (e) { toast.push(e.message, 'error'); } }
function printPage() { window.print(); }
watch(tab, load, { immediate: true });
</script>

<style scoped>
.tr-tabs { display: flex; gap: 6px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.tr-tab { padding: 6px 14px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.tr-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.tr-filters { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 14px; }
.tr-matrix { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.tr-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.tr-quad { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
.tr-quad h4 { margin: 0 0 4px; font-size: 14px; }
.tr-m-item { display: flex; justify-content: space-between; gap: 8px; padding: 7px 10px; border-radius: var(--r-sm); background: var(--surface-2); font-size: 13px; }
@media (max-width: 768px) { .tr-matrix { grid-template-columns: 1fr; } .tr-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
