<template>
  
    <div style="margin-bottom: 10px">
      <RouterLink to="/tasks/projects" class="pd-a"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách dự án</span></RouterLink>
    </div>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="project" class="pd-wrap">
        <PageHeader :title="project.name" :subtitle="headSubtitle">
          <template #actions>
            <StatusChip :tone="project.status === 'closed' ? 'todo' : 'done'">{{ project.status === 'closed' ? 'Đã đóng' : 'Đang thực hiện' }}</StatusChip>
            <BaseButton v-if="project.can_manage" variant="secondary" @click="openEditProject">Sửa dự án</BaseButton>
            <BaseButton variant="secondary" @click="exportExcel">Xuất Excel</BaseButton>
            <BaseButton variant="primary" @click="taskFormOpen = true"><AppIcon name="plus" :size="14" /><span>Thêm việc</span></BaseButton>
          </template>
        </PageHeader>

        <details v-if="(project.members || []).length" class="pd-members">
          <summary>Thành viên ({{ project.members.length }})</summary>
          <span v-for="m in project.members" :key="m.user_id" class="pd-sec-chip">{{ m.full_name }}<b v-if="m.role === 'manager'" class="faint">· quản lý</b></span>
        </details>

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
            <NInput v-model:value="taskFilters.q" size="small" clearable placeholder="Tìm việc..." style="width: 170px" @update:value="debouncedLoadTasks" />
            <NSelect v-model:value="taskFilters.status" :options="statusOpts" size="small" clearable placeholder="Trạng thái" style="width: 130px" @update:value="loadTasks" />
            <UserSelect v-model="taskFilters.assignee_id" placeholder="Chủ trì" style="width: 165px" @update:model-value="loadTasks" />
            <NSelect v-if="labels.length" v-model:value="taskFilters.label_id" :options="labels.map((l) => ({ value: l.id, label: l.name }))" size="small" clearable placeholder="Nhãn" style="width: 130px" @update:value="loadTasks" />
            <NSelect v-model:value="taskFilters.flag" :options="TASK_FLAG_OPTIONS" size="small" clearable placeholder="Cờ" style="width: 135px" @update:value="loadTasks" />
            <NSelect
              v-for="cf in filterableCf"
              :key="cf.id"
              v-model:value="taskFilters.cf[cf.id]"
              :options="(cf.options || []).map((o) => ({ value: o, label: o }))"
              size="small"
              clearable
              :placeholder="cf.name"
              style="width: 145px"
              @update:value="loadTasks"
            />
            <BaseButton v-if="project.can_manage" variant="ghost" size="sm" @click="secModal = true">+ Nhóm việc</BaseButton>
            <BaseButton v-if="project.can_manage" variant="ghost" size="sm" @click="openMsForm(null)">+ Mốc dự án</BaseButton>
          </div>

          <div v-if="project.can_manage && (project.sections || []).length" class="pd-chips-bar">
            <span class="faint">Nhóm việc:</span>
            <span v-for="s in project.sections" :key="s.id" class="pd-sec-chip">
              <span>{{ s.name }}</span>
              <button type="button" class="pd-ic" aria-label="Đổi tên nhóm" @click="openEditSec(s)"><AppIcon name="edit" :size="11" /></button>
              <button type="button" class="pd-ic" aria-label="Xóa nhóm" @click="delSec = s"><AppIcon name="x" :size="11" /></button>
            </span>
          </div>

          <TaskKanbanBoard v-if="mode === 'kanban'" :tasks="tasks" :sections="project.sections || []" mode="section" @open="(t) => router.push(`/tasks/${t.id}`)" @moved="loadTasks" />
          <TaskGanttView v-else-if="mode === 'gantt'" :tasks="tasks" :milestones="ganttMilestones" :project-id="project.id" @open="(t) => router.push(`/tasks/${t.id}`)" @export="exportGantt" @milestone-changed="load" />
          <TaskCalendarView v-else-if="mode === 'calendar'" :query="taskQuery()" expandable @open="(t) => router.push(`/tasks/${t.id}`)" />
          <DataTable v-else :columns="taskCols" :rows="tasks" @row-click="(t) => router.push(`/tasks/${t.id}`)">
            <template #cell-due_date="{ row }">{{ fmtDate(row.due_date) }}</template>
            <template #cell-progress="{ row }">{{ row.progress || 0 }}%</template>
            <template #cell-status="{ row }"><StatusChip :tone="statusMeta(TASK_STATUS, row.status).tone">{{ statusMeta(TASK_STATUS, row.status).label }}</StatusChip></template>
            <template v-for="cf in listCfCols" :key="cf.id" #[`cell-cf_${cf.id}`]="{ row }">
              {{ formatCfCell(row, cf) }}
            </template>
          </DataTable>

          <section v-if="(project.milestones || []).length || project.can_manage" class="pd-card" style="margin-top: 14px">
            <div class="pd-card-head">
              <h3>
                Mốc dự án ({{ (project.milestones || []).length }})
                <span v-if="overdueMsCount" class="pd-late-badge">{{ overdueMsCount }} quá ngày</span>
              </h3>
              <span v-if="nextMilestone" class="faint">Kế tiếp: <b>{{ nextMilestone.name }}</b> ({{ fmtDate(nextMilestone.date) }})</span>
            </div>
            <div v-if="!(project.milestones || []).length" class="faint">Chưa có mốc dự án nào.</div>
            <div v-else class="pd-ms-list">
              <div v-for="m in project.milestones" :key="m.id" class="pd-ms-row">
                <div>
                  <b>{{ m.name }}</b>
                  <span class="faint"> · {{ fmtDate(m.date) }}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 6px">
                  <StatusChip :tone="m.status === 'done' ? 'done' : m.status === 'cancelled' ? 'cancelled' : isMsLate(m) ? 'danger' : 'info'">
                    {{ m.status === 'done' ? 'Đã đạt' : m.status === 'cancelled' ? 'Đã hủy' : isMsLate(m) ? 'Quá ngày' : 'Chưa đạt' }}
                  </StatusChip>
                  <template v-if="project.can_manage">
                    <BaseButton variant="secondary" size="sm" @click="openMsForm(m)">Sửa</BaseButton>
                    <BaseButton variant="ghost" size="sm" @click="delMs = m">Xóa</BaseButton>
                  </template>
                </div>
              </div>
            </div>
          </section>
        </div>

        <!-- Tổng quan -->
        <div v-else-if="activeTab === 'overview' && overview" class="pd-ov">
          <div class="pd-tiles">
            <StatTile label="Tiến độ chung" :value="`${overview.progress || 0}%`" />
            <StatTile label="Tổng công việc" :value="overview.total || 0" />
            <StatTile label="Quá hạn" :value="overview.overdue || 0" tone="danger" />
            <StatTile label="Đến hạn 7 ngày" :value="overview.due_week || 0" tone="review" />
          </div>
          <section v-if="overview.by_status" class="pd-card">
            <h3>Phân bổ theo trạng thái</h3>
            <div class="pd-status-bar">
              <div v-for="seg in statusBars" :key="seg.key" :style="{ flex: seg.count, background: seg.color }" :title="`${seg.label}: ${seg.count}`" />
            </div>
            <div class="pd-status-legend">
              <span v-for="seg in statusBars" :key="seg.key" class="faint"><b :style="{ color: seg.color }">●</b> {{ seg.label }}: {{ seg.count }}</span>
            </div>
          </section>
          <section v-if="(overview.milestones_upcoming || []).length" class="pd-card">
            <h3>Mốc sắp tới</h3>
            <div v-for="m in overview.milestones_upcoming" :key="m.id" class="pd-ms-row">
              <b>{{ m.name }}</b>
              <span class="faint tabular">{{ fmtDate(m.date) }}</span>
            </div>
          </section>
          <section class="pd-card">
            <h3>Theo thành viên (bấm dòng để lọc việc)</h3>
            <DataTable :columns="memberCols" :rows="overview.members || []" :pagination="false" @row-click="filterByMember" />
          </section>
          <section v-if="(overview.overdue_tasks || []).length" class="pd-card">
            <h3>Công việc quá hạn ({{ overview.overdue_tasks.length }})</h3>
            <DataTable :columns="miniTaskCols" :rows="overview.overdue_tasks" :pagination="false" @row-click="(t) => router.push(`/tasks/${t.id}`)">
              <template #cell-assignee_name="{ row }">{{ dir.userName(Number(row.assignee_id)) || '—' }}</template>
              <template #cell-due_date="{ row }"><span style="color: var(--danger)">{{ fmtDate(row.due_date) }}</span></template>
            </DataTable>
          </section>
          <section v-if="(overview.due_soon || []).length" class="pd-card">
            <h3>Công việc sắp đến hạn ({{ overview.due_soon.length }})</h3>
            <DataTable :columns="miniTaskCols" :rows="overview.due_soon" :pagination="false" @row-click="(t) => router.push(`/tasks/${t.id}`)">
              <template #cell-assignee_name="{ row }">{{ dir.userName(Number(row.assignee_id)) || '—' }}</template>
              <template #cell-due_date="{ row }">{{ fmtDate(row.due_date) }}</template>
            </DataTable>
          </section>
        </div>

        <!-- Thảo luận -->
        <CommentsPanel v-else-if="activeTab === 'discuss'" entity="task_project" :entity-id="project.id" />

        <!-- Tài liệu -->
        <TaskProjectDocsTab v-else-if="activeTab === 'docs'" :project-id="project.id" />

        <!-- Hoạt động -->
        <section v-else-if="activeTab === 'activity'" class="pd-card">
          <div class="pd-card-head" style="flex-wrap: wrap; gap: 8px">
            <h3>Hoạt động dự án</h3>
            <div style="display: flex; gap: 8px; flex-wrap: wrap">
              <NSelect v-model:value="actFilter.kind" :options="actKindOpts" size="small" clearable placeholder="Loại hoạt động" style="width: 155px" @update:value="loadActivity(true)" />
              <UserSelect v-model="actFilter.user_id" placeholder="Người thực hiện" style="width: 175px" @update:model-value="loadActivity(true)" />
            </div>
          </div>
          <ApprovalTimeline :items="activityItems" />
          <div v-if="actMore" style="text-align: center; margin-top: 12px">
            <BaseButton variant="secondary" size="sm" @click="loadActivity(false)">Xem thêm</BaseButton>
          </div>
        </section>

        <!-- Báo cáo tiến độ SPI -->
        <div v-else-if="activeTab === 'progress' && progressData" class="pd-ov">
          <div class="pd-sub-bar">
            <span class="faint">Ngày tính toán:</span>
            <NDatePicker v-model:formatted-value="progAsOf" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable @update:value="loadProgress" />
            <BaseButton variant="secondary" size="sm" @click="exportProgress">Xuất Excel</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="printPage"><AppIcon name="printer" :size="14" /><span>In</span></BaseButton>
          </div>
          <div class="pd-tiles">
            <StatTile label="% thực tế" :value="`${progressData.summary?.actual_pct ?? 0}%`" />
            <StatTile label="% kế hoạch" :value="`${progressData.summary?.planned_pct ?? 0}%`" />
            <StatTile label="Chỉ số SPI" :value="`${progressData.summary?.spi ?? '—'}`" :subtitle="spiLabel" />
            <StatTile label="Độ lệch ngày" :value="progressData.summary?.deviation_days ?? 0" />
          </div>
          <div v-if="progressData.summary" class="info-banner" style="margin-bottom: 0">
            <span>
              Kế hoạch: <b>{{ fmtDate(progressData.summary.planned_start) }}</b> → <b>{{ fmtDate(progressData.summary.planned_end) }}</b>
              <template v-if="progressData.summary.forecast_end"> · Dự kiến xong: <b>{{ fmtDate(progressData.summary.forecast_end) }}</b></template>
              <template v-if="progressData.spi_warn"> · Ngưỡng SPI cảnh báo: <b>{{ progressData.spi_warn }}</b></template>
            </span>
          </div>
          <section v-if="(progressData.members || []).length" class="pd-card">
            <h3>Tiến độ theo thành viên</h3>
            <DataTable :columns="progMemberCols" :rows="progressData.members" :clickable="false" :pagination="false" />
          </section>
          <section v-if="(progressData.tasks || []).length" class="pd-card">
            <h3>Chi tiết công việc</h3>
            <DataTable :columns="progTaskCols" :rows="progressData.tasks" :pagination="false" @row-click="(t) => router.push(`/tasks/${t.id}`)">
              <template #cell-status="{ row }"><StatusChip :tone="statusMeta(TASK_STATUS, row.status).tone">{{ statusMeta(TASK_STATUS, row.status).label }}</StatusChip></template>
              <template #cell-due_date="{ row }">{{ fmtDate(row.due_date) }}</template>
              <template #cell-actual="{ row }">{{ row.actual ?? 0 }}%</template>
              <template #cell-planned="{ row }">{{ row.planned === null || row.planned === undefined ? '—' : `${row.planned}%` }}</template>
              <template #cell-late_days="{ row }"><span :class="{ 'pd-late': row.late_days > 0 }">{{ row.late_days ?? '—' }}</span></template>
            </DataTable>
          </section>
        </div>

        <!-- Cấu hình -->
        <template v-else-if="activeTab === 'settings' && project.can_manage">
          <section class="pd-card">
            <h3>Kiểm soát dự án</h3>
            <div class="field-row" style="margin-bottom: 12px">
              <div class="field-group" style="margin-bottom: 0">
                <label>Chế độ kiểm tra phụ thuộc</label>
                <NSelect v-model:value="settingsForm.dep_mode" :options="depModeOpts" />
              </div>
              <div class="field-group" style="margin-bottom: 0">
                <label>Cách tính tỷ trọng tiến độ</label>
                <NSelect v-model:value="settingsForm.weight_mode" :options="weightModeOpts" />
              </div>
            </div>
            <div class="pd-checks">
              <NCheckbox v-model:checked="settingsForm.lock_result">Khóa kết quả sau khi hoàn thành</NCheckbox>
              <NCheckbox v-model:checked="settingsForm.require_due">Bắt buộc nhập hạn hoàn thành</NCheckbox>
              <NCheckbox v-model:checked="settingsForm.require_description">Bắt buộc nhập mô tả</NCheckbox>
              <NCheckbox v-model:checked="settingsForm.dep_auto_shift">Tự dời ngày khi việc trước thay đổi</NCheckbox>
            </div>
            <div style="display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap">
              <BaseButton variant="primary" @click="saveSettings">Lưu cấu hình</BaseButton>
              <BaseButton v-if="canCreateProj" variant="secondary" @click="openClone">Nhân bản dự án</BaseButton>
              <BaseButton variant="secondary" @click="toggleProjectStatus">{{ project.status === 'closed' ? 'Mở lại dự án' : 'Đóng dự án' }}</BaseButton>
              <BaseButton variant="secondary" @click="saveTemplate">Lưu thành mẫu</BaseButton>
              <BaseButton variant="danger" @click="delOpen = true">Xóa dự án</BaseButton>
            </div>
          </section>
          <TaskProjectFieldsPanel :project-id="project.id" @changed="loadProjectFields" />
        </template>
      </div>
    </StateView>

    <TaskFormModal :open="taskFormOpen" :default-project-id="project?.id" :projects="project ? [project] : []" @close="taskFormOpen = false" @saved="() => { taskFormOpen = false; loadTasks(); }" />
    <BaseModal :open="secModal" :title="editSec ? 'Đổi tên nhóm việc' : 'Thêm nhóm việc'" width="400px" @close="secModal = false; editSec = null">
      <NInput v-model:value="newSecName" placeholder="Tên nhóm / giai đoạn..." @keydown.enter.prevent="saveSection" />
      <template #footer><BaseButton variant="ghost" @click="secModal = false; editSec = null">Hủy</BaseButton><BaseButton variant="primary" @click="saveSection">{{ editSec ? 'Lưu' : 'Thêm' }}</BaseButton></template>
    </BaseModal>
    <BaseModal :open="msModal" :title="editMs ? 'Sửa mốc dự án' : 'Thêm mốc dự án'" width="420px" @close="msModal = false; editMs = null">
      <div class="field-group"><label>Tên mốc *</label><NInput v-model:value="msForm.name" /></div>
      <div class="field-row">
        <div class="field-group" style="margin-bottom: 0"><label>Ngày mốc *</label><NDatePicker v-model:formatted-value="msForm.date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
        <div v-if="editMs" class="field-group" style="margin-bottom: 0"><label>Trạng thái</label><NSelect v-model:value="msForm.status" :options="msStatusOpts" /></div>
      </div>
      <template #footer><BaseButton variant="ghost" @click="msModal = false; editMs = null">Hủy</BaseButton><BaseButton variant="primary" :disabled="!msForm.name.trim() || !msForm.date" @click="saveMilestone">{{ editMs ? 'Lưu' : 'Thêm' }}</BaseButton></template>
    </BaseModal>
    <BaseModal :open="editProjOpen" title="Sửa thông tin &amp; thành viên dự án" width="540px" @close="editProjOpen = false">
      <div class="field-group"><label>Tên dự án *</label><NInput v-model:value="projForm.name" /></div>
      <div class="field-row">
        <div class="field-group"><label>Mã dự án</label><NInput v-model:value="projForm.code" /></div>
        <div class="field-group"><label>Phòng chủ trì</label><DeptSelect v-model="projForm.department_id" /></div>
      </div>
      <div class="field-group"><label>Người quản lý</label><UserSelect v-model="projForm.owner_id" /></div>
      <div class="field-group"><label>Đồng quản lý</label><UserSelect v-model="projForm.managers" multiple /></div>
      <div class="field-group"><label>Thành viên</label><UserSelect v-model="projForm.members" multiple /></div>
      <div class="field-group"><label>Phạm vi xem</label><NSelect v-model:value="projForm.visibility" :options="visOpts" /></div>
      <div class="field-row">
        <div class="field-group"><label>Ngày bắt đầu</label><NDatePicker v-model:formatted-value="projForm.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
        <div class="field-group"><label>Ngày kết thúc</label><NDatePicker v-model:formatted-value="projForm.end_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
      </div>
      <div class="field-group" style="margin-bottom: 0"><label>Mô tả</label><NInput v-model:value="projForm.description" type="textarea" :rows="2" /></div>
      <template #footer><BaseButton variant="ghost" @click="editProjOpen = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!projForm.name.trim()" @click="saveProject">Lưu thay đổi</BaseButton></template>
    </BaseModal>
    <BaseModal :open="cloneOpen" title="Nhân bản dự án" width="440px" @close="cloneOpen = false">
      <div class="field-group"><label>Tên dự án mới *</label><NInput v-model:value="cloneForm.name" /></div>
      <div class="field-group"><label>Ngày bắt đầu mới *</label><NDatePicker v-model:formatted-value="cloneForm.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <NCheckbox v-model:checked="cloneForm.copy_members">Chép thành viên và người thực hiện (bỏ chọn: mọi việc giao cho bạn)</NCheckbox>
      <div class="faint" style="margin-top: 6px">Hạn công việc và mốc được tính lại theo ngày bắt đầu mới.</div>
      <template #footer><BaseButton variant="ghost" @click="cloneOpen = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!cloneForm.name.trim() || !cloneForm.start_date" @click="doCloneProject">Nhân bản</BaseButton></template>
    </BaseModal>
    <ConfirmModal :open="!!delSec" title="Xóa nhóm việc" :message="delSec ? `Xóa nhóm “${delSec.name}”?` : ''" ok-text="Xóa" danger @close="delSec = null" @confirm="confirmDelSec" />
    <ConfirmModal :open="!!delMs" title="Xóa mốc dự án" :message="delMs ? `Xóa mốc “${delMs.name}”?` : ''" ok-text="Xóa" danger @close="delMs = null" @confirm="confirmDelMs" />
    <ConfirmModal :open="delOpen" title="Xóa dự án" message="Bạn có chắc muốn xóa dự án này?" ok-text="Xóa" danger @close="delOpen = false" @confirm="deleteProject" />
  
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NCheckbox, NDatePicker, NInput, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtDate, fmtDateTime, todayIso } from '@/utils/format';
import { useDirectoryStore } from '@/stores/directory';
import { statusMeta, TASK_STATUS } from '@/utils/status';
import { TASK_FLAG_OPTIONS } from './tasksShared';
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
import ApprovalTimeline from '@/components/shared/ApprovalTimeline.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import TaskFormModal from './TaskFormModal.vue';
import TaskKanbanBoard from './TaskKanbanBoard.vue';
import TaskGanttView from './TaskGanttView.vue';
import TaskCalendarView from './TaskCalendarView.vue';
import TaskProjectFieldsPanel from './TaskProjectFieldsPanel.vue';
import TaskProjectDocsTab from './TaskProjectDocsTab.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const toast = useToastStore();
const dir = useDirectoryStore();
dir.load();

