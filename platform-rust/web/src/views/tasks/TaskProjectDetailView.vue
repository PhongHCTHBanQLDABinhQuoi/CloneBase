<template>
  
    <div style="margin-bottom: 10px">
      <RouterLink to="/tasks/projects" class="pd-a"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách dự án</span></RouterLink>
    </div>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="project" class="pd-wrap">
        <PageHeader :title="project.name" :subtitle="`${project.code || ''} · ${project.department_name || 'Chưa gắn phòng'}`">
          <template #actions>
            <StatusChip :tone="project.status === 'closed' ? 'todo' : 'done'">{{ project.status === 'closed' ? 'Đã đóng' : 'Đang thực hiện' }}</StatusChip>
            <BaseButton variant="secondary" @click="exportExcel">Xuất Excel</BaseButton>
            <BaseButton variant="primary" @click="taskFormOpen = true"><AppIcon name="plus" :size="14" /><span>Thêm việc</span></BaseButton>
          </template>
        </PageHeader>

        <div class="pd-tabs" role="tablist">
          <button v-for="t in visibleTabs" :key="t.key" type="button" role="tab" :class="['pd-tab', { active: activeTab === t.key }]" @click="activeTab = t.key">
            {{ t.label }}
          </button>
        </div>

        <!-- Công việc -->
        <div v-if="activeTab === 'tasks'">
          <div class="pd-sub-bar">
            <div style="display: flex; gap: 4px">
              <BaseButton v-for="m in viewModes" :key="m.key" :variant="mode === m.key ? 'primary' : 'secondary'" size="sm" @click="mode = m.key">{{ m.label }}</BaseButton>
            </div>
            <BaseButton v-if="project.can_manage" variant="ghost" size="sm" @click="secModal = true">+ Nhóm việc</BaseButton>
            <BaseButton v-if="project.can_manage" variant="ghost" size="sm" @click="msModal = true">+ Mốc dự án</BaseButton>
          </div>
          <TaskKanbanBoard v-if="mode === 'kanban'" :tasks="tasks" :sections="project.sections || []" mode="section" @open="(t) => router.push(`/tasks/${t.id}`)" @moved="loadTasks" />
          <TaskGanttView v-else-if="mode === 'gantt'" :tasks="tasks" :milestones="project.milestones || []" @open="(t) => router.push(`/tasks/${t.id}`)" @export="exportGantt" />
          <TaskCalendarView v-else-if="mode === 'calendar'" :tasks="tasks" @open="(t) => router.push(`/tasks/${t.id}`)" />
          <DataTable v-else :columns="taskCols" :rows="tasks" @row-click="(t) => router.push(`/tasks/${t.id}`)">
            <template #cell-due_date="{ row }">{{ fmtDate(row.due_date) }}</template>
            <template #cell-progress="{ row }">{{ row.progress || 0 }}%</template>
            <template #cell-status="{ row }"><StatusChip :tone="statusMeta(TASK_STATUS, row.status).tone">{{ statusMeta(TASK_STATUS, row.status).label }}</StatusChip></template>
          </DataTable>
        </div>

        <!-- Tổng quan -->
        <div v-else-if="activeTab === 'overview' && overview" class="pd-ov">
          <div class="pd-tiles">
            <StatTile label="Tiến độ chung" :value="`${overview.progress || 0}%`" />
            <StatTile label="Tổng công việc" :value="overview.total || 0" />
            <StatTile label="Quá hạn" :value="overview.overdue || 0" tone="danger" />
            <StatTile label="Đến hạn 7 ngày" :value="overview.due_week || 0" tone="review" />
          </div>
          <section class="pd-card">
            <h3>Theo thành viên</h3>
            <DataTable :columns="memberCols" :rows="overview.members || []" :clickable="false" :pagination="false" />
          </section>
        </div>

        <!-- Thảo luận -->
        <CommentsPanel v-else-if="activeTab === 'discuss'" entity="task_project" :entity-id="project.id" />

        <!-- Tài liệu -->
        <AttachmentsPanel v-else-if="activeTab === 'docs'" entity="task_project" :entity-id="project.id" :can-upload="!!project.can_upload" />

        <!-- Hoạt động -->
        <section v-else-if="activeTab === 'activity'" class="pd-card">
          <h3>Hoạt động dự án</h3>
          <ApprovalTimeline :items="activityItems" />
        </section>

        <!-- Báo cáo tiến độ SPI -->
        <div v-else-if="activeTab === 'progress' && progressData">
          <div class="pd-tiles">
            <StatTile label="% thực tế" :value="`${progressData.summary?.actual_pct ?? 0}%`" />
            <StatTile label="% kế hoạch" :value="`${progressData.summary?.planned_pct ?? 0}%`" />
            <StatTile label="Chỉ số SPI" :value="progressData.summary?.spi ?? '—'" />
            <StatTile label="Độ lệch ngày" :value="progressData.summary?.deviation_days ?? 0" />
          </div>
          <BaseButton variant="secondary" @click="exportProgress">Xuất báo cáo tiến độ Excel</BaseButton>
        </div>

        <!-- Cấu hình -->
        <section v-else-if="activeTab === 'settings' && project.can_manage" class="pd-card">
          <h3>Kiểm soát dự án</h3>
          <div class="pd-checks">
            <NCheckbox v-model:checked="settingsForm.lock_result">Khóa kết quả sau khi hoàn thành</NCheckbox>
            <NCheckbox v-model:checked="settingsForm.require_due">Bắt buộc nhập hạn hoàn thành</NCheckbox>
            <NCheckbox v-model:checked="settingsForm.require_description">Bắt buộc nhập mô tả</NCheckbox>
            <NCheckbox v-model:checked="settingsForm.dep_auto_shift">Tự dời ngày khi việc trước thay đổi</NCheckbox>
          </div>
          <div style="display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap">
            <BaseButton variant="primary" @click="saveSettings">Lưu cấu hình</BaseButton>
            <BaseButton variant="secondary" @click="toggleProjectStatus">{{ project.status === 'closed' ? 'Mở lại dự án' : 'Đóng dự án' }}</BaseButton>
            <BaseButton variant="secondary" @click="saveTemplate">Lưu thành mẫu</BaseButton>
            <BaseButton variant="danger" @click="delOpen = true">Xóa dự án</BaseButton>
          </div>
        </section>
      </div>
    </StateView>

    <TaskFormModal :open="taskFormOpen" :default-project-id="project?.id" :projects="project ? [project] : []" @close="taskFormOpen = false" @saved="() => { taskFormOpen = false; loadTasks(); }" />
    <BaseModal :open="secModal" title="Thêm nhóm việc" width="400px" @close="secModal = false">
      <NInput v-model:value="newSecName" placeholder="Tên nhóm / giai đoạn..." />
      <template #footer><BaseButton variant="ghost" @click="secModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="addSection">Thêm</BaseButton></template>
    </BaseModal>
    <BaseModal :open="msModal" title="Thêm mốc dự án" width="420px" @close="msModal = false">
      <div class="field-group"><label>Tên mốc *</label><NInput v-model:value="msForm.name" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Ngày mốc *</label><NDatePicker v-model:formatted-value="msForm.date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <template #footer><BaseButton variant="ghost" @click="msModal = false">Hủy</BaseButton><BaseButton variant="primary" @click="addMilestone">Thêm</BaseButton></template>
    </BaseModal>
    <ConfirmModal :open="delOpen" title="Xóa dự án" message="Bạn có chắc muốn xóa dự án này?" ok-text="Xóa" danger @close="delOpen = false" @confirm="deleteProject" />
  
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NCheckbox, NDatePicker, NInput } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import { statusMeta, TASK_STATUS } from '@/utils/status';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatTile from '@/components/ui/StatTile.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline.vue';
import TaskFormModal from './TaskFormModal.vue';
import TaskKanbanBoard from './TaskKanbanBoard.vue';
import TaskGanttView from './TaskGanttView.vue';
import TaskCalendarView from './TaskCalendarView.vue';

