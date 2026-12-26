<template>
  <div>
    <PageHeader title="Bảng điều hành" :subtitle="subtitle">
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="reload">
          <AppIcon name="refresh" :size="14" /><span>Làm mới</span>
        </BaseButton>
        <BaseButton variant="ghost" size="sm" class="no-print" @click="printPage">
          <AppIcon name="printer" :size="14" /><span>In / PDF</span>
        </BaseButton>
        <BaseButton variant="ghost" size="sm" class="no-print" :disabled="!mainData" :loading="exporting" @click="exportXlsx">
          <AppIcon name="download" :size="14" /><span>Excel</span>
        </BaseButton>
        <BaseButton variant="ghost" size="sm" class="no-print" @click="digestOpen = true">
          <AppIcon name="bell" :size="14" /><span>Nhận định kỳ</span>
        </BaseButton>
      </template>
    </PageHeader>

    <DashboardTabs active="main" :count="boardCount" />

    <div class="db-filters no-print">
      <NSelect v-model:value="preset" :options="presetOpts" style="width: 150px" @update:value="onPresetChange" />
      <label class="db-date">Từ
        <NDatePicker :formatted-value="shownRange.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" :clearable="false" @update:formatted-value="(v) => editRange('from', v)" />
      </label>
      <label class="db-date">Đến
        <NDatePicker :formatted-value="shownRange.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" :clearable="false" @update:formatted-value="(v) => editRange('to', v)" />
      </label>
      <NSelect
        v-if="scopeDepts.length"
        v-model:value="deptId"
        :options="deptOptions"
        clearable
        :placeholder="scopeAll ? 'Toàn Ban' : 'Các phòng tôi phụ trách'"
        style="width: 220px"
        @update:value="reload"
      />
      <label class="db-compare"><input v-model="compare" type="checkbox" @change="loadPrevious" /> So với kỳ trước</label>
    </div>

    <StateView :state="viewState" icon="chart" :message="errorMsg" :show-retry="!forbidden" @retry="reload">
      <template v-if="forbidden" #action>
        <RouterLink to="/dashboard/boards">Mở Bảng tùy chỉnh</RouterLink>
      </template>

      <div v-if="mainData" class="db-stack">
        <DashboardWidgets widget-key="kpi_tiles" :dash="mainData" />
        <CompareCard v-if="compare && previous" :current="mainData" :previous="previous" :prev-range="prevRange" />
        <WidgetProjects v-if="extras.projects" :dept-id="deptId" />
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
        <WidgetKpiRank v-if="extras.kpi_rank" />
      </div>

      <p v-if="mainData" class="faint db-note">
        Số liệu chỉ đọc, tổng hợp trực tiếp từ các phân hệ.
        {{ scopeAll ? 'Bạn đang xem phạm vi toàn Ban.' : 'Bạn đang xem phạm vi phòng mình phụ trách.' }}
        Bấm vào con số để mở danh sách tương ứng.
      </p>
    </StateView>

    <DigestModal :open="digestOpen" @close="digestOpen = false" />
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
import WidgetProjects from './dashboard/WidgetProjects.vue';
import WidgetKpiRank from './dashboard/WidgetKpiRank.vue';
import CompareCard from './dashboard/CompareCard.vue';
import DigestModal from './dashboard/DigestModal.vue';
import { portalApi } from '@/api/portal';
import { useToastStore } from '@/stores/toast';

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

const toast = useToastStore();
const digestOpen = ref(false);
const exporting = ref(false);
const extras = ref({});
const compare = ref(false);
const previous = ref(null);
const prevRange = ref({ from: '', to: '' });

