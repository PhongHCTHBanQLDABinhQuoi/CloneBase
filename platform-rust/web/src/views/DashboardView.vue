<template>
  <div>
    <PageHeader title="Bảng điều hành" :subtitle="subtitle">
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="reload">
          <AppIcon name="refresh" :size="14" /><span>Làm mới</span>
        </BaseButton>
        <BaseButton variant="ghost" size="sm" class="no-print" @click="printPage">
          <AppIcon name="printer" :size="14" /><span>In</span>
        </BaseButton>
      </template>
    </PageHeader>

    <DashboardTabs active="main" :count="boardCount" />

    <div class="db-filters no-print">
      <NSelect v-model:value="preset" :options="presetOpts" style="width: 150px" @update:value="onPresetChange" />
      <template v-if="preset === 'custom'">
        <NDatePicker v-model:formatted-value="customFrom" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" @update:formatted-value="reload" />
        <NDatePicker v-model:formatted-value="customTo" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" @update:formatted-value="reload" />
      </template>
      <NSelect
        v-if="scopeDepts.length > 1"
        v-model:value="deptId"
        :options="scopeDepts.map((d) => ({ value: d.id, label: d.name }))"
        clearable
        :placeholder="scopeAll ? 'Toàn Ban' : 'Các phòng tôi phụ trách'"
        style="width: 220px"
        @update:value="reload"
      />
    </div>

    <StateView :state="viewState" icon="chart" :message="errorMsg" :show-retry="!forbidden" @retry="reload">
      <template v-if="forbidden" #action>
        <RouterLink to="/dashboard/boards">Mở Bảng tùy chỉnh</RouterLink>
      </template>

      <div v-if="mainData" class="db-stack">
        <DashboardWidgets widget-key="kpi_tiles" :dash="mainData" />
        <DashboardWidgets widget-key="tasks_by_dept" :dash="mainData" />
        <div class="db-grid2">
          <DashboardWidgets widget-key="tasks_trend" :dash="mainData" />
          <DashboardWidgets widget-key="requests" :dash="mainData" />
        </div>
        <div class="db-grid2">
          <DashboardWidgets widget-key="workflow" :dash="mainData" />
          <DashboardWidgets widget-key="docs" :dash="mainData" />
        </div>
        <div class="db-grid2">
          <DashboardWidgets widget-key="meetings" :dash="mainData" />
          <DashboardWidgets widget-key="timeoff" :dash="mainData" />
        </div>
      </div>

      <p v-if="mainData" class="faint db-note">
        Số liệu chỉ đọc, tổng hợp trực tiếp từ các phân hệ.
        {{ scopeAll ? 'Bạn đang xem phạm vi toàn Ban.' : 'Bạn đang xem phạm vi phòng mình phụ trách.' }}
        Bấm vào con số để mở danh sách tương ứng.
      </p>
    </StateView>

  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { NDatePicker, NSelect } from 'naive-ui';
import { dashboardApi } from '@/api/dashboard';
import { useAuthStore } from '@/stores/auth';
import { useUrlState } from '@/composables/useUrlState';
import { fmtDate, fmtDateTime, pad2, todayIso } from '@/utils/format';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import DashboardWidgets from './dashboard/DashboardWidgets.vue';
import DashboardTabs from './dashboard/DashboardTabs.vue';

const auth = useAuthStore();
const canMain = computed(() => auth.hasPerm('dashboard.view') || auth.hasPerm('dashboard.view_all'));

