<template>
  <div>
    <div v-if="canManage" class="pr-bar">
      <BaseButton size="sm" @click="openForm(null)"><AppIcon name="plus" :size="14" /><span>Tạo kỳ</span></BaseButton>
    </div>
    <StateView v-if="!periods.length" state="empty" title="Chưa có kỳ mục tiêu" icon="calendar" />
    <DataTable v-else :columns="columns" :rows="periods" @row-click="(p) => $emit('select', p.id)">
      <template #cell-name="{ row }">
        <b>{{ row.name }}</b>
        <div v-if="row.note" class="faint">{{ row.note }}</div>
      </template>
      <template #cell-kind="{ row }">{{ PERIOD_KIND[row.kind] || row.kind }}</template>
      <template #cell-start_date="{ row }">{{ fmtDate(row.start_date) }}</template>
      <template #cell-end_date="{ row }">{{ fmtDate(row.end_date) }}</template>
      <template #cell-status="{ row }">
        <div class="pr-chips">
          <StatusChip :tone="row.status === 'open' ? 'done' : 'cancelled'">{{ row.status === 'open' ? 'Đang mở' : 'Đã đóng' }}</StatusChip>
          <StatusChip v-if="row.tree_locked" tone="review">Đã khóa cây</StatusChip>
          <StatusChip v-if="row.id === currentId" tone="info">Kỳ hiện tại</StatusChip>
        </div>
      </template>
      <template #cell-_actions="{ row }">
        <div class="pr-chips">
          <BaseButton size="sm" variant="secondary" @click="openForm(row)">Sửa</BaseButton>
          <BaseButton size="sm" variant="ghost" @click="askStatus(row)">{{ row.status === 'open' ? 'Đóng kỳ' : 'Mở lại' }}</BaseButton>
          <BaseButton size="sm" variant="ghost" @click="askLock(row)">{{ row.tree_locked ? 'Mở khóa cây' : 'Khóa cây' }}</BaseButton>
          <BaseButton v-if="!row.goal_count" size="sm" variant="danger" @click="askDelete(row)">Xóa</BaseButton>
        </div>
      </template>
    </DataTable>

    <BaseModal :open="formOpen" :title="editing ? 'Sửa kỳ mục tiêu' : 'Tạo kỳ mục tiêu'" width="480px" @close="formOpen = false">
      <div class="pr-form">
        <label>Loại kỳ<NSelect v-model:value="form.kind" :options="toOptions(PERIOD_KIND)" @update:value="resetRange" /></label>
        <label>Năm<NInputNumber v-model:value="form.year" :min="2000" :max="2100" @update:value="resetRange" /></label>
        <label v-if="form.kind === 'quarter'">Quý
          <NSelect v-model:value="form.quarter" :options="[1, 2, 3, 4].map((v) => ({ value: v, label: `Quý ${v}` }))" @update:value="resetRange" />
        </label>
        <label v-if="form.kind === 'month'">Tháng<NInputNumber v-model:value="form.month" :min="1" :max="12" @update:value="resetRange" /></label>
        <label>Tên kỳ (để trống = tự đặt)<NInput v-model:value="form.name" /></label>
        <label>Từ ngày (để trống = theo kỳ)
          <NDatePicker v-model:formatted-value="form.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable />
        </label>
        <label>Đến ngày
          <NDatePicker v-model:formatted-value="form.end_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable />
        </label>
        <label>Ghi chú<NInput v-model:value="form.note" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" /></label>
      </div>
      <p v-if="error" class="pr-err" role="alert">{{ error }}</p>
      <template #footer>
        <BaseButton variant="ghost" @click="formOpen = false">Hủy</BaseButton>
        <BaseButton :loading="busy" @click="save">{{ editing ? 'Lưu' : 'Tạo kỳ' }}</BaseButton>
      </template>
    </BaseModal>

    <ConfirmModal
      :open="!!confirm"
      :title="confirm?.title"
      :message="confirm?.message"
      :danger="confirm?.danger"
      :loading="busy"
      @close="confirm = null"
      @confirm="runConfirm"
    />
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { goalsApi } from '@/api/goals';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { PERIOD_KIND, toOptions } from './goalsShared';