const route = useRoute();
const router = useRouter();
const toast = useToastStore();

const project = ref(null);
const tasks = ref([]);
const overview = ref(null);
const activityItems = ref([]);
const progressData = ref(null);
const loading = ref(true);
const errStatus = ref(0);
const errorMsg = ref('');
const activeTab = ref('tasks');
const mode = ref('kanban');

const taskFormOpen = ref(false);
const secModal = ref(false);
const newSecName = ref('');
const msModal = ref(false);
// Mốc dự án dùng cột `date` bên máy chủ (crates/platform-web/src/tasks/project.rs).
const msForm = reactive({ name: '', date: null });
const delOpen = ref(false);
const settingsForm = reactive({ lock_result: false, require_due: false, require_description: false, dep_auto_shift: false });

const viewModes = [
  { key: 'kanban', label: 'Kanban' },
  { key: 'list', label: 'Danh sách' },
  { key: 'gantt', label: 'Gantt' },
  { key: 'calendar', label: 'Lịch' }
];
const visibleTabs = computed(() => {
  const base = [
    { key: 'tasks', label: 'Công việc' },
    { key: 'overview', label: 'Tổng quan' },
    { key: 'discuss', label: 'Thảo luận' },
    { key: 'docs', label: 'Tài liệu' },
    { key: 'activity', label: 'Hoạt động' },
    { key: 'progress', label: 'Báo cáo tiến độ' }
  ];
  if (project.value?.can_manage) base.push({ key: 'settings', label: 'Cấu hình' });
  return base;
});

