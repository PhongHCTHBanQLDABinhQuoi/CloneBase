<template>
  <FieldsModal
    :open="open"
    :title="title"
    :fields="fields"
    :initial="initial"
    :loading="busy"
    :server-error="lastError"
    :ok-text="curType === 'report' ? 'Gửi báo cáo' : 'Lập biên bản'"
    width="760px"
    @change="onChange"
    @close="$emit('close')"
    @submit="save"
  >
    <template #top>
      <p v-if="assets.length" class="picked">
        <b>{{ assets.length }} tài sản đã chọn:</b>
        {{ assets.slice(0, 12).map((a) => `${a.code} – ${a.name}`).join('; ') }}<template v-if="assets.length > 12"> … và {{ assets.length - 12 }} tài sản khác</template>
      </p>
      <div v-if="curType === 'report'" class="info-banner">Báo cáo được gửi Phòng HCTH (người quản lý tài sản) xác nhận.</div>
    </template>
    <template #field-asset_ids="{ form }">
      <AssetPicker :key="session" v-model="form.asset_ids" :seed="assets" />
    </template>
  </FieldsModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import FieldsModal from './FieldsModal.vue';
import AssetPicker from './AssetPicker.vue';
import { assetsApi } from '@/api/assets';
import { useAuthStore } from '@/stores/auth';
import { todayIso } from '@/utils/format';
import { DISPOSE_METHODS, compact, opts, rowOpts, uploadPending, useAction } from './assetsShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, required: true },
  type: { type: String, default: 'allocate' },
  assets: { type: Array, default: () => [] } // tài sản chọn sẵn [{id, code, name}]
});
const emit = defineEmits(['close', 'saved']);
const auth = useAuthStore();
const { busy, run, toast, lastError } = useAction();
const curType = ref(props.type);
const session = ref(0);

const allowedType = () => (props.meta.perm?.manage ? props.type : 'report');

watch(() => props.open, (open) => {
  if (!open) return;
  curType.value = allowedType();
  lastError.value = '';
  session.value++;
}, { immediate: true });

// Giá trị mặc định đổi theo nghiệp vụ.
function defaultsFor(type) {
  const me = auth.user?.id ?? null;
  return {
    giver_id: type === 'allocate' ? me : null,
    receiver_id: type === 'revoke' ? me : null,
    to_location_id: type === 'revoke' ? Number(props.meta.settings?.store_location_id) || null : null,
    method: type === 'dispose' ? DISPOSE_METHODS[0] : null
  };
}

const initial = computed(() => ({
  type: allowedType(),
  move_date: todayIso(),
  asset_ids: props.assets.map((a) => a.id),
  repair_kind: 'repair',
  report_kind: 'broken',
  ...defaultsFor(allowedType())
}));

function onChange(name, value, form) {
  if (name !== 'type') return;
  curType.value = value;
  Object.assign(form, defaultsFor(value));
}

const title = computed(() => {
  const label = props.meta.moveType?.[curType.value] || 'Biến động tài sản';
  return curType.value === 'report' ? label : `${label} — lập biên bản`;
});

const DATE_LABEL = {
  allocate: 'Ngày bàn giao', transfer: 'Ngày bàn giao', revoke: 'Ngày thu hồi',
  repair: 'Ngày đưa đi', dispose: 'Ngày thanh lý (ghi giảm)', report: 'Ngày phát hiện'
};

