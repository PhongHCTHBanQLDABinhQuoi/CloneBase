<template>
  
    <PageHeader title="Công việc lặp lại" subtitle="Lịch tự sinh công việc theo tuần, tháng, quý, năm">
      <template #actions>
        <RouterLink to="/tasks"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Công việc</span></BaseButton></RouterLink>
        <BaseButton v-if="canCreate" variant="primary" @click="openNew"><AppIcon name="plus" :size="14" /><span>Tạo lịch lặp</span></BaseButton>
      </template>
    </PageHeader>

    <StateView :state="viewState" icon="rotateCcw" title="Chưa có việc lặp lại nào" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="rows" :clickable="false">
        <template #cell-active="{ row }"><StatusChip :tone="row.active ? 'done' : 'todo'">{{ row.active ? 'Đang chạy' : 'Tạm dừng' }}</StatusChip></template>
        <template #cell-next_run="{ row }">{{ fmtDate(row.next_run) }}</template>
        <template #cell-_actions="{ row }">
          <div v-if="row.can_manage" style="display: flex; gap: 4px">
            <BaseButton variant="ghost" size="sm" @click="runNow(row.id)">Tạo ngay</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="toggle(row.id)">{{ row.active ? 'Dừng' : 'Chạy' }}</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="delRow = row">Xóa</BaseButton>
          </div>
        </template>
      </DataTable>
    </StateView>

    <BaseModal :open="formOpen" title="Tạo lịch công việc lặp lại" width="520px" @close="formOpen = false">
      <div class="field-group"><label>Tên công việc *</label><NInput v-model:value="form.title" /></div>
      <div class="field-group"><label>Người chủ trì (nhiều người = mỗi người một lịch) *</label><UserSelect v-model="form.assignees" multiple /></div>
      <div class="field-row">
        <div class="field-group"><label>Chu kỳ</label><NSelect v-model:value="form.frequency" :options="freqOpts" /></div>
        <div v-if="form.frequency === 'weekly'" class="field-group"><label>Thứ trong tuần</label><NSelect v-model:value="form.weekday" :options="weekdayOpts" /></div>
        <div v-else class="field-group"><label>Ngày trong kỳ</label><NInputNumber v-model:value="form.day_of_month" :min="1" :max="31" style="width: 100%" /></div>
      </div>
      <div v-if="form.frequency === 'yearly'" class="field-group"><label>Tháng trong năm</label><NInputNumber v-model:value="form.month_of_year" :min="1" :max="12" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="3" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="formOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!form.title.trim() || !form.assignees.length" @click="save">Lưu lịch</BaseButton>
      </template>
    </BaseModal>
    <ConfirmModal :open="!!delRow" title="Xóa lịch lặp" :message="delRow ? `Bạn có chắc muốn xóa lịch lặp “${delRow.title}”?` : ''" ok-text="Xóa" danger @close="delRow = null" @confirm="remove" />
  
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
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
const loading = ref(true);
const errorMsg = ref('');
const formOpen = ref(false);
const delRow = ref(null);
// Tên trường và giá trị khớp lược đồ máy chủ (crates/platform-web/src/tasks/recurring.rs):
// frequency = weekly|monthly|quarterly|yearly, weekday 0 = Chủ nhật … 6 = Thứ Bảy, nhiều người chủ trì gửi qua `assignees`.
const form = reactive({ title: '', assignees: [], frequency: 'monthly', day_of_month: 1, weekday: 1, month_of_year: 1, description: '' });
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
  { key: 'next_run', label: 'Lần kế tiếp', width: 120 },
  { key: 'run_count', label: 'Đã tạo', width: 80, align: 'right' },
  { key: 'active', label: 'Trạng thái', width: 115 },
  { key: '_actions', label: 'Thao tác', width: 185, sortable: false }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try { const r = await tasksApi.recurring(); rows.value = Array.isArray(r) ? r : []; }
  catch (e) { errorMsg.value = e.message || 'Không tải được lịch lặp lại.'; }
  finally { loading.value = false; }
}
function openNew() {
  Object.assign(form, { title: '', assignees: [], frequency: 'monthly', day_of_month: 1, weekday: 1, month_of_year: 1, description: '' });
  formOpen.value = true;
}
function payload() {
  const b = { title: form.title.trim(), assignees: form.assignees, frequency: form.frequency, description: form.description };
  if (form.frequency === 'weekly') b.weekday = form.weekday;
  else b.day_of_month = form.day_of_month || 1;
  if (form.frequency === 'yearly') b.month_of_year = form.month_of_year || 1;
  return b;
}
async function save() {
  try { await tasksApi.createRecurring(payload()); formOpen.value = false; toast.push('Đã tạo lịch lặp lại.', 'success'); load(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function runNow(id) { try { await tasksApi.runRecurring(id); toast.push('Đã tạo công việc kỳ này.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function toggle(id) { try { await tasksApi.toggleRecurring(id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function remove() {
  const { id } = delRow.value;
  delRow.value = null;
  try { await tasksApi.deleteRecurring(id); load(); } catch (e) { toast.push(e.message, 'error'); }
}
onMounted(load);
</script>
