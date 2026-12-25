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
        <BaseButton variant="primary" size="sm" @click="openNewBoard">
          <AppIcon name="plus" :size="14" /><span>Tạo bảng</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="db-tabs no-print" role="tablist">
      <button v-if="canMain" type="button" role="tab" :class="['db-tab', { active: activeTab === 'main' }]" @click="switchTab('main')">Bảng điều hành chung</button>
      <button type="button" role="tab" :class="['db-tab', { active: activeTab === 'boards' }]" @click="switchTab('boards')">
        Bảng tùy chỉnh ({{ boards.length }})
      </button>
    </div>

    <!-- Period & Dept Filters (main or board detail) -->
    <div v-if="activeTab === 'main' || selectedBoard" class="db-filters no-print">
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
      <template v-if="selectedBoard">
        <BaseButton variant="ghost" size="sm" @click="closeBoard"><AppIcon name="arrowLeft" :size="13" /><span>Tất cả bảng</span></BaseButton>
        <BaseButton v-if="selectedBoard.can_edit" variant="secondary" size="sm" style="margin-left: auto" @click="editBoard(selectedBoard)">Sửa / chia sẻ</BaseButton>
        <BaseButton v-if="selectedBoard.can_edit" variant="danger" size="sm" @click="delBoardOpen = true">Xóa</BaseButton>
      </template>
    </div>

    <StateView :state="viewState" icon="chart" :title="emptyTitle" :message="errorMsg" @retry="reload">
      <!-- Main Dashboard -->
      <div v-if="activeTab === 'main' && mainData" class="db-stack">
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

      <!-- Board Detail -->
      <div v-else-if="selectedBoard && boardData" class="db-board-grid">
        <div
          v-for="(w, idx) in selectedBoard.widgets || []"
          :key="`${w.key}-${idx}`"
          :class="w.size === 'full' ? 'db-full' : 'db-half'"
        >
          <DashboardWidgets
            :widget-key="w.key"
            :title="widgetLabel(w.key)"
            :dash="boardData.dashboard"
            :dash-error="boardData.dashboard_error"
            :my-work="boardData.my_work || []"
            :my-work-error="boardData.my_work_error || ''"
          />
        </div>
      </div>

      <!-- Boards List -->
      <div v-else-if="activeTab === 'boards'" class="db-stack">
        <section>
          <h3 class="db-sec-h">Bảng của tôi ({{ myBoards.length }})</h3>
          <div v-if="!myBoards.length" class="faint">Bạn chưa tạo bảng nào. Bấm “Tạo bảng” để chọn widget theo dõi.</div>
          <div v-else class="db-cards">
            <button v-for="b in myBoards" :key="b.id" type="button" class="db-bcard" @click="openBoard(b.id)">
              <b>{{ b.name }}</b>
              <p v-if="b.description" class="faint">{{ b.description }}</p>
              <div class="faint">{{ (b.widgets || []).length }} widget</div>
            </button>
          </div>
        </section>

        <section v-if="sharedBoards.length">
          <h3 class="db-sec-h">Được chia sẻ với tôi ({{ sharedBoards.length }})</h3>
          <div class="db-cards">
            <button v-for="b in sharedBoards" :key="b.id" type="button" class="db-bcard" @click="openBoard(b.id)">
              <div style="display: flex; justify-content: space-between; gap: 6px; width: 100%">
                <b>{{ b.name }}</b>
                <StatusChip tone="accent">Chia sẻ</StatusChip>
              </div>
              <div class="faint">{{ b.owner_name }} · {{ (b.widgets || []).length }} widget</div>
            </button>
          </div>
        </section>
      </div>
    </StateView>

    <DashboardBoardEditor
      :open="editorOpen"
      :board="editingBoard"
      :library="widgetLib"
      @close="editorOpen = false"
      @saved="onBoardSaved"
    />

    <ConfirmModal
      :open="delBoardOpen"
      title="Xóa bảng điều hành"
      :message="selectedBoard ? `Xóa bảng “${selectedBoard.name}”? Người được chia sẻ cũng sẽ không xem được nữa.` : ''"
      ok-text="Xóa bảng"
      danger
      @close="delBoardOpen = false"
      @confirm="doDeleteBoard"
    />
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NDatePicker, NSelect } from 'naive-ui';
import { dashboardApi } from '@/api/dashboard';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { useUrlState } from '@/composables/useUrlState';
import { fmtDate, fmtDateTime, pad2, todayIso } from '@/utils/format';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import DashboardWidgets from './dashboard/DashboardWidgets.vue';
import DashboardBoardEditor from './dashboard/DashboardBoardEditor.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const toast = useToastStore();

const canMain = computed(() => auth.hasPerm('dashboard.view') || auth.hasPerm('dashboard.view_all') || auth.user?.is_admin);
const activeTab = ref(canMain.value ? (route.query.tab === 'boards' ? 'boards' : 'main') : 'boards');