const project = ref(null);
const tasks = ref([]);
const labels = ref([]);
const projFields = ref([]);
const overview = ref(null);
const activityItems = ref([]);
const actMore = ref(false);
const actNextBefore = ref('');
const actFilter = reactive({ kind: null, user_id: null });
const progressData = ref(null);
const progAsOf = ref(null);
const loading = ref(true);
const errStatus = ref(0);
const errorMsg = ref('');
const activeTab = ref('tasks');
const mode = ref('kanban');

const taskFilters = reactive({ q: '', status: null, assignee_id: null, label_id: null, flag: null, cf: {} });
const statusOpts = Object.entries(TASK_STATUS).map(([value, m]) => ({ value, label: m.label }));
const actKindOpts = [
  { value: 'task', label: 'Công việc' },
  { value: 'project', label: 'Dự án' },
  { value: 'comment', label: 'Thảo luận' }
];
const msStatusOpts = [
  { value: 'pending', label: 'Chưa đạt' },
  { value: 'done', label: 'Đã đạt' },
  { value: 'cancelled', label: 'Đã hủy' }
];
const depModeOpts = [
  { value: 'warn', label: 'Cảnh báo khi vi phạm' },
  { value: 'block', label: 'Chặn lưu khi vi phạm' }
];
const weightModeOpts = [
  { value: 'equal', label: 'Mỗi việc như nhau' },
  { value: 'hours', label: 'Theo giờ định mức' }
];

