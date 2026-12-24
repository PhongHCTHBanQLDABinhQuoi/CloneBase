<template>
  <AppShell>
    <PageHeader title="Công việc – Dự án" subtitle="Giao việc, theo dõi tiến độ Kanban / Gantt / Lịch và đánh giá kết quả">
      <template #actions>
        <RouterLink to="/tasks/projects"><BaseButton variant="secondary">Dự án</BaseButton></RouterLink>
        <RouterLink to="/tasks/recurring"><BaseButton variant="secondary">Việc lặp lại</BaseButton></RouterLink>
        <RouterLink v-if="hasDirectReports" to="/tasks/team"><BaseButton variant="secondary">Nhân viên</BaseButton></RouterLink>
        <RouterLink to="/tasks/report"><BaseButton variant="secondary">Thống kê</BaseButton></RouterLink>
        <NDropdown :options="moreMenuOpts" trigger="click" @select="onMoreMenu">
          <BaseButton variant="secondary" aria-label="Thêm công cụ"><AppIcon name="more" :size="16" /></BaseButton>
        </NDropdown>
        <BaseButton v-if="canCreate" variant="primary" @click="formOpen = true">
          <AppIcon name="plus" :size="15" />
          <span>Giao việc</span>
        </BaseButton>
      </template>
    </PageHeader>

    <!-- 7 scope tabs -->
    <div class="tk-tabs" role="tablist">
      <button
        v-for="t in scopeTabs"
        :key="t.key"
        type="button"
        role="tab"
        :aria-selected="scope === t.key"
        :class="['tk-tab', { active: scope === t.key }]"
        @click="switchScope(t.key)"
      >
        <span>{{ t.label }}</span>
        <span v-if="counts[t.key]" class="tk-cnt tabular">{{ counts[t.key] }}</span>
      </button>
    </div>

    <!-- Filters -->
    <FilterBar v-model="q" placeholder="Tìm tên việc, mã CV, nhãn..." @update:model-value="debouncedLoad">
      <NSelect v-model:value="filters.status" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 145px" @update:value="apply" />
      <NSelect v-model:value="filters.priority" :options="prioOpts" clearable placeholder="Ưu tiên" style="width: 130px" @update:value="apply" />
      <NSelect v-model:value="filters.flag" :options="TASK_FLAG_OPTIONS" clearable placeholder="Cờ" style="width: 150px" @update:value="apply" />
      <NSelect v-if="labels.length" v-model:value="filters.label_id" :options="labels.map((l) => ({ value: l.id, label: l.name }))" clearable placeholder="Nhãn" style="width: 135px" @update:value="apply" />
      <NCheckbox v-model:checked="filters.overdue" @update:checked="apply">Quá hạn</NCheckbox>
      <div class="tk-mode-switch">
        <BaseButton v-for="m in modes" :key="m.key" :variant="viewMode === m.key ? 'primary' : 'ghost'" size="sm" @click="setViewMode(m.key)">
          <AppIcon :name="m.icon" :size="14" />
        </BaseButton>
      </div>
      <BaseButton variant="ghost" size="sm" @click="doExport('xlsx')"><AppIcon name="fileSpreadsheet" :size="14" /><span>Excel</span></BaseButton>
    </FilterBar>

    <!-- Bulk toolbar -->
    <div v-if="viewMode === 'list' && checkedIds.length > 0" class="tk-bulk-bar">
      <span>Đã chọn <b>{{ checkedIds.length }}</b> công việc</span>
      <BaseButton variant="secondary" size="sm" @click="bulkAction('doing')">Đang thực hiện</BaseButton>
      <BaseButton variant="danger" size="sm" @click="bulkCancelOpen = true">Hủy việc</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="checkedIds = []">Bỏ chọn</BaseButton>
    </div>

    <StateView :state="viewState" icon="tasks" title="Chưa có công việc nào phù hợp" :message="errorMsg" @retry="load">
      <template #action>
        <BaseButton v-if="canCreate" variant="primary" @click="formOpen = true">Giao công việc đầu tiên</BaseButton>
      </template>

      <TaskKanbanBoard v-if="viewMode === 'kanban'" :tasks="tasks" @open="(t) => router.push(`/tasks/${t.id}`)" @moved="load" />
      <TaskGanttView v-else-if="viewMode === 'gantt'" :tasks="tasks" @open="(t) => router.push(`/tasks/${t.id}`)" @export="doExportGantt" />
      <TaskCalendarView v-else-if="viewMode === 'calendar'" :tasks="tasks" @open="(t) => router.push(`/tasks/${t.id}`)" @pick-day="filterByDay" />
      <DataTable
        v-else
        :columns="columns"
        :rows="tasks"
        checkable
        v-model:checked-keys="checkedIds"
        :scroll-x="920"
        @row-click="(t) => router.push(`/tasks/${t.id}`)"
      >
        <template #cell-title="{ row }">
          <div>
            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap">
              <StatusChip v-if="row.is_urgent" tone="danger">Khẩn</StatusChip>
              <b>{{ row.title }}</b>
            </div>
            <div class="faint" style="display: flex; gap: 8px; flex-wrap: wrap">
              <span v-if="row.code" class="mono">{{ row.code }}</span>
              <span v-if="row.project_name">{{ row.project_name }}</span>
              <span v-if="row.sub_count">{{ row.sub_done || 0 }}/{{ row.sub_count }} việc con</span>
              <span v-if="row.check_count">{{ row.check_done || 0 }}/{{ row.check_count }} bước</span>
            </div>
          </div>
        </template>
        <template #cell-due_date="{ row }">
          <span :class="{ 'tk-late': row.overdue, 'tk-soon': !row.overdue && isDueSoon(row.due_date) }">
            {{ fmtDate(row.due_date) }}
          </span>
        </template>
        <template #cell-priority="{ row }">
          <StatusChip :tone="statusMeta(TASK_PRIORITY, row.priority).tone">{{ statusMeta(TASK_PRIORITY, row.priority).label }}</StatusChip>
        </template>
        <template #cell-progress="{ row }">
          <div class="tk-prog-cell">
            <div class="tk-prog-bar"><div class="tk-prog-fill" :style="{ width: `${Math.min(100, Number(row.progress) || 0)}%` }" /></div>
            <span class="tabular faint">{{ row.progress || 0 }}%</span>
          </div>
        </template>
        <template #cell-status="{ row }">
          <div style="display: flex; flex-direction: column; gap: 3px; align-items: flex-start">
            <StatusChip :tone="statusMeta(TASK_STATUS, row.status).tone">{{ statusMeta(TASK_STATUS, row.status).label }}</StatusChip>
            <StatusChip v-if="row.overdue" tone="danger">Quá hạn</StatusChip>
          </div>
        </template>
      </DataTable>
    </StateView>

    <TaskFormModal :open="formOpen" :projects="projects" :labels="labels" @close="formOpen = false" @saved="(id) => { formOpen = false; if (id) router.push(`/tasks/${id}`); else load(); }" />
    <ConfirmModal :open="bulkCancelOpen" title="Hủy hàng loạt" reason-mode="required" reason-label="Lý do hủy" ok-text="Hủy các việc đã chọn" danger @close="bulkCancelOpen = false" @confirm="doBulkCancel" />

    <!-- Labels manager modal -->
    <BaseModal :open="labelsOpen" title="Quản lý nhãn công việc" width="480px" @close="labelsOpen = false">
      <div style="display: flex; gap: 8px; margin-bottom: 12px">
        <NInput v-model:value="newLabelName" placeholder="Tên nhãn mới..." style="flex: 1" />
        <BaseButton variant="primary" :disabled="!newLabelName.trim()" @click="addLabel">Thêm</BaseButton>
      </div>
      <div v-for="l in labels" :key="l.id" class="tk-lbl-row">
        <span class="tk-lbl-chip" :style="labelColorStyle(l.color)">{{ l.name }}</span>
        <BaseButton v-if="l.can_manage" variant="ghost" size="sm" @click="delLabel(l.id)">Xóa</BaseButton>
      </div>
    </BaseModal>
  </AppShell>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NCheckbox, NDropdown, NInput, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { useAbort } from '@/composables/useAbort';