const defaultFrom = `${new Date().getFullYear()}-${pad2(new Date().getMonth() + 1)}-01`;
const defaultTo = todayIso();
const { state: filterState, sync: syncFilters } = useUrlState(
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
const mainData = ref(null);
const boards = ref([]);
const widgetLib = ref([]);
const selectedBoard = ref(null);
const boardData = ref(null);
const editorOpen = ref(false);
const editingBoard = ref(null);
const delBoardOpen = ref(false);

const myBoards = computed(() => boards.value.filter((b) => b.can_edit));
const sharedBoards = computed(() => boards.value.filter((b) => !b.can_edit));
const scopeDepts = computed(() => (selectedBoard.value ? boardData.value?.scope?.departments : mainData.value?.scope?.departments) || []);
const scopeAll = computed(() => (selectedBoard.value ? boardData.value?.scope?.all : mainData.value?.scope?.all) || false);
const widgetLabel = (k) => widgetLib.value.find((x) => x.key === k)?.label || k;

const subtitle = computed(() => {
  if (selectedBoard.value) return `Bảng tùy chỉnh: ${selectedBoard.value.name}`;
  if (mainData.value?.range) return `${mainData.value.scope?.label || ''} · ${fmtDate(mainData.value.range.from)} – ${fmtDate(mainData.value.range.to)} · Cập nhật ${fmtDateTime(mainData.value.generated_at)}`;
  return 'Tổng hợp số liệu vận hành và bảng điều hành tùy chỉnh';
});

const emptyTitle = computed(() => (activeTab.value === 'boards' ? 'Chưa có bảng điều hành nào' : 'Chưa có số liệu tổng hợp'));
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
  loading.value = true; errorMsg.value = '';
  const rg = rangeObj();
  try {
    const [bList, wLib] = await Promise.allSettled([dashboardApi.boards(), dashboardApi.widgets()]);
    if (bList.status === 'fulfilled') boards.value = Array.isArray(bList.value) ? bList.value : [];
    if (wLib.status === 'fulfilled') widgetLib.value = Array.isArray(wLib.value) ? wLib.value : [];

    if (selectedBoard.value) {
      boardData.value = await dashboardApi.boardData(selectedBoard.value.id, { ...rg, department_id: deptId.value || undefined });
    } else if (activeTab.value === 'main' && canMain.value) {
      mainData.value = await dashboardApi.main({ ...rg, department_id: deptId.value || undefined });
    }
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được bảng điều hành.';
  } finally {
    loading.value = false;
  }
}

function switchTab(t) {
  activeTab.value = t;
  selectedBoard.value = null;
  boardData.value = null;
  const keep = {};
  if (t !== 'main') keep.tab = t;
  if (filterState.preset && filterState.preset !== 'month') keep.preset = filterState.preset;
  if (filterState.preset === 'custom' && filterState.from) keep.from = filterState.from;
  if (filterState.preset === 'custom' && filterState.to) keep.to = filterState.to;
  if (filterState.dept) keep.dept = filterState.dept;
  router.replace({ path: route.path, query: keep });
  reload();
}
function onPresetChange() { if (preset.value !== 'custom') reload(); }

async function openBoard(id) {
  loading.value = true; errorMsg.value = '';
  try {
    selectedBoard.value = await dashboardApi.boardDetail(id);
    activeTab.value = 'boards';
    const nextPreset = selectedBoard.value?.preset || filterState.preset || 'month';
    const query = { tab: 'boards', board: String(id) };
    if (nextPreset !== 'month') query.preset = nextPreset;
    if (nextPreset === 'custom' && filterState.from) query.from = filterState.from;
    if (nextPreset === 'custom' && filterState.to) query.to = filterState.to;
    if (filterState.dept) query.dept = filterState.dept;
    // Chờ địa chỉ (và bộ lọc đọc từ địa chỉ) đổi xong rồi mới tính khoảng thời gian.
    await router.replace({ path: route.path, query });
    await nextTick();
    boardData.value = await dashboardApi.boardData(id, { ...rangeObj(), department_id: deptId.value || undefined });
  } catch (e) { errorMsg.value = e.message; }
  finally { loading.value = false; }
}
function closeBoard() {
  selectedBoard.value = null; boardData.value = null;
  const query = { tab: 'boards' };
  if (filterState.preset && filterState.preset !== 'month') query.preset = filterState.preset;
  if (filterState.dept) query.dept = filterState.dept;
  router.replace({ path: route.path, query });
}
function openNewBoard() { editingBoard.value = null; editorOpen.value = true; }
function editBoard(b) { editingBoard.value = b; editorOpen.value = true; }
function onBoardSaved(id) { editorOpen.value = false; if (id) openBoard(id); else reload(); }
async function doDeleteBoard() {
  try {
    await dashboardApi.deleteBoard(selectedBoard.value.id);
    delBoardOpen.value = false; closeBoard();
    toast.push('Đã xóa bảng điều hành.', 'success');
    reload();
  } catch (e) { toast.push(e.message, 'error'); }
}
function printPage() { window.print(); }

onMounted(async () => {
  await reload();
  if (route.query.board) await openBoard(route.query.board);
});
</script>

<style scoped>
.db-tabs { display: flex; gap: 6px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.db-tab { padding: 6px 14px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.db-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.db-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 14px; }
.db-stack { display: flex; flex-direction: column; gap: 16px; }
.db-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.db-board-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.db-full { grid-column: 1 / -1; }
.db-sec-h { margin: 0 0 10px; font-size: 15px; }
.db-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.db-bcard { text-align: left; display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border-radius: var(--r-lg); border: 1px solid var(--border); background: var(--surface); box-shadow: var(--sh-1); }
.db-bcard:hover { border-color: var(--accent); }
.db-bcard p { margin: 0; font-size: 12.5px; }
@media (max-width: 960px) { .db-grid2, .db-board-grid { grid-template-columns: 1fr; } .db-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 600px) { .db-cards { grid-template-columns: 1fr; } }
@media print { .no-print { display: none !important; } }
</style>