const taskCols = [
  { key: 'code', label: 'Mã', width: 105 },
  { key: 'title', label: 'Công việc', minWidth: 220 },
  { key: 'assignee_name', label: 'Chủ trì', width: 145 },
  { key: 'due_date', label: 'Hạn', width: 115 },
  { key: 'progress', label: 'Tiến độ', width: 90, align: 'right' },
  { key: 'status', label: 'Trạng thái', width: 135 }
];
const memberCols = [
  { key: 'full_name', label: 'Thành viên', minWidth: 180 },
  { key: 'total', label: 'Tổng việc', align: 'right', width: 100 },
  { key: 'done', label: 'Hoàn thành', align: 'right', width: 110 },
  { key: 'overdue', label: 'Quá hạn', align: 'right', width: 100 }
];

const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errStatus.value === 403) return 'forbidden';
  if (errStatus.value === 404) return 'not-found';
  if (errorMsg.value) return 'error';
  return 'ready';
});

async function load() {
  loading.value = true;
  errStatus.value = 0;
  errorMsg.value = '';
  try {
    project.value = await tasksApi.projectDetail(route.params.id);
    // Máy chủ trả các cờ thẳng trên dự án (0/1), không gói trong `settings`.
    for (const k of Object.keys(settingsForm)) settingsForm[k] = !!project.value?.[k];
    applyLink();
    await loadTasks();
  } catch (e) {
    errStatus.value = e.status || 0;
    errorMsg.value = e.message || 'Không tải được dự án.';
  } finally {
    loading.value = false;
  }
}

/** Liên kết từ thông báo: ?tab=discuss, ?view=list. */
function applyLink() {
  if (visibleTabs.value.some((t) => t.key === route.query.tab)) activeTab.value = route.query.tab;
  if (viewModes.some((m) => m.key === route.query.view)) mode.value = route.query.view;
}
watch(() => [route.query.tab, route.query.view], () => { if (project.value) applyLink(); });

async function loadTasks() {
  const r = await tasksApi.list({ project_id: route.params.id, status: '', limit: 500 });
  tasks.value = (Array.isArray(r) ? r : (r?.items || [])).filter((t) => !t.parent_id);
}

watch(activeTab, async (t) => {
  if (!project.value) return;
  if (t === 'overview') overview.value = await tasksApi.projectOverview(project.value.id).catch(() => null);
  else if (t === 'activity') {
    const r = await tasksApi.projectActivity(project.value.id, { limit: 50 }).catch(() => null);
    activityItems.value = r?.items || [];
  } else if (t === 'progress') progressData.value = await tasksApi.projectProgress(project.value.id, {}).catch(() => null);
});

async function addSection() {
  if (!newSecName.value.trim()) return;
  try { await tasksApi.addSection(project.value.id, { name: newSecName.value.trim() }); secModal.value = false; newSecName.value = ''; load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function addMilestone() {
  try { await tasksApi.addMilestone(project.value.id, { ...msForm }); msModal.value = false; msForm.name = ''; msForm.date = null; load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function saveSettings() {
  try { await tasksApi.setProjectSettings(project.value.id, { ...settingsForm }); toast.push('Đã lưu cấu hình dự án.', 'success'); } catch (e) { toast.push(e.message, 'error'); }
}
async function toggleProjectStatus() {
  const next = project.value.status === 'closed' ? 'active' : 'closed';
  try { await tasksApi.setProjectStatus(project.value.id, next); load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function saveTemplate() {
  try { await tasksApi.saveProjectTemplate(project.value.id, { name: project.value.name }); toast.push('Đã lưu thành mẫu dự án.', 'success'); } catch (e) { toast.push(e.message, 'error'); }
}
async function deleteProject() {
  try { await tasksApi.deleteProject(project.value.id); router.replace('/tasks/projects'); } catch (e) { toast.push(e.message, 'error'); }
}
async function exportExcel() { try { await tasksApi.exportList({ project_id: project.value.id, status: '' }); } catch (e) { toast.push(e.message, 'error'); } }
async function exportGantt() { try { await tasksApi.exportGantt({ project_id: project.value.id }); } catch (e) { toast.push(e.message, 'error'); } }
async function exportProgress() { try { await tasksApi.exportProjectProgress(project.value.id, {}); } catch (e) { toast.push(e.message, 'error'); } }

watch(() => route.params.id, load, { immediate: true });
</script>

<style scoped>
.pd-a { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; color: var(--accent-strong); }
.pd-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.pd-tab { padding: 6px 13px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.pd-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.pd-sub-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.pd-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.pd-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 16px 18px; }
.pd-card h3 { margin: 0 0 12px; font-size: 15px; }
.pd-checks { display: flex; flex-direction: column; gap: 10px; }
@media (max-width: 820px) { .pd-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
