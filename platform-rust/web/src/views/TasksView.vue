<template>
  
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
      <DeptSelect v-if="scope === 'dept' || scope === 'all'" v-model="filters.department_id" placeholder="Phòng" style="width: 180px" @update:model-value="apply" />
      <NCheckbox v-model:checked="filters.overdue" @update:checked="apply">Quá hạn</NCheckbox>
      <TaskViewsMenu :active-id="vid" :snapshot="viewConfig" @apply="applyView" @select="selectView" @reset="resetView" />
      <div class="tk-mode-switch">
        <BaseButton v-for="m in modes" :key="m.key" :variant="viewMode === m.key ? 'primary' : 'ghost'" size="sm" :aria-label="m.label" :title="m.label" :aria-pressed="viewMode === m.key" @click="setViewMode(m.key)">
          <AppIcon :name="m.icon" :size="14" />
        </BaseButton>
      </div>
      <BaseButton variant="ghost" size="sm" @click="doExport('xlsx')"><AppIcon name="fileSpreadsheet" :size="14" /><span>Excel</span></BaseButton>
    </FilterBar>

    <div v-if="rangeNote" class="tk-note">
      <StatusChip tone="info">Đang lọc: {{ rangeNote }}</StatusChip>
      <BaseButton variant="ghost" size="sm" @click="clearRange">Bỏ lọc này</BaseButton>
    </div>

    <div v-if="viewMode === 'list'" class="tk-listbar">
      <span class="faint">Nhóm theo</span>
      <NSelect :value="groupBy" :options="GROUP_OPTIONS" size="small" style="width: 170px" @update:value="setGroup" />
      <NPopover trigger="click" placement="bottom-start">
        <template #trigger><BaseButton variant="secondary" size="sm"><AppIcon name="columns" :size="14" /><span>Cột hiển thị</span></BaseButton></template>
        <NCheckboxGroup :value="cols" @update:value="setCols">
          <div class="tk-cols"><NCheckbox v-for="c in ALL_TASK_COLUMNS" :key="c.id" :value="c.id" :label="c.label" :disabled="c.id === 'title'" /></div>
        </NCheckboxGroup>
        <BaseButton variant="ghost" size="sm" @click="setCols(DEFAULT_VISIBLE_COLS)">Mặc định</BaseButton>
      </NPopover>
      <span class="faint">{{ tasks.length }} công việc</span>
    </div>

    <TaskBulkBar v-if="viewMode === 'list'" :ids="checkedIds" :projects="projects" :labels="labels" @clear="checkedIds = []" @done="onBulkDone" />

    <form v-if="viewMode === 'list' && canCreate" class="tk-quick" @submit.prevent="quickAdd">
      <NInput v-model:value="quickTitle" :maxlength="500" :disabled="quickSaving" placeholder="Gõ tên việc rồi nhấn Enter — giao cho chính bạn" aria-label="Thêm nhanh công việc" />
    </form>

    <!-- Lịch tự tải theo tháng đang xem nên nằm ngoài StateView (không bị dựng lại khi danh sách tải). -->
    <TaskCalendarView v-if="viewMode === 'calendar'" :query="calendarQuery" @open="(t) => router.push(`/tasks/${t.id}`)" @pick-day="filterByDay" />

    <StateView v-else :state="viewState" icon="tasks" title="Chưa có công việc nào phù hợp" :message="errorMsg" @retry="load">
      <template #action>
        <BaseButton v-if="canCreate" variant="primary" @click="formOpen = true">Giao công việc đầu tiên</BaseButton>
      </template>

      <TaskKanbanBoard v-if="viewMode === 'kanban'" :tasks="tasks" @open="(t) => router.push(`/tasks/${t.id}`)" @moved="load" />
      <TaskGanttView v-else-if="viewMode === 'gantt'" :tasks="tasks" :milestones="allMilestones" @open="(t) => router.push(`/tasks/${t.id}`)" @export="doExportGantt" @milestone-changed="loadMilestones" />
      <TaskListTable v-else v-model:checked="checkedIds" :tasks="tasks" :cols="cols" :group-by="groupBy" :labels="labels" @open="(t) => (quickId = t.id)" @changed="onBulkDone" />
    </StateView>

    <TaskQuickDrawer :task-id="quickId" @close="quickId = null" @full="(id) => router.push(`/tasks/${id}`)" @changed="onBulkDone" />
    <TaskFormModal :open="formOpen" :projects="projects" :labels="labels" @close="formOpen = false" @saved="(id) => { formOpen = false; if (id) router.push(`/tasks/${id}`); else load(); }" />

    <!-- Labels manager modal -->
    <BaseModal :open="labelsOpen" title="Quản lý nhãn công việc" width="540px" @close="labelsOpen = false; cancelEditLabel()">
      <div class="tk-lbl-form">
        <div class="field-row">
          <NInput v-model:value="labelForm.name" placeholder="Tên nhãn..." />
          <NSelect v-model:value="labelForm.color" :options="LABEL_COLORS" />
        </div>
        <div style="display: flex; gap: 8px; margin-top: 8px">
          <NInput v-model:value="labelForm.description" placeholder="Mô tả ngắn (không bắt buộc)..." style="flex: 1" />
          <BaseButton v-if="editingLabelId" variant="ghost" @click="cancelEditLabel">Hủy</BaseButton>
          <BaseButton variant="primary" :disabled="!labelForm.name.trim()" @click="saveLabel">{{ editingLabelId ? 'Lưu' : 'Thêm' }}</BaseButton>
        </div>
      </div>
      <div v-for="l in labels" :key="l.id" class="tk-lbl-row">
        <div style="display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1">
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
            <span class="tk-lbl-chip" :style="labelColorStyle(l.tone)">{{ l.name }}</span>
            <span class="faint tabular">{{ l.task_count ?? 0 }} việc</span>
          </div>
          <span v-if="l.description" class="faint">{{ l.description }}</span>
        </div>
        <div v-if="l.can_manage" style="display: flex; gap: 4px; flex-shrink: 0">
          <BaseButton variant="secondary" size="sm" @click="startEditLabel(l)">Sửa</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="delLabel(l.id)">Xóa</BaseButton>
        </div>
      </div>
    </BaseModal>

    <TaskConfigModal :open="configOpen" @close="configOpen = false" @saved="loadMeta" />
  
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NCheckbox, NCheckboxGroup, NDropdown, NInput, NPopover, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { useAbort } from '@/composables/useAbort';
import { fmtDate } from '@/utils/format';
import { labelColorStyle } from '@/utils/status';
import { ALL_TASK_COLUMNS, DEFAULT_VISIBLE_COLS, GROUP_OPTIONS, parseCols, TASK_FLAG_OPTIONS, TASK_PRIORITY, TASK_STATUS } from './tasks/tasksShared';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import TaskBulkBar from './tasks/TaskBulkBar.vue';
import TaskListTable from './tasks/TaskListTable.vue';
import TaskViewsMenu from './tasks/TaskViewsMenu.vue';
import TaskFormModal from './tasks/TaskFormModal.vue';
import TaskQuickDrawer from './tasks/TaskQuickDrawer.vue';
import TaskKanbanBoard from './tasks/TaskKanbanBoard.vue';
import TaskGanttView from './tasks/TaskGanttView.vue';
import TaskCalendarView from './tasks/TaskCalendarView.vue';
import TaskConfigModal from './tasks/TaskConfigModal.vue';