import { fmtDate } from '@/utils/format';
import { labelColorStyle, statusMeta } from '@/utils/status';
import { isDueSoon, TASK_FLAG_OPTIONS, TASK_PRIORITY, TASK_STATUS } from './tasks/tasksShared';
import AppShell from '@/components/layout/AppShell.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import TaskFormModal from './tasks/TaskFormModal.vue';
import TaskKanbanBoard from './tasks/TaskKanbanBoard.vue';
import TaskGanttView from './tasks/TaskGanttView.vue';
import TaskCalendarView from './tasks/TaskCalendarView.vue';

const router = useRouter();
const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();
const { setQuery, getParam } = useUrlQuery();
const { createController } = useAbort();

const counts = ref({});
const tasks = ref([]);
const projects = ref([]);
const labels = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const checkedIds = ref([]);

const scope = ref(getParam('scope', 'mine'));
const viewMode = ref(localStorage.getItem('bql_tasks_view') || 'list');
const q = ref(getParam('q', ''));
const filters = reactive({
  status: getParam('status', 'open'),
  priority: getParam('priority', '') || null,
  flag: getParam('flag', '') || null,
  label_id: getParam('label_id', '') ? Number(getParam('label_id')) : null,
  overdue: getParam('overdue', '') === '1',
  assignee_id: getParam('assignee_id', '') || '',
  due_from: getParam('due_from', '') || '',
  due_to: getParam('due_to', '') || ''
});