const defaultFrom = `${new Date().getFullYear()}-${pad2(new Date().getMonth() + 1)}-01`;
const defaultTo = todayIso();
const { state: filterState, sync: syncFilters, route, router } = useUrlState(
  { preset: 'month', from: '', to: '', dept: '' },
  {
    types: { preset: 'string', from: 'date', to: 'date', dept: 'string' },
    validators: { preset: ['month', 'last_month', 'quarter', 'year', 'd30', 'd90', 'custom'] }
  }
);
const preset = computed({
  get: () => filterState.preset || 'month',
  set: (v) => syncFilters({ preset: v, ...(v === 'custom' ? { from: customFrom.value, to: customTo.value } : { from: '', to: '' }) })
});
const customFrom = computed({
  get: () => filterState.from || defaultFrom,
  set: (v) => syncFilters({ from: v || '' })
});
const customTo = computed({
  get: () => filterState.to || defaultTo,
  set: (v) => syncFilters({ to: v || '' })
});
const deptId = computed({
  get: () => (filterState.dept ? Number(filterState.dept) || null : null),
  set: (v) => syncFilters({ dept: v ? String(v) : '' })
});

const presetOpts = [
  { value: 'month', label: 'Tháng này' },
  { value: 'last_month', label: 'Tháng trước' },
  { value: 'quarter', label: 'Quý này' },
  { value: 'year', label: 'Năm nay' },
  { value: 'd30', label: '30 ngày qua' },
  { value: 'd90', label: '90 ngày qua' },
  { value: 'custom', label: 'Tùy chọn' }
];

const loading = ref(true);
const errorMsg = ref('');
const forbidden = ref(false);
const mainData = ref(null);
const boardCount = ref(null);

const scopeDepts = computed(() => mainData.value?.scope?.departments || []);
const scopeAll = computed(() => mainData.value?.scope?.all || false);

const subtitle = computed(() => {
  if (mainData.value?.range) return `${mainData.value.scope?.label || ''} · ${fmtDate(mainData.value.range.from)} – ${fmtDate(mainData.value.range.to)} · Cập nhật ${fmtDateTime(mainData.value.generated_at)}`;
  return 'Tổng hợp số liệu vận hành';
});

const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));

function rangeObj() {
  const t = new Date();
  const y = t.getFullYear();
  const m = t.getMonth();
  const fmt = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  if (preset.value === 'custom') return { from: customFrom.value, to: customTo.value };
  if (preset.value === 'last_month') return { from: fmt(new Date(y, m - 1, 1)), to: fmt(new Date(y, m, 0)) };
  if (preset.value === 'quarter') return { from: fmt(new Date(y, Math.floor(m / 3) * 3, 1)), to: todayIso() };
  if (preset.value === 'year') return { from: `${y}-01-01`, to: todayIso() };
  if (preset.value === 'd30') return { from: fmt(new Date(y, m, t.getDate() - 29)), to: todayIso() };
  if (preset.value === 'd90') return { from: fmt(new Date(y, m, t.getDate() - 89)), to: todayIso() };
  return { from: `${y}-${pad2(m + 1)}-01`, to: todayIso() };
}

async function reload() {
  loading.value = true; errorMsg.value = ''; forbidden.value = false;
  try {
    mainData.value = await dashboardApi.main({ ...rangeObj(), department_id: deptId.value || undefined });
  } catch (e) {
    mainData.value = null;
    forbidden.value = e.status === 403;
    errorMsg.value = e.message || 'Không tải được bảng điều hành.';
  } finally {
    loading.value = false;
  }
}
function onPresetChange() { if (preset.value !== 'custom') reload(); }
function printPage() { window.print(); }

onMounted(() => {
  // Liên kết kiểu cũ `?board=` / `?tab=boards`, và người không có quyền xem số liệu chung.
  const { board, tab, ...rest } = route.query;
  if (/^\d+$/.test(board || '')) return router.replace({ path: `/dashboard/boards/${board}`, query: rest });
  if (tab === 'boards' || !canMain.value) return router.replace('/dashboard/boards');
  dashboardApi.boards().then((list) => { boardCount.value = list.length; }).catch(() => {});
  reload();
});
</script>

<style scoped>
.db-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 14px; }
.db-stack { display: flex; flex-direction: column; gap: 16px; }
.db-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.db-note { font-size: 12px; margin: 0; }
@media (max-width: 960px) { .db-grid2 { grid-template-columns: 1fr; } }
@media print { .no-print { display: none !important; } .db-grid2 { grid-template-columns: 1fr; } }
</style>
