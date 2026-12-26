<template>
  
    <PageHeader title="Công việc lặp lại" subtitle="Lịch tự sinh công việc theo tuần, tháng, quý, năm">
      <template #actions>
        <RouterLink to="/tasks"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Công việc</span></BaseButton></RouterLink>
        <BaseButton v-if="canCreate" variant="primary" @click="openNew"><AppIcon name="plus" :size="14" /><span>Tạo lịch lặp</span></BaseButton>
      </template>
    </PageHeader>

    <div class="rc-bar">
      <div class="rc-tabs">
        <button type="button" :class="['rc-tab', { active: filterScope === 'mine' }]" @click="filterScope = 'mine'">Chỉ của tôi</button>
        <button type="button" :class="['rc-tab', { active: filterScope === 'all' }]" @click="filterScope = 'all'">Tất cả được phép</button>
      </div>
      <span class="faint tabular">{{ filteredRows.length }} lịch lặp</span>
    </div>

    <StateView :state="viewState" icon="rotateCcw" title="Chưa có việc lặp lại nào" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="filteredRows" :clickable="false">
        <template #cell-title="{ row }">
          <div><b>{{ row.title }}</b></div>
          <div class="faint">Chủ trì: {{ row.assignee_name || '—' }}</div>
          <RouterLink v-if="row.last_task_id" :to="`/tasks/${row.last_task_id}`" class="faint rc-lnk">Xem việc gần nhất →</RouterLink>
        </template>
        <template #cell-active="{ row }"><StatusChip :tone="row.active ? 'done' : 'todo'">{{ row.active ? 'Đang chạy' : 'Tạm dừng' }}</StatusChip></template>
        <template #cell-next_run="{ row }">{{ fmtDate(row.next_run) }}</template>
        <template #cell-_actions="{ row }">
          <div v-if="row.can_manage" style="display: flex; gap: 4px; flex-wrap: wrap">
            <BaseButton variant="secondary" size="sm" @click="openEdit(row)">Sửa</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="runNow(row.id)">Tạo ngay</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="toggle(row.id)">{{ row.active ? 'Dừng' : 'Chạy' }}</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="delRow = row">Xóa</BaseButton>
          </div>
        </template>
      </DataTable>
    </StateView>

    <BaseModal :open="formOpen" :title="editingId ? 'Sửa lịch công việc lặp lại' : 'Tạo lịch công việc lặp lại'" width="620px" @close="formOpen = false">
      <div class="rc-grid">
        <div class="field-group full"><label>Tên công việc *</label><NInput v-model:value="form.title" /></div>
        <div v-if="!editingId" class="field-group full"><label>Người chủ trì (nhiều người = mỗi người một lịch) *</label><UserSelect v-model="form.assignees" multiple /></div>
        <div v-else class="field-group full"><label>Người chủ trì *</label><UserSelect v-model="form.assignee_id" /></div>
        <div class="field-group"><label>Chu kỳ</label><NSelect v-model:value="form.frequency" :options="freqOpts" /></div>
        <div v-if="form.frequency === 'weekly'" class="field-group"><label>Thứ trong tuần</label><NSelect v-model:value="form.weekday" :options="weekdayOpts" /></div>
        <div v-else class="field-group"><label>Ngày trong kỳ</label><NInputNumber v-model:value="form.day_of_month" :min="1" :max="31" style="width: 100%" /></div>
        <div v-if="form.frequency === 'yearly'" class="field-group"><label>Tháng trong năm</label><NInputNumber v-model:value="form.month_of_year" :min="1" :max="12" style="width: 100%" /></div>
        <div class="field-group"><label>Tạo trước (ngày)</label><NInputNumber v-model:value="form.create_days_before" :min="0" :max="30" style="width: 100%" /></div>
        <div class="field-group"><label>Quy tắc hạn</label><NSelect v-model:value="form.due_rule" :options="dueRuleOpts" /></div>
        <div v-if="form.due_rule === 'days_after'" class="field-group"><label>Số ngày làm việc kể từ đầu kỳ</label><NInputNumber v-model:value="form.due_days" :min="1" :max="365" style="width: 100%" /></div>
        <div class="field-group"><label>Áp dụng từ ngày</label><NDatePicker v-model:formatted-value="form.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
        <div class="field-group"><label>Đến ngày</label><NDatePicker v-model:formatted-value="form.end_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
        <div class="field-group"><label>Dự án</label><NSelect v-model:value="form.project_id" :options="projects.map((p) => ({ value: p.id, label: p.name }))" clearable filterable /></div>
        <div class="field-group"><label>Mức ưu tiên</label><NSelect v-model:value="form.priority" :options="prioOpts" /></div>
        <div class="field-group"><label>Người phối hợp</label><UserSelect v-model="form.collaborators" multiple /></div>
        <div class="field-group"><label>Người theo dõi</label><UserSelect v-model="form.followers" multiple /></div>
        <div class="field-group full"><label>Sản phẩm đầu ra</label><NInput v-model:value="form.expected_output" /></div>
        <div class="field-group full"><label>Các bước thực hiện (mỗi dòng một bước)</label><NInput v-model:value="form.checklist_text" type="textarea" :rows="2" /></div>
        <div class="field-group full"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="2" /></div>
        <div class="field-group full" style="display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 0">
          <NCheckbox v-model:checked="form.title_suffix">Gắn kỳ vào tên công việc</NCheckbox>
          <NCheckbox v-model:checked="form.require_approval">Yêu cầu duyệt kết quả</NCheckbox>
        </div>
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="formOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!form.title.trim() || (editingId ? !form.assignee_id : !form.assignees.length)" @click="save">{{ editingId ? 'Lưu thay đổi' : 'Lưu lịch' }}</BaseButton>
      </template>
    </BaseModal>
    <ConfirmModal :open="!!delRow" title="Xóa lịch lặp" :message="delRow ? `Bạn có chắc muốn xóa lịch lặp “${delRow.title}”?` : ''" ok-text="Xóa" danger @close="delRow = null" @confirm="remove" />
  
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { TASK_PRIORITY } from './tasksShared';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const auth = useAuthStore();
const toast = useToastStore();
const canCreate = computed(() => auth.hasPerm('tasks.create') || auth.user?.is_admin);