const formOpen = ref(false);
const bulkCancelOpen = ref(false);
const labelsOpen = ref(false);
const newLabelName = ref('');
let timer = null;

const canCreate = computed(() => auth.hasPerm('tasks.create') || auth.user?.is_admin);
const hasDirectReports = computed(() => dir.directReports(auth.user?.id).length > 0);
const managesDept = computed(() => dir.managedDeptIds(auth.user?.id).length > 0);

const scopeTabs = computed(() => {
  const list = [
    { key: 'mine', label: 'Tôi chủ trì' },
    { key: 'assigned', label: 'Tôi giao' },
    { key: 'collab', label: 'Tôi phối hợp' },
    { key: 'follow', label: 'Tôi theo dõi' }
  ];
  if (hasDirectReports.value) list.push({ key: 'team', label: 'Nhân viên của tôi' });
  if (managesDept.value) list.push({ key: 'dept', label: 'Phòng tôi' });
  if (auth.hasPerm('tasks.view_all') || auth.user?.is_admin) list.push({ key: 'all', label: 'Tất cả' });
  return list;
});

const statusOpts = [
  { value: 'open', label: 'Đang mở' },
  ...Object.entries(TASK_STATUS).map(([value, m]) => ({ value, label: m.label }))
];
const prioOpts = Object.entries(TASK_PRIORITY).map(([value, m]) => ({ value, label: m.label }));
const modes = [
  { key: 'list', icon: 'layoutList' },
  { key: 'kanban', icon: 'columns' },
  { key: 'gantt', icon: 'gantt' },
  { key: 'calendar', icon: 'calendarDays' }
];
const columns = [
  { key: 'title', label: 'Công việc', minWidth: 250 },
  { key: 'assignee_name', label: 'Chủ trì', width: 145 },
  { key: 'assigner_name', label: 'Người giao', width: 135 },
  { key: 'due_date', label: 'Hạn', width: 115 },
  { key: 'priority', label: 'Ưu tiên', width: 105 },
  { key: 'progress', label: 'Tiến độ', width: 120 },
  { key: 'status', label: 'Trạng thái', width: 130 }
];
const moreMenuOpts = computed(() => [
  ...(canCreate.value ? [{ label: 'Nhập từ Excel', key: 'import' }] : []),
  { label: 'Quản lý nhãn', key: 'labels' },
  { label: 'Xuất Gantt Excel', key: 'gantt' },
  { label: 'Xuất CSV', key: 'csv' }
]);

const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !tasks.value.length ? 'empty' : 'ready'));

function queryObj() {
  return {
    scope: scope.value === 'all' ? '' : scope.value,
    q: q.value.trim(),
    status: filters.status || '',
    priority: filters.priority || '',
    flag: filters.flag || '',
    label_id: filters.label_id || '',
    overdue: filters.overdue ? '1' : '',
    assignee_id: filters.assignee_id || '',
    due_from: filters.due_from || '',
    due_to: filters.due_to || ''
  };
}