const fields = computed(() => {
  const m = props.meta;
  const types = opts(m.moveType).filter((o) => m.perm?.manage || o.value === 'report');
  const is = (...t) => (f) => t.includes(f.type);
  return [
    { name: 'type', label: 'Nghiệp vụ', type: 'select', options: types, required: true },
    { name: 'move_date', label: (f) => DATE_LABEL[f.type] || 'Ngày lập', type: 'date', required: true },
    { name: 'asset_ids', label: 'Tài sản', type: 'custom', multiple: true, required: true },
    { name: 'to_user_id', label: 'Người nhận', type: 'user', when: is('allocate', 'transfer'), hint: (f) => (f.type === 'allocate' ? 'Người nhận phải xác nhận trên hệ thống (hoặc Phòng HCTH xác nhận thay khi đã ký biên bản giấy)' : 'Để trống nếu chỉ điều chuyển phòng/địa điểm') },
    { name: 'to_dept_id', label: 'Phòng nhận', type: 'dept', when: is('allocate', 'transfer'), hint: 'Để trống = phòng của người nhận' },
    { name: 'to_location_id', label: (f) => (f.type === 'revoke' ? 'Thu hồi về' : 'Địa điểm đặt'), type: 'select', options: rowOpts(m.locations), when: is('allocate', 'transfer', 'revoke') },
    { name: 'giver_id', label: 'Người giao (ký biên bản)', type: 'user', when: is('allocate', 'transfer'), hint: (f) => (f.type === 'transfer' ? 'Để trống = người đang sử dụng' : '') },
    { name: 'receiver_id', label: 'Người nhận (Phòng HCTH)', type: 'user', when: is('revoke') },
    { name: 'report_kind', label: 'Báo', type: 'select', options: [{ value: 'broken', label: 'Tài sản bị hỏng' }, { value: 'lost', label: 'Tài sản bị mất' }], when: is('report'), required: true },
    { name: 'repair_kind', label: 'Loại', type: 'select', options: [{ value: 'repair', label: 'Sửa chữa' }, { value: 'maintenance', label: 'Bảo dưỡng định kỳ' }], when: is('repair'), required: true },
    { name: 'vendor', label: 'Đơn vị sửa chữa, bảo dưỡng', when: is('repair'), max: 300 },
    { name: 'assignee_id', label: 'Giao việc theo dõi cho', type: 'user', when: is('repair'), hint: 'Tạo công việc trong phân hệ Công việc (không bắt buộc)' },
    { name: 'decision_no', label: 'Số quyết định thanh lý', when: is('dispose'), required: true, max: 100 },
    { name: 'decision_date', label: 'Ngày quyết định', type: 'date', when: is('dispose') },
    { name: 'method', label: 'Hình thức thanh lý', type: 'select', options: DISPOSE_METHODS.map((x) => ({ value: x, label: x })), when: is('dispose') },
    { name: 'recovery_value', label: 'Giá trị thu hồi (đồng)', type: 'money', when: is('dispose') },
    { name: 'cost', label: (f) => (f.type === 'dispose' ? 'Chi phí thanh lý (đồng)' : 'Chi phí dự kiến (đồng)'), type: 'money', when: is('repair', 'dispose') },
    {
      name: 'reason', type: 'textarea', max: 2000,
      label: (f) => ({ allocate: 'Mục đích sử dụng', transfer: 'Lý do điều chuyển', revoke: 'Lý do thu hồi', repair: 'Tình trạng hư hỏng / nội dung yêu cầu', dispose: 'Lý do thanh lý', report: 'Mô tả tình trạng hỏng / hoàn cảnh mất' }[f.type] || 'Lý do / nội dung'),
      required: ['repair', 'report'].includes(curType.value)
    },
    { name: 'note', label: 'Ghi chú', type: 'textarea', max: 2000 },
    { name: 'files', label: (f) => (f.type === 'report' ? 'Ảnh, tài liệu kèm theo' : 'Tệp kèm theo (biên bản đã ký, quyết định, báo giá…)'), type: 'files', full: true }
  ];
});

async function save(body) {
  const { files, ...data } = body;
  const res = await run(async () => {
    const payload = compact(data);
    const ids = await uploadPending(files);
    if (ids.length) payload.file_ids = ids;
    return assetsApi.createMove(payload);
  });
  if (!res) return;
  toast.push(`Đã lập biên bản ${res.code}${res.status === 'pending' && data.type !== 'report' ? ' — chờ người nhận xác nhận' : ''}`, 'ok');
  emit('saved', res.id);
}
</script>

<style scoped>
.picked { font-size: 13px; margin: 0 0 10px; }
</style>