const props = defineProps({
  periods: { type: Array, required: true },
  currentId: { type: Number, default: null },
  canManage: { type: Boolean, default: false }
});
const emit = defineEmits(['changed', 'select']);

const toast = useToastStore();
const formOpen = ref(false);
const editing = ref(null);
const form = reactive({});
const error = ref('');
const busy = ref(false);
const confirm = ref(null);

const columns = computed(() => [
  { key: 'name', label: 'Tên kỳ', minWidth: 170 },
  { key: 'kind', label: 'Loại', width: 80 },
  { key: 'start_date', label: 'Từ ngày', width: 110 },
  { key: 'end_date', label: 'Đến ngày', width: 110 },
  { key: 'goal_count', label: 'Mục tiêu', width: 100, align: 'right' },
  { key: 'status', label: 'Trạng thái', width: 190 },
  ...(props.canManage ? [{ key: '_actions', label: 'Thao tác', width: 330 }] : [])
]);

function openForm(p) {
  editing.value = p;
  error.value = '';
  const now = new Date();
  Object.assign(form, {
    kind: p?.kind || 'quarter',
    year: p?.year || now.getFullYear(),
    quarter: p?.quarter || Math.floor(now.getMonth() / 3) + 1,
    month: p?.month || now.getMonth() + 1,
    name: p?.name || '',
    start_date: p?.start_date || null,
    end_date: p?.end_date || null,
    note: p?.note || ''
  });
  formOpen.value = true;
}
function resetRange() {
  form.name = '';
  form.start_date = null;
  form.end_date = null;
}
async function save() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  // Máy chủ tự sinh lại trường nào không gửi, nên khi sửa phải gửi đủ giá trị đang có.
  const body = { kind: form.kind, year: form.year, name: form.name.trim(), note: form.note.trim(), start_date: form.start_date || '', end_date: form.end_date || '' };
  if (form.kind === 'quarter') body.quarter = form.quarter;
  if (form.kind === 'month') body.month = form.month;
  try {
    if (editing.value) await goalsApi.updatePeriod(editing.value.id, body);
    else await goalsApi.createPeriod(body);
    formOpen.value = false;
    toast.push(editing.value ? 'Đã lưu kỳ' : 'Đã tạo kỳ mục tiêu', 'ok');
    emit('changed');
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}

function askStatus(p) {
  const closing = p.status === 'open';
  confirm.value = {
    title: closing ? 'Đóng kỳ mục tiêu' : 'Mở lại kỳ mục tiêu',
    message: closing ? `Đóng kỳ "${p.name}"? Kỳ đã đóng không thêm mục tiêu và không check-in.` : `Mở lại kỳ "${p.name}"?`,
    run: () => goalsApi.periodStatus(p.id, closing ? 'closed' : 'open')
  };
}
function askLock(p) {
  const locking = !p.tree_locked;
  confirm.value = {
    title: locking ? 'Khóa cây mục tiêu' : 'Mở khóa cây mục tiêu',
    message: locking
      ? `Khóa cây mục tiêu kỳ "${p.name}"? Không thêm, sửa, xóa được mục tiêu và kết quả then chốt; vẫn check-in tiến độ.`
      : `Mở khóa cây mục tiêu kỳ "${p.name}"?`,
    run: () => goalsApi.periodLock(p.id, locking)
  };
}
function askDelete(p) {
  confirm.value = { title: 'Xóa kỳ mục tiêu', message: `Xóa kỳ "${p.name}"?`, danger: true, run: () => goalsApi.removePeriod(p.id) };
}
async function runConfirm() {
  busy.value = true;
  try {
    await confirm.value.run();
    confirm.value = null;
    toast.push('Đã cập nhật kỳ mục tiêu', 'ok');
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.pr-bar { display: flex; justify-content: flex-end; margin-bottom: 10px; }
.pr-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.pr-form { display: flex; flex-direction: column; gap: 10px; }
.pr-form label { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 600; color: var(--ink-soft); }
.pr-err { color: var(--danger); font-size: 13px; }
</style>