const router = useRouter();
const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();
const { route, setQuery, getParam } = useUrlQuery();
const { createController } = useAbort();

const counts = ref({});
const tasks = ref([]);
const projects = ref([]);
const labels = ref([]);
const allMilestones = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const checkedIds = ref([]);

const COLS_KEY = 'bql_tasks_cols';
const FILTER_KEYS = ['priority', 'flag', 'assignee_id', 'due_from', 'due_to', 'done_from', 'done_to'];

function stored(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
function store(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

const scope = ref('mine');
const viewMode = ref('list');
const groupBy = ref('');
const cols = ref([...DEFAULT_VISIBLE_COLS]);
const vid = ref('');
const q = ref('');
const filters = reactive({
  status: 'open', priority: null, flag: null, label_id: null, department_id: null, overdue: false,
  assignee_id: '', due_from: '', due_to: '', done_from: '', done_to: ''
});

/** Đổ trạng thái màn hình từ một bộ tham số (URL hoặc cấu hình chế độ xem đã lưu). */
function restore(src) {
  const get = (k) => String((Array.isArray(src[k]) ? src[k][0] : src[k]) ?? '');
  scope.value = get('scope') || 'mine';
  q.value = get('q');
  const status = src.status === undefined ? 'open' : get('status');
  filters.status = status === 'all' ? '' : status;
  for (const k of FILTER_KEYS) filters[k] = get(k) || (k === 'priority' || k === 'flag' ? null : '');
  filters.label_id = get('label_id') ? Number(get('label_id')) : null;
  filters.department_id = get('department_id') ? Number(get('department_id')) : null;
  filters.overdue = get('overdue') === '1';
  groupBy.value = GROUP_OPTIONS.some((g) => g.value === get('group')) ? get('group') : '';
  cols.value = parseCols(get('cols') || stored(COLS_KEY));
  viewMode.value = get('view') || stored('bql_tasks_view') || 'list';
  vid.value = get('vid');
}
restore(route.query);

const formOpen = ref(false);
const quickId = ref(null);
const quickTitle = ref('');
const quickSaving = ref(false);
async function quickAdd() {
  const title = quickTitle.value.trim();
  if (!title || quickSaving.value) return;
  quickSaving.value = true;
  try {
    await tasksApi.create({ title, assignee_id: auth.user?.id });
    quickTitle.value = '';
    await onBulkDone();
  } catch (e) {
    toast.push(e.message, 'error');
  } finally {
    quickSaving.value = false;
  }
}
const labelsOpen = ref(false);
const configOpen = ref(false);
const editingLabelId = ref(null);
const labelForm = reactive({ name: '', color: 'blue', description: '' });
const LABEL_COLORS = [
  { value: 'blue', label: 'Xanh dương' },
  { value: 'green', label: 'Xanh lá' },
  { value: 'orange', label: 'Cam' },
  { value: 'red', label: 'Đỏ' },
  { value: 'violet', label: 'Tím' },
  { value: 'cyan', label: 'Xanh ngọc' },
  { value: 'gray', label: 'Xám' }
];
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
  { key: 'list', icon: 'layoutList', label: 'Danh sách' },
  { key: 'kanban', icon: 'columns', label: 'Kanban' },
  { key: 'gantt', icon: 'gantt', label: 'Gantt' },
  { key: 'calendar', icon: 'calendarDays', label: 'Lịch' }
];
const moreMenuOpts = computed(() => [
  ...(canCreate.value ? [{ label: 'Nhập từ Excel', key: 'import' }] : []),
  { label: 'Quản lý nhãn', key: 'labels' },
  { label: 'Xuất Gantt Excel', key: 'gantt' },
  { label: 'Xuất CSV', key: 'csv' },
  ...((auth.hasPerm('tasks.config') || auth.user?.is_admin) ? [{ label: 'Cấu hình phân hệ', key: 'config' }] : [])
]);

const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !tasks.value.length ? 'empty' : 'ready'));

