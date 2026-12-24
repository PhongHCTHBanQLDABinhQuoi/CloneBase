<template>
  <AppShell>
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
            <BaseButton variant="ghost" size="sm" @click="remove(row.id)">Xóa</BaseButton>
          </div>
        </template>
      </DataTable>
    </StateView>

    <BaseModal :open="formOpen" title="Tạo lịch công việc lặp lại" width="520px" @close="formOpen = false">
      <div class="field-group"><label>Tên công việc *</label><NInput v-model:value="form.title" /></div>
      <div class="field-group"><label>Người chủ trì (nhiều người = mỗi người một lịch) *</label><UserSelect v-model="form.assignee_ids" multiple /></div>
      <div class="field-row">
        <div class="field-group"><label>Chu kỳ</label><NSelect v-model:value="form.cycle" :options="cycleOpts" /></div>
        <div class="field-group"><label>Ngày trong kỳ</label><NInputNumber v-model:value="form.day_of_cycle" :min="1" :max="31" style="width: 100%" /></div>
      </div>
      <div class="field-group" style="margin-bottom: 0"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="3" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="formOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!form.title.trim() || !form.assignee_ids.length" @click="save">Lưu lịch</BaseButton>
      </template>
    </BaseModal>
  </AppShell>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import AppShell from '@/components/layout/AppShell.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const auth = useAuthStore();
const toast = useToastStore();
const canCreate = computed(() => auth.hasPerm('tasks.create') || auth.user?.is_admin);

const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const formOpen = ref(false);
const form = reactive({ title: '', assignee_ids: [], cycle: 'month', day_of_cycle: 1, description: '' });
const cycleOpts = [
  { value: 'week', label: 'Hằng tuần' },
  { value: 'month', label: 'Hằng tháng' },
  { value: 'quarter', label: 'Hằng quý' },
  { value: 'year', label: 'Hằng năm' }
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
function openNew() { form.title = ''; form.assignee_ids = []; form.cycle = 'month'; form.day_of_cycle = 1; form.description = ''; formOpen.value = true; }
async function save() {
  try { await tasksApi.createRecurring({ ...form }); formOpen.value = false; toast.push('Đã tạo lịch lặp lại.', 'success'); load(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function runNow(id) { try { await tasksApi.runRecurring(id); toast.push('Đã tạo công việc kỳ này.', 'success'); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function toggle(id) { try { await tasksApi.toggleRecurring(id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function remove(id) { try { await tasksApi.deleteRecurring(id); load(); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(load);
</script>
