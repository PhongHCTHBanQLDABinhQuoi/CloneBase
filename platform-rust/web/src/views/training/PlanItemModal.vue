<template>
  <BaseModal :open="open" :title="item ? (full ? 'Sửa khóa, lớp' : 'Cập nhật thực hiện') : 'Thêm khóa, lớp'" width="680px" @close="$emit('close')">
    <template v-if="full">
      <div class="field-group"><label>Tên khóa, lớp *</label><NInput v-model:value="f.name" maxlength="300" /></div>
      <div class="tr-row">
        <div class="field-group"><label>Hình thức *</label><NSelect v-model:value="f.kind" :options="toOptions(meta.item_kinds)" /></div>
        <div class="field-group"><label>Số người dự kiến</label><NInputNumber v-model:value="f.participants" :min="0" :max="10000" :precision="0" clearable /></div>
      </div>
      <div class="field-group"><label>Đối tượng</label><NInput v-model:value="f.target" maxlength="1000" /></div>
      <div class="tr-row">
        <div class="field-group"><label>Từ ngày</label><NDatePicker v-model:formatted-value="f.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable /></div>
        <div class="field-group"><label>Đến ngày</label><NDatePicker v-model:formatted-value="f.end_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable /></div>
        <div class="field-group"><label>Thời gian (mô tả)</label><NInput v-model:value="f.time_text" maxlength="100" /></div>
      </div>
      <div class="tr-row">
        <div class="field-group"><label>Đơn vị tổ chức</label><NInput v-model:value="f.organizer" maxlength="300" /></div>
        <div class="field-group"><label>Nguồn kinh phí</label><NInput v-model:value="f.funding_source" maxlength="300" /></div>
        <div class="field-group"><label>Kinh phí dự kiến (đ)</label><NInputNumber v-model:value="f.budget" :min="0" clearable /></div>
      </div>
    </template>
    <p v-else class="faint">{{ item?.name }} — kế hoạch đã trình/duyệt, chỉ cập nhật tình hình thực hiện.</p>
    <div class="tr-row">
      <div class="field-group"><label>Trạng thái</label><NSelect v-model:value="f.status" :options="toOptions(meta.item_status)" /></div>
      <div class="field-group"><label>Kinh phí thực hiện (đ)</label><NInputNumber v-model:value="f.actual_cost" :min="0" clearable /></div>
    </div>
    <div class="field-group"><label>Ghi chú</label><NInput v-model:value="f.note" type="textarea" maxlength="2000" /></div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="!!busy" :disabled="full && !f.name.trim()" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, watch } from 'vue';
import { NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { trainingApi } from '@/api/training';
import { toOptions, useAction } from './trainingShared';

const props = defineProps({ open: Boolean, planId: { type: Number, required: true }, item: { type: Object, default: null }, full: Boolean, meta: { type: Object, required: true } });
const emit = defineEmits(['close', 'saved']);
const { busy, run } = useAction();
const f = reactive({ name: '', kind: 'internal', target: '', participants: null, start_date: null, end_date: null, time_text: '', organizer: '', budget: null, funding_source: '', actual_cost: null, status: 'planned', note: '' });

watch(() => props.open, (open) => {
  if (!open) return;
  const x = props.item || {};
  Object.assign(f, {
    name: x.name || '', kind: x.kind || 'internal', target: x.target || '', participants: x.participants ?? null,
    start_date: x.start_date || null, end_date: x.end_date || null, time_text: x.time_text || '', organizer: x.organizer || '',
    budget: x.budget ?? null, funding_source: x.funding_source || '', actual_cost: x.actual_cost ?? null, status: x.status || 'planned', note: x.note || ''
  });
});

async function save() {
  const body = props.full ? { ...f } : { status: f.status, actual_cost: f.actual_cost, note: f.note };
  const ok = await run('save', () => (props.item ? trainingApi.updateItem(props.planId, props.item.id, body) : trainingApi.addItem(props.planId, body)), 'Đã lưu');
  if (ok) emit('saved');
}
</script>
