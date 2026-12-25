<template>
  <div class="field-group"><label>Tiêu đề hồ sơ *</label><NInput v-model:value="form.title" /></div>
  <div class="field-row">
    <div class="field-group"><label>Mã hồ sơ (trống = tự cấp)</label><NInput v-model:value="form.code" /></div>
    <div class="field-group"><label>Năm</label><NInputNumber v-model:value="form.year" :min="1900" :max="2200" style="width: 100%" /></div>
  </div>
  <div class="field-row">
    <div class="field-group"><label>Đơn vị lập</label><DeptSelect v-model="form.dept_id" /></div>
    <div v-if="manage" class="field-group"><label>Người lập</label><UserSelect v-model="form.owner_id" /></div>
  </div>
  <div class="field-row">
    <div class="field-group"><label>Thời hạn bảo quản</label><NSelect v-model:value="form.retention" :options="retentionOpts" placeholder="Chưa xác định" clearable /></div>
    <div class="field-group"><label>Ngày bắt đầu</label><NDatePicker v-model:formatted-value="form.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
    <div class="field-group"><label>Ngày kết thúc</label><NDatePicker v-model:formatted-value="form.end_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
  </div>
  <div class="field-row">
    <div class="field-group"><label>Số tờ</label><NInputNumber v-model:value="form.sheets" :min="0" clearable style="width: 100%" /></div>
    <div class="field-group"><label>Kho</label><NInput v-model:value="form.storage" /></div>
    <div class="field-group"><label>Kệ</label><NInput v-model:value="form.shelf" /></div>
    <div class="field-group"><label>Hộp</label><NInput v-model:value="form.box" /></div>
  </div>
  <div class="field-group"><label>Ghi chú</label><NInput v-model:value="form.note" type="textarea" :rows="2" /></div>
</template>

<script setup>
import { computed } from 'vue';
import { NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({
  form: { type: Object, required: true },
  meta: { type: Object, default: null },
  manage: { type: Boolean, default: false }
});
// 0 = vĩnh viễn; số dương = số năm.
const retentionOpts = computed(() => [{ value: 0, label: 'Vĩnh viễn' }, ...(props.meta?.retentionYears || []).map((y) => ({ value: y, label: `${y} năm` }))]);
</script>