/** Bộ lọc gửi máy chủ. Phạm vi "Tất cả" là không gửi `scope`. */
function queryObj() {
  return {
    scope: scope.value === 'all' ? '' : scope.value,
    q: q.value.trim(),
    status: filters.status || '',
    priority: filters.priority || '',
    flag: filters.flag || '',
    label_id: filters.label_id || '',
    department_id: filters.department_id || '',
    overdue: filters.overdue ? '1' : '',
    assignee_id: filters.assignee_id || '',
    due_from: filters.due_from || '',
    due_to: filters.due_to || '',
    done_from: filters.done_from || '',
    done_to: filters.done_to || ''
  };
}

const calendarQuery = computed(() => queryObj());

/** Cấu hình để lưu thành chế độ xem — cùng dạng `{ query }` với giao diện cũ. */
function viewConfig() {
  const query = { ...queryObj(), scope: scope.value, view: viewMode.value, group: groupBy.value, cols: cols.value.join(',') };
  return { query: Object.fromEntries(Object.entries(query).filter(([k, v]) => v !== '' || k === 'status')) };
}

function urlQuery() {
  return {
    ...queryObj(),
    scope: scope.value,
    status: filters.status || 'all',
    group: groupBy.value,
    cols: cols.value.join(',') === DEFAULT_VISIBLE_COLS.join(',') ? '' : cols.value.join(','),
    view: viewMode.value === 'list' ? '' : viewMode.value,
    vid: vid.value
  };
}
const syncUrl = () => setQuery(urlQuery());

function applyView(v) {
  restore({ ...(v.config?.query || {}), vid: v.id });
  store(COLS_KEY, cols.value.join(','));
  apply();
}
function selectView(id) { vid.value = id; syncUrl(); }
function resetView() {
  store(COLS_KEY, DEFAULT_VISIBLE_COLS.join(','));
  restore({});
  apply();
}
function setGroup(v) { groupBy.value = v; syncUrl(); }
function setCols(list) {
  cols.value = parseCols(['title', ...list].join(','));
  store(COLS_KEY, cols.value.join(','));
  syncUrl();
}

