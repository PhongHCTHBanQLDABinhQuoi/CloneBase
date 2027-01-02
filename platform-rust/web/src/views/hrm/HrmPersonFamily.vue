<template>
  <StateView :state="state" :message="error" @retry="load">
    <p class="info-banner">
      Số định danh, mã số thuế là dữ liệu nhạy cảm (chỉ chính chủ và Phòng HCTH xem). Người đăng ký giảm trừ gia cảnh được dùng để tính thuế thu nhập cá nhân.
      Bảng che sẵn, chỉ hiện 4 số cuối; bấm con mắt để xem đủ (tự che lại sau 20 giây).
    </p>
    <p v-if="data?.pending?.length" class="info-banner">
      Đang chờ duyệt:
      <template v-for="(p, i) in data.pending" :key="p.id"><template v-if="i">; </template><a href="#" @click.prevent="$emit('open-change', p.id)">{{ p.summary }}</a></template>
    </p>
    <HrmCrud
      title="Người phụ thuộc"
      item-label="người phụ thuộc"
      :rows="data?.rows || []"
      :cols="cols"
      :fields="fields"
      :can-add="canWrite"
      :can-edit="canWrite"
      :can-delete="canWrite"
      :add-label="data?.can?.request ? 'Khai báo' : 'Thêm'"
      :edit-label="data?.can?.request ? 'Đề nghị sửa' : 'Sửa'"
      :scroll-x="820"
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
import { fmtDate } from '@/utils/format';
import { useLoader } from './hrmShared';

const props = defineProps({ uid: { type: Number, required: true } });
defineEmits(['changed', 'open-change']);

const loader = useLoader(() => hrmApi.dependents(props.uid));
const { data, state, error, load } = loader;
const relations = ref([]);
const canWrite = computed(() => !!(data.value?.can?.manage || data.value?.can?.request));

const cols = [
  { key: 'full_name', label: 'Họ tên' },
  { key: 'relation', label: 'Quan hệ' },
  { key: 'dob', label: 'Ngày sinh', type: 'date' },
  // Dòng 530 — che sẵn, bấm con mắt mới hiện (và tự che lại sau 20 giây).
  { key: 'id_number', label: 'Số định danh', sensitive: true },
  { key: 'tax_code', label: 'Mã số thuế', sensitive: true },
  {
    key: 'is_tax_dependent', label: 'Giảm trừ gia cảnh',
    chip: (r) => (Number(r.is_tax_dependent) ? { label: 'Đăng ký', tone: 'info' } : { label: 'Không', tone: 'todo' }),
    sub: (r) => (Number(r.is_tax_dependent) && (r.from_date || r.to_date) ? `${fmtDate(r.from_date)} – ${r.to_date ? fmtDate(r.to_date) : 'nay'}` : '')
  },
  { key: 'note', label: 'Ghi chú' }
];
const fields = computed(() => [
  { key: 'full_name', label: 'Họ và tên', type: 'text', required: true },
  { key: 'relation', label: 'Quan hệ', type: 'select', required: true, options: relations.value.map((r) => ({ value: r, label: r })) },
  { key: 'dob', label: 'Ngày sinh', type: 'date' },
  { key: 'id_number', label: 'Số định danh/CCCD', type: 'text' },
  { key: 'tax_code', label: 'Mã số thuế', type: 'text' },
  { key: 'is_tax_dependent', label: 'Đăng ký giảm trừ gia cảnh', type: 'bool' },
  { key: 'from_date', label: 'Giảm trừ từ ngày', type: 'date', show: (m) => !!Number(m.is_tax_dependent) },
  { key: 'to_date', label: 'Giảm trừ đến ngày', type: 'date', show: (m) => !!Number(m.is_tax_dependent) },
  { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ...(data.value?.can?.request ? [{ key: 'request_note', label: 'Ghi chú cho người duyệt', type: 'textarea' }] : [])
]);

onMounted(async () => {
  load();
  try { relations.value = (await hrmApi.dependentMeta()).relations || []; } catch { relations.value = []; }
});
</script>