// Kỳ trước dài đúng bằng kỳ đang xem và kết thúc ngay trước ngày đầu kỳ.
function previousRange({ from, to }) {
  const day = 86400000;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  return { from: iso(a - (b - a) - day), to: iso(a - day) };
}
async function loadPrevious() {
  previous.value = null;
  if (!compare.value) return;
  try {
    prevRange.value = previousRange(rangeObj());
    previous.value = await dashboardApi.main({ ...prevRange.value, department_id: deptId.value || undefined });
  } catch (e) {
    toast.push(e.message || 'Không tải được số liệu kỳ trước.', 'danger');
  }
}
async function exportXlsx() {
  exporting.value = true;
  try {
    await dashboardApi.exportXlsx({ ...rangeObj(), department_id: deptId.value || undefined });
  } catch (e) {
    toast.push(e.message || 'Không xuất được Excel.', 'danger');
  } finally {
    exporting.value = false;
  }
}

async function reload() {
  loading.value = true; errorMsg.value = ''; forbidden.value = false;
  try {
    mainData.value = await dashboardApi.main({ ...rangeObj(), department_id: deptId.value || undefined });
    loadPrevious();
  } catch (e) {
    mainData.value = null;
    forbidden.value = e.status === 403;
    errorMsg.value = e.message || 'Không tải được bảng điều hành.';
  } finally {
    loading.value = false;
  }
}
const shownRange = computed(() => rangeObj());
// Sửa một trong hai ô ngày thì kỳ tự chuyển sang "Tùy chọn", giữ nguyên ô còn lại.
function editRange(key, value) {
  if (!value) return;
  const next = { ...shownRange.value, [key]: value };
  syncFilters({ preset: 'custom', ...next });
  reload();
}
// Phòng con thụt lề bằng "— " theo số cấp cha nằm trong phạm vi đang xem.
const deptOptions = computed(() => {
  const byId = new Map(scopeDepts.value.map((d) => [d.id, d]));
  const depth = (d) => {
    let n = 0;
    for (let p = byId.get(d.parent_id); p && n < 5; p = byId.get(p.parent_id)) n += 1;
    return n;
  };
  return scopeDepts.value.map((d) => ({ value: d.id, label: `${'— '.repeat(depth(d))}${d.name}` }));
});
function onPresetChange() { if (preset.value !== 'custom') reload(); }
function printPage() { window.print(); }

onMounted(async () => {
  // Liên kết kiểu cũ `?board=` / `?tab=boards`, và người không có quyền xem số liệu chung.
  const { board, tab, ...rest } = route.query;
  if (/^\d+$/.test(board || '')) return router.replace({ path: `/dashboard/boards/${board}`, query: rest });
  if (tab === 'boards' || !canMain.value) return router.replace('/dashboard/boards');
  // Bảng người dùng đã ghim làm trang chủ; mở từ thẻ "Tổng quan" (?main=1) thì ở lại đây.
  if (!Object.keys(route.query).length) {
    const home = await portalApi.prefs().then((p) => p?.home_board_id).catch(() => null);
    if (home) return router.replace(`/dashboard/boards/${home}`);
  }
  dashboardApi.extraWidgets().then((r) => {
    extras.value = Object.fromEntries((r.widgets || []).map((w) => [w.key, w.available]));
  }).catch(() => {});
  dashboardApi.boards().then((list) => { boardCount.value = list.length; }).catch(() => {});
  reload();
});
</script>

<style scoped>
.db-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 14px; }
.db-stack { display: flex; flex-direction: column; gap: 16px; }
.db-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.db-note { font-size: 12px; margin: 0; }
.db-date { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; }
.db-date :deep(.n-date-picker) { width: 140px; }
.db-compare { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; min-height: 32px; }
@media (max-width: 960px) { .db-grid2 { grid-template-columns: 1fr; } }
@media print {
  .no-print { display: none !important; }
  .db-grid2 { grid-template-columns: 1fr; }
  .db-stack { gap: 10px; }
  /* Bản in A4: bỏ bóng đổ, ép in đúng màu biểu đồ, không cắt đôi thẻ giữa hai trang. */
  .db-stack :deep(*) { box-shadow: none !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .db-stack :deep(svg) { max-width: 100%; }
  .db-grid2 > :deep(*) { break-inside: avoid; min-width: 0; }
}
</style>