const rows = ref([]);
const projects = ref([]);
const filterScope = ref('all');
const editingId = ref(null);
const loading = ref(true);
const errorMsg = ref('');
const formOpen = ref(false);
const delRow = ref(null);
const prioOpts = Object.entries(TASK_PRIORITY).map(([value, m]) => ({ value, label: m.label }));
const form = reactive({
  title: '', assignees: [], assignee_id: null, frequency: 'monthly', day_of_month: 1, weekday: 1, month_of_year: 1,
  create_days_before: 0, due_rule: 'period_end', due_days: 3, start_date: null, end_date: null, project_id: null, priority: 'normal',
  collaborators: [], followers: [], expected_output: '', checklist_text: '', description: '',
  title_suffix: true, require_approval: true
});
const dueRuleOpts = [
  { value: 'period_end', label: 'Cuối kỳ' },
  { value: 'days_after', label: 'Sau đầu kỳ n ngày làm việc' }
];
const freqOpts = [
  { value: 'weekly', label: 'Hằng tuần' },
  { value: 'monthly', label: 'Hằng tháng' },
  { value: 'quarterly', label: 'Hằng quý' },
  { value: 'yearly', label: 'Hằng năm' }
];
const weekdayOpts = [
  { value: 1, label: 'Thứ Hai' },
  { value: 2, label: 'Thứ Ba' },
  { value: 3, label: 'Thứ Tư' },
  { value: 4, label: 'Thứ Năm' },
  { value: 5, label: 'Thứ Sáu' },
  { value: 6, label: 'Thứ Bảy' },
  { value: 0, label: 'Chủ nhật' }
];
const cols = [
  { key: 'title', label: 'Công việc', minWidth: 220 },
  { key: 'rule_text', label: 'Chu kỳ', minWidth: 160 },
  { key: 'current_period', label: 'Kỳ hiện tại', width: 115 },
  { key: 'next_run', label: 'Lần kế tiếp', width: 120 },
  { key: 'run_count', label: 'Đã tạo', width: 80, align: 'right' },
  { key: 'active', label: 'Trạng thái', width: 115 },
  { key: '_actions', label: 'Thao tác', width: 230, sortable: false }
];
const filteredRows = computed(() => {
  if (filterScope.value === 'mine') {
    const uid = Number(auth.user?.id);
    return rows.value.filter((r) => Number(r.assignee_id) === uid || Number(r.created_by) === uid);
  }
  return rows.value;
});
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !filteredRows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try {
    const [r, p] = await Promise.all([tasksApi.recurring(), tasksApi.projects({ status: 'active' }).catch(() => [])]);
    rows.value = Array.isArray(r) ? r : [];
    projects.value = Array.isArray(p) ? p : [];
  }
  catch (e) { errorMsg.value = e.message || 'Không tải được lịch lặp lại.'; }
  finally { loading.value = false; }
}
function openNew() {
  editingId.value = null;
  Object.assign(form, {
    title: '', assignees: [], assignee_id: null, frequency: 'monthly', day_of_month: 1, weekday: 1, month_of_year: 1,
    create_days_before: 0, due_rule: 'period_end', due_days: 3, start_date: null, end_date: null, project_id: null, priority: 'normal',
    collaborators: [], followers: [], expected_output: '', checklist_text: '', description: '',
    title_suffix: true, require_approval: true
  });
  formOpen.value = true;
}
function openEdit(r) {
  editingId.value = r.id;
  Object.assign(form, {
    title: r.title || '',
    assignees: r.assignee_id ? [Number(r.assignee_id)] : [],
    frequency: r.frequency || 'monthly',
    day_of_month: Number(r.day_of_month) || 1,
    weekday: Number(r.weekday ?? 1),
    month_of_year: Number(r.month_of_year) || 1,
    create_days_before: Number(r.create_days_before) || 0,
    assignee_id: r.assignee_id || null,
    due_rule: r.due_rule || 'period_end',
    due_days: Number(r.due_days) || 3,
    start_date: r.start_date ? String(r.start_date).slice(0, 10) : null,
    end_date: r.end_date ? String(r.end_date).slice(0, 10) : null,
    project_id: r.project_id ? Number(r.project_id) : null,
    priority: r.priority || 'normal',
    collaborators: Array.isArray(r.collaborators) ? r.collaborators.map(Number) : [],
    followers: Array.isArray(r.followers) ? r.followers.map(Number) : [],
    expected_output: r.expected_output || '',
    checklist_text: Array.isArray(r.checklist) ? r.checklist.join('\n') : '',
    description: r.description || '',
    title_suffix: r.title_suffix !== 0,
    require_approval: r.require_approval !== 0
  });
  formOpen.value = true;
}
function payload() {
  const b = {
    title: form.title.trim(),
    frequency: form.frequency,
    create_days_before: Number(form.create_days_before) || 0,
    due_rule: form.due_rule,
    start_date: form.start_date || null,
    end_date: form.end_date || null,
    project_id: form.project_id || null,
    priority: form.priority || 'normal',
    collaborators: form.collaborators,
    followers: form.followers,
    expected_output: form.expected_output.trim(),
    checklist: form.checklist_text.split('\n').map((s) => s.trim()).filter(Boolean),
    description: form.description,
    title_suffix: form.title_suffix ? 1 : 0,
    require_approval: form.require_approval ? 1 : 0
  };
  if (editingId.value) b.assignee_id = form.assignee_id;
  else b.assignees = form.assignees;
  if (form.due_rule === 'days_after') b.due_days = Number(form.due_days) || 1;
  if (form.frequency === 'weekly') b.weekday = form.weekday;
  else b.day_of_month = form.day_of_month || 1;
  if (form.frequency === 'yearly') b.month_of_year = form.month_of_year || 1;
  return b;
}
async function save() {
  try {
    if (editingId.value) await tasksApi.updateRecurring(editingId.value, payload());
    else await tasksApi.createRecurring(payload());
    formOpen.value = false;
    toast.push(editingId.value ? 'Đã cập nhật lịch lặp.' : 'Đã tạo lịch lặp lại.', 'success');
    load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function runNow(id) { try { const r = await tasksApi.runRecurring(id); toast.push(r?.message || 'Đã tạo công việc kỳ này.', r?.task_id ? 'success' : 'info'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function toggle(id) { try { await tasksApi.toggleRecurring(id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function remove() {
  const { id } = delRow.value;
  delRow.value = null;
  try { await tasksApi.deleteRecurring(id); load(); } catch (e) { toast.push(e.message, 'error'); }
}
onMounted(load);
</script>

<style scoped>
.rc-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
.rc-tabs { display: flex; gap: 6px; }
.rc-tab { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.rc-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.rc-lnk { color: var(--accent-strong); font-weight: 600; }
.rc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; max-height: 64vh; overflow-y: auto; }
.rc-grid .full { grid-column: 1 / -1; }
@media (max-width: 640px) { .rc-grid { grid-template-columns: 1fr; } }
</style>