const taskFormOpen = ref(false);
const secModal = ref(false);
const editSec = ref(null);
const delSec = ref(null);
const newSecName = ref('');
const msModal = ref(false);
const editMs = ref(null);
const delMs = ref(null);
const msForm = reactive({ name: '', date: null, status: 'pending' });
const editProjOpen = ref(false);
const projForm = reactive({ name: '', code: '', department_id: null, owner_id: null, managers: [], members: [], visibility: 'members', start_date: null, end_date: null, description: '' });
const visOpts = [
  { value: 'members', label: 'Chỉ thành viên' },
  { value: 'department', label: 'Trong phòng' },
  { value: 'public', label: 'Toàn cơ quan' }
];
const cloneOpen = ref(false);
const cloneForm = reactive({ name: '', start_date: null, copy_members: true });
const delOpen = ref(false);
const settingsForm = reactive({
  lock_result: false, require_due: false, require_description: false, dep_auto_shift: false,
  dep_mode: 'warn', weight_mode: 'equal'
});
const canCreateProj = computed(() => auth.hasPerm('tasks.project.create') || auth.user?.is_admin);
const today = todayIso();
let qTimer = null;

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

const listCfCols = computed(() => projFields.value.filter((f) => f.show_in_list && f.type !== 'heading'));
const filterableCf = computed(() => projFields.value.filter((f) => ['select', 'multiselect'].includes(f.type)));
const taskCols = computed(() => [
  { key: 'code', label: 'Mã', width: 105 },
  { key: 'title', label: 'Công việc', minWidth: 220 },
  { key: 'assignee_name', label: 'Chủ trì', width: 145 },
  { key: 'due_date', label: 'Hạn', width: 115 },
  { key: 'progress', label: 'Tiến độ', width: 90, align: 'right' },
  { key: 'status', label: 'Trạng thái', width: 135 },
  ...listCfCols.value.map((cf) => ({ key: `cf_${cf.id}`, label: cf.name, width: 130 }))
]);
const memberCols = [
  { key: 'full_name', label: 'Thành viên', minWidth: 180 },
  { key: 'total', label: 'Tổng việc', align: 'right', width: 100 },
  { key: 'done', label: 'Hoàn thành', align: 'right', width: 110 },
  { key: 'overdue', label: 'Quá hạn', align: 'right', width: 100 }
];
const miniTaskCols = [
  { key: 'code', label: 'Mã', width: 100 },
  { key: 'title', label: 'Công việc', minWidth: 200 },
  { key: 'assignee_name', label: 'Chủ trì', width: 140 },
  { key: 'due_date', label: 'Hạn', width: 110 }
];
const progMemberCols = [
  { key: 'full_name', label: 'Thành viên', minWidth: 180 },
  { key: 'count', label: 'Tổng', align: 'right', width: 80 },
  { key: 'done', label: 'Hoàn thành', align: 'right', width: 100 },
  { key: 'overdue', label: 'Quá hạn', align: 'right', width: 90 },
  { key: 'actual_pct', label: '% thực tế', align: 'right', width: 90 },
  { key: 'planned_pct', label: '% kế hoạch', align: 'right', width: 100 },
  { key: 'spi', label: 'SPI', align: 'right', width: 70 }
];
const progTaskCols = [
  { key: 'code', label: 'Mã', width: 100 },
  { key: 'title', label: 'Công việc', minWidth: 200 },
  { key: 'assignee_name', label: 'Chủ trì', width: 135 },
  { key: 'status', label: 'Trạng thái', width: 130 },
  { key: 'due_date', label: 'Hạn', width: 105 },
  { key: 'actual', label: '% TT', align: 'right', width: 80 },
  { key: 'planned', label: '% KH', align: 'right', width: 80 },
  { key: 'late_days', label: 'Ngày trễ', align: 'right', width: 90 }
];
const headSubtitle = computed(() => {
  const p = project.value || {};
  return [p.code, p.department_name || 'Chưa gắn phòng', `${(p.members || []).length} thành viên`].filter(Boolean).join(' · ');
});
// Chi tiết dự án trả mốc không kèm cờ quyền; gắn cờ quản lý của dự án để Gantt cho sửa.
const ganttMilestones = computed(() => (project.value?.milestones || []).map((m) => ({ ...m, can_manage: project.value.can_manage })));
const isMsLate = (m) => m.status === 'pending' && Boolean(m.date) && String(m.date).slice(0, 10) < today;
const overdueMsCount = computed(() => (project.value?.milestones || []).filter(isMsLate).length);
const nextMilestone = computed(() =>
  (project.value?.milestones || [])
    .filter((m) => m.status === 'pending' && m.date)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0] || null
);
const statusBars = computed(() => {
  const bs = overview.value?.by_status || {};
  const colors = { todo: '#94a3b8', doing: '#0284c7', review: '#d97706', done: '#059669', cancelled: '#e11d48' };
  return Object.entries(TASK_STATUS)
    .map(([key, m]) => ({ key, label: m.label, count: Number(bs[key]) || 0, color: colors[key] || '#64748b' }))
    .filter((x) => x.count > 0);
});
const spiLabel = computed(() => {
  const s = progressData.value?.summary?.spi;
  const w = Number(progressData.value?.spi_warn ?? 0.85);
  if (s === null || s === undefined) return 'Chưa đến kỳ';
  if (s >= 1) return 'Đạt / vượt KH';
  return s >= w ? 'Chậm nhẹ' : 'Chậm tiến độ';
});
function formatCfCell(row, cf) {
  const v = row.cf?.[cf.id];
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return '—';
  if (cf.type === 'checkbox') return v ? 'Có' : 'Không';
  if (cf.type === 'user') return dir.userName(Number(v)) || `#${v}`;
  if (cf.type === 'file') return `${v.length} tệp`;
  if (cf.type === 'date') return fmtDate(v);
  if (cf.type === 'datetime') return fmtDateTime(v);
  return Array.isArray(v) ? v.join(', ') : String(v);
}

