<template>
  <div>
    <FilterBar v-model="q" placeholder="Tìm tên nhân sự..." @update:model-value="debounced">
      <NSelect v-model:value="status" :options="[...toOptions(data?.status), { value: 'all', label: 'Tất cả' }]" clearable placeholder="Đang / sắp nghỉ" style="width: 190px" @update:value="load" />
      <NSelect v-model:value="kind" :options="toOptions(data?.kinds)" clearable placeholder="Hình thức" style="width: 190px" @update:value="load" />
      <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
    </FilterBar>

    <StateView :state="state" :message="error" @retry="load">
      <p class="faint">Ghi nhận kỳ tạm nghỉ mới tại thẻ “Quyết định &amp; tạm nghỉ” trong hồ sơ nhân sự.</p>
      <HrmCrud
        item-label="kỳ tạm nghỉ"
        :rows="data?.rows || []"
        :cols="cols"
        :has-row-actions="!!data?.can_manage"
        :scroll-x="900"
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
      :title="form?.mode === 'return' ? 'Ghi nhận trở lại làm việc' : 'Sửa kỳ tạm nghỉ'"
      :fields="form?.mode === 'return' ? RETURN_FIELDS : editFields"
      :initial="form?.mode === 'return' ? {} : form?.row || {}"
      :saving="busy"
      width="520px"
      @close="form = null"
      @submit="save"
    />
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
import { toOptions, useAction, useLoader } from './hrmShared';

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
  { key: 'user_name', label: 'Nhân sự' },
  { key: 'kind_label', label: 'Hình thức' },
  { key: 'start_date', label: 'Từ ngày', type: 'date' },
  { key: 'expected_end', label: 'Dự kiến trở lại', type: 'date' },
  { key: 'status_label', label: 'Trạng thái', format: (r) => (r.overdue ? `${r.status_label} (quá hạn)` : r.status_label) }
];
const RETURN_FIELDS = [
  { key: 'return_date', label: 'Ngày trở lại làm việc', type: 'date', required: true },
  { key: 'note', label: 'Ghi chú', type: 'textarea' }
];
const editFields = computed(() => [
  { key: 'kind', label: 'Hình thức', type: 'select', required: true, options: toOptions(data.value?.kinds) },
  { key: 'start_date', label: 'Ngày bắt đầu', type: 'date', required: true },
  { key: 'expected_end', label: 'Ngày dự kiến trở lại', type: 'date', required: true },
  { key: 'note', label: 'Ghi chú', type: 'textarea' }
]);

function debounced() { clearTimeout(timer); timer = setTimeout(load, 300); }
function open(mode, row) { form.value = { mode, row }; }
function done() { load(); emit('changed'); }
async function save(model) {
  const { mode, row } = form.value;
  const ok = await run(() => (mode === 'return' ? hrmApi.returnLeave(row.id, model) : hrmApi.updateLeave(row.id, model)), 'Đã lưu.');
  if (ok) { form.value = null; done(); }
}
async function doCancel() {
  const ok = await run(() => hrmApi.cancelLeave(cancelling.value.id), 'Đã hủy kỳ tạm nghỉ.');
  if (ok) { cancelling.value = null; done(); }
}
async function exportCsv() {
  try { await hrmApi.exportLeaves(query()); } catch (e) { toast.push(e.message, 'danger'); }
}
onMounted(load);
</script>
