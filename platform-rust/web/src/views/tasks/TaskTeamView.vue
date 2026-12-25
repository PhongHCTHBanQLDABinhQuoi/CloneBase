<template>
  
    <PageHeader title="Nhân viên của tôi" subtitle="Tổng hợp khối lượng công việc của cấp dưới trực tiếp">
      <template #actions>
        <RouterLink to="/tasks"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Công việc</span></BaseButton></RouterLink>
      </template>
    </PageHeader>
    <StateView :state="viewState" icon="users" title="Bạn chưa có cấp dưới trực tiếp nào" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="members" @row-click="pickMember" />

      <section v-if="members.length" class="tm-sec">
        <div class="tm-bar">
          <h3>Công việc của cấp dưới</h3>
          <NSelect v-model:value="selAssignee" :options="members.map((m) => ({ value: m.id, label: m.full_name }))" clearable placeholder="Tất cả cấp dưới" style="width: 210px" @update:value="loadTasks" />
          <NSelect v-model:value="selStatus" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 150px" @update:value="loadTasks" />
          <div style="display: flex; gap: 4px; margin-left: auto">
            <BaseButton :variant="viewMode === 'list' ? 'primary' : 'secondary'" size="sm" @click="viewMode = 'list'">Danh sách</BaseButton>
            <BaseButton :variant="viewMode === 'gantt' ? 'primary' : 'secondary'" size="sm" @click="viewMode = 'gantt'">Gantt</BaseButton>
          </div>
        </div>
        <TaskGanttView v-if="viewMode === 'gantt'" :tasks="teamTasks" @open="(t) => router.push(`/tasks/${t.id}`)" @export="exportGantt" />
        <DataTable v-else :columns="taskCols" :rows="teamTasks" @row-click="(t) => router.push(`/tasks/${t.id}`)">
          <template #cell-due_date="{ row }">{{ fmtDate(row.due_date) }}</template>
          <template #cell-status="{ row }"><StatusChip :tone="statusMeta(TASK_STATUS, row.status).tone">{{ statusMeta(TASK_STATUS, row.status).label }}</StatusChip></template>
        </DataTable>
      </section>
    </StateView>
  
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import { statusMeta, TASK_STATUS } from '@/utils/status';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import TaskGanttView from './TaskGanttView.vue';

const router = useRouter();
const toast = useToastStore();
const members = ref([]);
const teamTasks = ref([]);
const selAssignee = ref(null);
const selStatus = ref('open');
const viewMode = ref('list');
const loading = ref(true);
const errorMsg = ref('');
const statusOpts = [
  { value: 'open', label: 'Đang mở' },
  ...Object.entries(TASK_STATUS).map(([value, m]) => ({ value, label: m.label }))
];
const cols = [
  { key: 'full_name', label: 'Họ và tên', minWidth: 200 },
  { key: 'open', label: 'Đang mở', align: 'right', width: 90 },
  { key: 'todo', label: 'Chưa làm', align: 'right', width: 90 },
  { key: 'doing', label: 'Đang làm', align: 'right', width: 90 },
  { key: 'review', label: 'Chờ duyệt', align: 'right', width: 95 },
  { key: 'overdue', label: 'Quá hạn', align: 'right', width: 85 },
  { key: 'due_week', label: 'Hạn 7 ngày', align: 'right', width: 100 },
  { key: 'done_month', label: 'Xong tháng', align: 'right', width: 100 },
  { key: 'open_hours', label: 'Giờ còn lại', align: 'right', width: 100 }
];
const taskCols = [
  { key: 'code', label: 'Mã', width: 105 },
  { key: 'title', label: 'Công việc', minWidth: 220 },
  { key: 'assignee_name', label: 'Chủ trì', width: 145 },
  { key: 'due_date', label: 'Hạn', width: 115 },
  { key: 'status', label: 'Trạng thái', width: 135 }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !members.value.length ? 'empty' : 'ready'));

async function loadTasks() {
  try {
    const r = await tasksApi.list({
      scope: 'team',
      assignee_id: selAssignee.value || '',
      status: selStatus.value || '',
      include_sub: 1
    });
    teamTasks.value = Array.isArray(r) ? r : (r?.items || []);
  } catch { teamTasks.value = []; }
}
function pickMember(m) {
  selAssignee.value = m.id;
  loadTasks();
}
async function exportGantt() {
  try { await tasksApi.exportGantt({ scope: 'team', assignee_id: selAssignee.value || '', status: selStatus.value || '' }); }
  catch (e) { toast.push(e.message, 'error'); }
}

async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    const r = await tasksApi.team();
    members.value = r?.members || [];
    if (members.value.length) await loadTasks();
  }
  catch (e) { errorMsg.value = e.message || 'Không tải được dữ liệu nhóm.'; }
  finally { loading.value = false; }
}
onMounted(load);
</script>

<style scoped>
.tm-sec { margin-top: 20px; }
.tm-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.tm-bar h3 { margin: 0; font-size: 15px; }
</style>