const rangeNote = computed(() => {
  const part = (label, from, to) => (from || to ? `${label}${from ? ` từ ${fmtDate(from)}` : ''}${to ? ` đến ${fmtDate(to)}` : ''}` : '');
  return [
    filters.assignee_id ? `chủ trì: ${dir.userName(Number(filters.assignee_id))}` : '',
    part('hạn hoàn thành', filters.due_from, filters.due_to),
    part('hoàn thành', filters.done_from, filters.done_to)
  ].filter(Boolean).join(', ');
});
function clearRange() {
  Object.assign(filters, { assignee_id: '', due_from: '', due_to: '', done_from: '', done_to: '' });
  apply();
}

async function onBulkDone() {
  await Promise.all([loadMeta(), load()]);
}

async function loadMilestones() {
  try {
    const r = await tasksApi.milestones({});
    allMilestones.value = Array.isArray(r) ? r : [];
  } catch { allMilestones.value = []; }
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
  if (viewMode.value === 'gantt') loadMilestones();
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
function apply() { syncUrl(); load(); }
function debouncedLoad() { clearTimeout(timer); timer = setTimeout(apply, 300); }
function setViewMode(m) {
  viewMode.value = m;
  store('bql_tasks_view', m);
  if (m === 'gantt' && !allMilestones.value.length) loadMilestones();
  syncUrl();
}
function filterByDay(iso) { filters.due_from = iso; filters.due_to = iso; viewMode.value = 'list'; apply(); }

async function doExport(format) { try { await tasksApi.exportList(queryObj(), format); } catch (e) { toast.push(e.message, 'error'); } }
async function doExportGantt() { try { await tasksApi.exportGantt(queryObj()); } catch (e) { toast.push(e.message, 'error'); } }

function onMoreMenu(key) {
  if (key === 'import') router.push('/tasks/import');
  else if (key === 'labels') labelsOpen.value = true;
  else if (key === 'gantt') doExportGantt();
  else if (key === 'csv') doExport('csv');
  else if (key === 'config') configOpen.value = true;
}
function startEditLabel(l) {
  editingLabelId.value = l.id;
  labelForm.name = l.name || '';
  labelForm.color = l.tone || 'blue';
  labelForm.description = l.description || '';
}
function cancelEditLabel() {
  editingLabelId.value = null;
  labelForm.name = '';
  labelForm.color = 'blue';
  labelForm.description = '';
}
async function saveLabel() {
  const body = { name: labelForm.name.trim(), tone: labelForm.color || 'blue', description: labelForm.description.trim() };
  try {
    if (editingLabelId.value) await tasksApi.updateLabel(editingLabelId.value, body);
    else await tasksApi.createLabel(body);
    cancelEditLabel();
    loadMeta();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function delLabel(id) {
  try { await tasksApi.deleteLabel(id); loadMeta(); } catch (e) { toast.push(e.message, 'error'); }
}

// Liên kết trong chính trang (vd thông báo "/tasks?scope=...") đổi URL mà không dựng lại màn.
watch(() => route.query, (now) => {
  if (route.path !== '/tasks') return;
  const mine = Object.fromEntries(Object.entries(urlQuery()).filter(([, v]) => v !== '').map(([k, v]) => [k, String(v)]));
  const same = Object.keys({ ...mine, ...now }).every((k) => k === 'new' || String(now[k] ?? '') === String(mine[k] ?? ''));
  if (!same) { restore(now); load(); }
});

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
.tk-quick { margin-bottom: 10px; max-width: 560px; }
.tk-mode-switch { display: inline-flex; gap: 2px; border: 1px solid var(--border); border-radius: var(--r-sm); padding: 2px; background: var(--surface); }
.tk-listbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.tk-note { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.tk-cols { display: flex; flex-direction: column; gap: 4px; margin-bottom: 6px; }
.tk-lbl-form { margin-bottom: 14px; padding-bottom: 12px; border-bottom: 1px solid var(--border); }
.tk-lbl-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface-2); margin-bottom: 6px; }
.tk-lbl-chip { padding: 2px 9px; border-radius: var(--r-pill); border: 1px solid; font-size: 12.5px; font-weight: 600; }
</style>
