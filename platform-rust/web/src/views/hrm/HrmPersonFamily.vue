<template>
  <StateView :state="state" :message="error" @retry="load">
    <p v-if="data?.pending?.length" class="info-banner">Đang chờ duyệt: {{ data.pending.map((p) => p.summary).join('; ') }}</p>
    <HrmCrud
      title="Người phụ thuộc"
      item-label="người phụ thuộc"
      :rows="data?.rows || []"
      :cols="cols"
      :fields="fields"
      :can-add="canWrite"
      :can-edit="canWrite"
      :can-delete="canWrite"
      :ok-message="(r) => (r?.request_id ? 'Đã gửi đề xuất chờ duyệt.' : 'Đã lưu.')"
      :create="(b) => hrmApi.addDependent(uid, b)"
      :update="(row, b) => hrmApi.updateDependent(row.id, b)"
      :destroy="(row) => hrmApi.deleteDependent(row.id)"
      @changed="load(); $emit('changed')"
    />
    <p v-if="data?.can?.request" class="faint">Thay đổi của bạn chỉ có hiệu lực sau khi Phòng HCTH duyệt.</p>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import StateView from '@/components/shared/StateView.vue';
import { hrmApi } from '@/api/hrm';
import HrmCrud from './HrmCrud.vue';
import { useLoader } from './hrmShared';

const props = defineProps({ uid: { type: Number, required: true } });
defineEmits(['changed']);

const loader = useLoader(() => hrmApi.dependents(props.uid));
const { data, state, error, load } = loader;
const relations = ref([]);
const canWrite = computed(() => !!(data.value?.can?.manage || data.value?.can?.request));

const cols = [
  { key: 'full_name', label: 'Họ tên' },
  { key: 'relation', label: 'Quan hệ' },
  { key: 'dob', label: 'Ngày sinh', type: 'date' },
  { key: 'active', label: 'Đang giảm trừ', type: 'bool' }
];
const fields = computed(() => [
  { key: 'full_name', label: 'Họ và tên', type: 'text', required: true },
  { key: 'relation', label: 'Quan hệ', type: 'select', required: true, options: relations.value.map((r) => ({ value: r, label: r })) },
  { key: 'dob', label: 'Ngày sinh', type: 'date' },
  { key: 'id_number', label: 'Số định danh/CCCD', type: 'text' },
  { key: 'tax_code', label: 'Mã số thuế', type: 'text' },
  { key: 'is_tax_dependent', label: 'Đăng ký giảm trừ gia cảnh', type: 'bool' },
  { key: 'from_date', label: 'Giảm trừ từ ngày', type: 'date' },
  { key: 'to_date', label: 'Giảm trừ đến ngày', type: 'date' },
  { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ...(data.value?.can?.request ? [{ key: 'request_note', label: 'Ghi chú cho người duyệt', type: 'textarea' }] : [])
]);

onMounted(async () => {
  load();
  try { relations.value = (await hrmApi.dependentMeta()).relations || []; } catch { relations.value = []; }
});
</script>