const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errStatus.value === 403) return 'forbidden';
  if (errStatus.value === 404) return 'not-found';
  if (errorMsg.value) return 'error';
  return 'ready';
});

async function loadProjectFields() {
  if (!route.params.id) return;
  try {
    const r = await tasksApi.projectFields(route.params.id);
    projFields.value = Array.isArray(r) ? r : [];
  } catch { projFields.value = []; }
}

async function load() {
  loading.value = true;
  errStatus.value = 0;
  errorMsg.value = '';
  try {
    const [p, lb] = await Promise.all([
      tasksApi.projectDetail(route.params.id),
      tasksApi.labels().catch(() => [])
    ]);
    project.value = p;
    labels.value = Array.isArray(lb) ? lb : [];
    for (const k of ['lock_result', 'require_due', 'require_description', 'dep_auto_shift']) settingsForm[k] = !!project.value?.[k];
    settingsForm.dep_mode = project.value?.dep_mode || 'warn';
    settingsForm.weight_mode = project.value?.weight_mode || 'equal';
    applyLink();
    await Promise.all([loadProjectFields(), loadTasks()]);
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

function debouncedLoadTasks() {
  clearTimeout(qTimer);
  qTimer = setTimeout(loadTasks, 280);
}
/** Bộ lọc của thẻ Công việc (dùng chung cho danh sách, Kanban, Gantt, Lịch). */
function taskQuery() {
  const qObj = {
    project_id: route.params.id,
    status: taskFilters.status || '',
    q: taskFilters.q?.trim() || '',
    assignee_id: taskFilters.assignee_id || '',
    label_id: taskFilters.label_id || '',
    flag: taskFilters.flag || '',
    with_fields: 1,
    limit: 500
  };
  for (const [fid, val] of Object.entries(taskFilters.cf)) {
    if (val) qObj[`cf_${fid}`] = val;
  }
  return qObj;
}
async function loadTasks() {
  try {
    const r = await tasksApi.list(taskQuery());
    tasks.value = (Array.isArray(r) ? r : (r?.items || [])).filter((t) => !t.parent_id);
  } catch (e) { toast.push(e.message || 'Không tải được công việc.', 'error'); }
}

async function loadActivity(reset = true) {
  if (!project.value) return;
  const r = await tasksApi.projectActivity(project.value.id, {
    limit: 50,
    kind: actFilter.kind || '',
    user_id: actFilter.user_id || '',
    before: !reset ? actNextBefore.value : ''
  }).catch(() => null);
  // Mã lịch sử trùng giữa ba nguồn → ghép loại để làm khóa; việc thì kèm mã việc.
  const items = (r?.items || []).map((x) => ({
    ...x,
    id: `${x.kind}-${x.id}`,
    text: x.kind === 'task' ? `${x.task_code} ${x.task_title}: ${x.text}` : x.kind === 'comment' ? `bình luận: ${x.text}` : x.text
  }));
  activityItems.value = reset ? items : activityItems.value.concat(items);
  actMore.value = Boolean(r?.more);
  actNextBefore.value = r?.next_before || '';
}
async function loadProgress() {
  if (!project.value) return;
  progressData.value = await tasksApi.projectProgress(project.value.id, { as_of: progAsOf.value || '' }).catch(() => null);
}
function filterByMember(m) {
  Object.assign(taskFilters, { q: '', status: null, label_id: null, flag: null, cf: {} });
  taskFilters.assignee_id = m.user_id || m.id;
  activeTab.value = 'tasks';
  mode.value = 'list';
  loadTasks();
}

watch(activeTab, async (t) => {
  if (!project.value) return;
  if (t === 'overview') overview.value = await tasksApi.projectOverview(project.value.id).catch(() => null);
  else if (t === 'activity') loadActivity(true);
  else if (t === 'progress') loadProgress();
});

function openEditSec(s) { editSec.value = s; newSecName.value = s.name || ''; secModal.value = true; }
async function saveSection() {
  if (!newSecName.value.trim()) return;
  try {
    if (editSec.value) await tasksApi.updateSection(editSec.value.id, { name: newSecName.value.trim() });
    else await tasksApi.addSection(project.value.id, { name: newSecName.value.trim() });
    secModal.value = false; editSec.value = null; newSecName.value = ''; load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function confirmDelSec() {
  const id = delSec.value.id; delSec.value = null;
  try { await tasksApi.deleteSection(id); load(); } catch (e) { toast.push(e.message, 'error'); }
}
function openMsForm(m) {
  editMs.value = m;
  msForm.name = m ? m.name : '';
  msForm.date = m?.date ? String(m.date).slice(0, 10) : null;
  msForm.status = m?.status || 'pending';
  msModal.value = true;
}
async function saveMilestone() {
  try {
    if (editMs.value) await tasksApi.updateMilestone(editMs.value.id, { ...msForm });
    else await tasksApi.addMilestone(project.value.id, { name: msForm.name, date: msForm.date });
    msModal.value = false; editMs.value = null; load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function confirmDelMs() {
  const id = delMs.value.id; delMs.value = null;
  try { await tasksApi.deleteMilestone(id); load(); } catch (e) { toast.push(e.message, 'error'); }
}
function openEditProject() {
  const p = project.value;
  Object.assign(projForm, {
    name: p.name || '', code: p.code || '', department_id: p.department_id || null,
    owner_id: p.owner_id || null,
    managers: (p.members || []).filter((m) => m.role === 'manager' && m.user_id !== p.owner_id).map((m) => Number(m.user_id)),
    members: (p.members || []).filter((m) => m.role !== 'manager').map((m) => Number(m.user_id)),
    visibility: p.visibility || 'members',
    start_date: p.start_date || null,
    end_date: p.end_date || null,
    description: p.description || ''
  });
  editProjOpen.value = true;
}
async function saveProject() {
  try {
    await tasksApi.updateProject(project.value.id, { ...projForm });
    editProjOpen.value = false;
    toast.push('Đã cập nhật dự án.', 'success');
    load();
  } catch (e) { toast.push(e.message, 'error'); }
}
function openClone() {
  Object.assign(cloneForm, { name: `${project.value.name} (bản sao)`, start_date: todayIso(), copy_members: true });
  cloneOpen.value = true;
}
async function doCloneProject() {
  try {
    const r = await tasksApi.cloneProject(project.value.id, { name: cloneForm.name.trim(), start_date: cloneForm.start_date, copy_members: cloneForm.copy_members });
    cloneOpen.value = false;
    toast.push('Đã nhân bản dự án.', 'success');
    if (r?.id) router.push(`/tasks/projects/${r.id}`);
  } catch (e) { toast.push(e.message, 'error'); }
}
async function saveSettings() {
  try { await tasksApi.setProjectSettings(project.value.id, { ...settingsForm }); toast.push('Đã lưu cấu hình dự án.', 'success'); } catch (e) { toast.push(e.message, 'error'); }
}
function printPage() { window.print(); }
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
async function exportProgress() { try { await tasksApi.exportProjectProgress(project.value.id, { as_of: progAsOf.value || '' }); } catch (e) { toast.push(e.message, 'error'); } }

watch(() => route.params.id, load, { immediate: true });
</script>

<style scoped>
.pd-members { margin-bottom: 12px; font-size: 13px; }
.pd-members summary { cursor: pointer; font-weight: 600; color: var(--ink-soft); margin-bottom: 6px; }
.pd-members .pd-sec-chip { margin: 0 6px 6px 0; }
.pd-late { color: var(--danger); font-weight: 600; }
.pd-a { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; color: var(--accent-strong); }
.pd-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.pd-tab { padding: 6px 13px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.pd-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.pd-sub-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.pd-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.pd-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 16px 18px; }
.pd-card h3 { margin: 0 0 12px; font-size: 15px; }
.pd-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
.pd-card-head h3 { margin: 0; }
.pd-ov { display: flex; flex-direction: column; gap: 14px; }
.pd-chips-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 10px; font-size: 12.5px; }
.pd-sec-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: var(--r-pill); background: var(--surface-2); border: 1px solid var(--border); }
.pd-ic { border: none; background: transparent; color: var(--ink-faint); padding: 1px; }
.pd-ic:hover { color: var(--danger); }
.pd-ms-list { display: flex; flex-direction: column; gap: 6px; }
.pd-ms-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface-2); font-size: 13px; }
.pd-late-badge { margin-left: 6px; font-size: 12px; color: var(--danger); font-weight: 700; }
.pd-status-bar { display: flex; height: 10px; border-radius: 6px; overflow: hidden; gap: 2px; margin-bottom: 8px; }
.pd-status-legend { display: flex; flex-wrap: wrap; gap: 10px 16px; font-size: 12.5px; }
.pd-checks { display: flex; flex-direction: column; gap: 10px; }
@media (max-width: 820px) { .pd-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
