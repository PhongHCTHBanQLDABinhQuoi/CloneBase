<template>
  <div>
    <FilterBar v-model="q" placeholder="Tìm tên nhân sự..." @update:model-value="debounced">
      <NSelect v-model:value="status" :options="[...toOptions(data?.status), { value: 'all', label: 'Tất cả' }]" clearable placeholder="Đang / sắp nghỉ" style="width: 190px" @update:value="load" />
      <NSelect v-model:value="kind" :options="toOptions(data?.kinds)" clearable placeholder="Hình thức" style="width: 190px" @update:value="load" />
      <BaseButton variant="ghost" size="sm" @click="exportFile('csv')"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
      <BaseButton variant="ghost" size="sm" title="Excel cần máy chủ Node đang chạy" @click="exportFile('xlsx')"><AppIcon name="download" :size="14" /><span>Excel</span></BaseButton>
      <BaseButton v-if="data?.can_manage" size="sm" @click="open('create', null)"><AppIcon name="plus" :size="14" /><span>Ghi nhận tạm nghỉ</span></BaseButton>
    </FilterBar>

    <StateView :state="state" :message="error" @retry="load">
      <p class="faint">Thai sản, ốm dài ngày, nghỉ không lương, tạm hoãn hợp đồng: tự chuyển trạng thái theo ngày, ghi nhận trở lại làm việc.</p>
      <HrmCrud
        item-label="kỳ tạm nghỉ"
        :rows="data?.rows || []"
        :cols="cols"
        :has-row-actions="!!data?.can_manage"
        :scroll-x="1000"
      >
        <template #row-actions="{ row }">
          <template v-if="data?.can_manage && ['scheduled', 'on_leave'].includes(row.status)">
            <BaseButton size="sm" variant="ghost" @click="open('edit', row)">Sửa</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="open('return', row)">Trở lại</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="cancelling = row">Hủy</BaseButton>
          </template>
        </template>
      </HrmCrud>
    </StateView>

    <HrmFormModal
      :open="!!form"
      :title="{ return: 'Ghi nhận trở lại làm việc', edit: 'Sửa kỳ tạm nghỉ', create: 'Ghi nhận tạm nghỉ' }[form?.mode]"
      :fields="form?.mode === 'return' ? RETURN_FIELDS : form?.mode === 'create' ? createFields : editFields"
      :initial="form?.mode === 'edit' ? form.row : {}"
      :saving="busy"
      width="520px"
      @close="form = null"
      @submit="save"
    >
      <p v-if="form?.mode === 'create'" class="faint">Đến ngày bắt đầu, tình trạng hồ sơ tự chuyển sang “Đang tạm nghỉ”. Phòng HCTH, quản lý trực tiếp được nhắc trước ngày dự kiến trở lại.</p>
    </HrmFormModal>
    <ConfirmModal :open="!!cancelling" title="Hủy kỳ tạm nghỉ" message="Hủy kỳ tạm nghỉ này?" ok-text="Hủy kỳ nghỉ" cancel-text="Đóng" danger :loading="busy" @close="cancelling = null" @confirm="doCancel" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import { hrmApi } from '@/api/hrm';
import HrmCrud from './HrmCrud.vue';
import HrmFormModal from './HrmFormModal.vue';
import { dayText, leaveFieldDefs, toOptions, useAction, useLoader } from './hrmShared';

const emit = defineEmits(['changed']);
const { busy, run, toast } = useAction();

const q = ref('');
const status = ref(null);
const kind = ref(null);
const form = ref(null);
const cancelling = ref(null);
let timer = null;

const query = () => ({ q: q.value.trim(), status: status.value, kind: kind.value });
const { data, state, error, load } = useLoader(() => hrmApi.leaves(query()));

const cols = [
  { key: 'user_name', label: 'Nhân sự', sub: (r) => r.department_name },
  { key: 'kind_label', label: 'Hình thức', sub: (r) => (r.decision_no ? `QĐ ${r.decision_no}` : '') },
  { key: 'start_date', label: 'Từ ngày', type: 'date' },
  {
    key: 'expected_end', label: 'Dự kiến trở lại', type: 'date', cls: (r) => (r.overdue ? 'hrm-danger' : ''),
    sub: (r) => (r.status !== 'on_leave' ? '' : r.overdue ? 'Quá ngày dự kiến' : dayText(r.days_left))
  },
  { key: 'actual_end', label: 'Ngày trở lại', type: 'date' },
  { key: 'status_label', label: 'Trạng thái' }
];
const RETURN_FIELDS = [
  { key: 'return_date', label: 'Ngày trở lại làm việc', type: 'date', required: true },
  { key: 'note', label: 'Ghi chú', type: 'textarea' }
];
const editFields = computed(() => leaveFieldDefs(data.value?.kinds));
const createFields = computed(() => [{ key: 'user_id', label: 'Nhân sự', type: 'user', required: true }, ...editFields.value]);

function debounced() { clearTimeout(timer); timer = setTimeout(load, 300); }
function open(mode, row) { form.value = { mode, row }; }
function done() { load(); emit('changed'); }
async function save(model) {
  const { mode, row } = form.value;
  const { user_id: userId, ...body } = model;
  const ok = await run(() => (mode === 'create' ? hrmApi.createLeave(userId, body) : mode === 'return' ? hrmApi.returnLeave(row.id, body) : hrmApi.updateLeave(row.id, body)), 'Đã lưu.');
  if (ok) { form.value = null; done(); }
}
async function doCancel() {
  const ok = await run(() => hrmApi.cancelLeave(cancelling.value.id), 'Đã hủy kỳ tạm nghỉ.');
  if (ok) { cancelling.value = null; done(); }
}
async function exportFile(format) {
  try { await hrmApi.exportLeaves(query(), format); } catch (e) { toast.push(e.message, 'danger'); }
}
onMounted(load);
</script>