async function loadMeta() {
  const [c, p, l] = await Promise.allSettled([
    tasksApi.counts(),
    tasksApi.projects({ status: 'active' }),
    tasksApi.labels()
  ]);
  if (c.status === 'fulfilled') counts.value = c.value || {};
  if (p.status === 'fulfilled') projects.value = Array.isArray(p.value) ? p.value : [];
  if (l.status === 'fulfilled') labels.value = Array.isArray(l.value) ? l.value : [];
}

async function load() {
  loading.value = true;
  errorMsg.value = '';
  checkedIds.value = [];
  const ctrl = createController();
  try {
    const r = await tasksApi.list(queryObj(), { signal: ctrl.signal });
    tasks.value = Array.isArray(r) ? r : (r?.items || []);
  } catch (e) {
    if (e.name === 'AbortError') return;
    errorMsg.value = e.message || 'Không tải được danh sách công việc.';
  } finally {
    loading.value = false;
  }
}

function switchScope(s) { scope.value = s; apply(); }
function apply() { setQuery(queryObj()); load(); }
function debouncedLoad() { clearTimeout(timer); timer = setTimeout(apply, 300); }
function setViewMode(m) {
  viewMode.value = m;
  try { localStorage.setItem('bql_tasks_view', m); } catch { /* ignore */ }
}
function filterByDay(iso) { filters.due_from = iso; filters.due_to = iso; viewMode.value = 'list'; apply(); }

async function bulkAction(status) {
  try {
    const r = await tasksApi.bulk({ ids: checkedIds.value, action: 'status', status });
    toast.push(`Đã cập nhật ${r?.ok || 0} công việc.`, 'success');
    load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function doBulkCancel(reason) {
  try {
    const r = await tasksApi.bulk({ ids: checkedIds.value, action: 'status', status: 'cancelled', note: reason });
    bulkCancelOpen.value = false;
    toast.push(`Đã hủy ${r?.ok || 0} công việc.`, 'success');
    load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function doExport(format) { try { await tasksApi.exportList(queryObj(), format); } catch (e) { toast.push(e.message, 'error'); } }
async function doExportGantt() { try { await tasksApi.exportGantt(queryObj()); } catch (e) { toast.push(e.message, 'error'); } }

function onMoreMenu(key) {
  if (key === 'import') router.push('/tasks/import');
  else if (key === 'labels') labelsOpen.value = true;
  else if (key === 'gantt') doExportGantt();
  else if (key === 'csv') doExport('csv');
}
async function addLabel() {
  try { await tasksApi.createLabel({ name: newLabelName.value.trim(), color: 'blue' }); newLabelName.value = ''; loadMeta(); } catch (e) { toast.push(e.message, 'error'); }
}
async function delLabel(id) {
  try { await tasksApi.deleteLabel(id); loadMeta(); } catch (e) { toast.push(e.message, 'error'); }
}

onMounted(async () => {
  await dir.load();
  await loadMeta();
  await load();
  if (getParam('new') === '1' && canCreate.value) formOpen.value = true;
});
</script>

<style scoped>
.tk-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.tk-tab { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.tk-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.tk-cnt { font-size: 11px; padding: 1px 6px; border-radius: var(--r-pill); background: var(--surface-3); color: var(--ink); }
.tk-tab.active .tk-cnt { background: rgba(255, 255, 255, 0.25); color: #fff; }
.tk-mode-switch { display: inline-flex; gap: 2px; border: 1px solid var(--border); border-radius: var(--r-sm); padding: 2px; background: var(--surface); }
.tk-bulk-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 9px 14px; border-radius: var(--r); background: var(--accent-soft); margin-bottom: 12px; font-size: 13px; }
.tk-late { color: var(--danger); font-weight: 600; }
.tk-soon { color: var(--warn); font-weight: 600; }
.tk-prog-cell { display: flex; align-items: center; gap: 7px; }
.tk-prog-bar { flex: 1; min-width: 50px; height: 6px; border-radius: 6px; background: var(--surface-3); overflow: hidden; }
.tk-prog-fill { height: 100%; background: var(--accent); }
.tk-lbl-row { display: flex; justify-content: space-between; align-items: center; padding: 6px 8px; border-radius: var(--r-sm); background: var(--surface-2); margin-bottom: 6px; }
.tk-lbl-chip { padding: 2px 9px; border-radius: var(--r-pill); border: 1px solid; font-size: 12.5px; font-weight: 600; }
</style>
