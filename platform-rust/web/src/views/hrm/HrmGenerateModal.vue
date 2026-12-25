<template>
  <HrmFormModal
    :open="open"
    title="Tạo văn bản từ mẫu"
    :fields="fields"
    :initial="initial"
    :saving="busy"
    ok-text="Tạo & tải về"
    width="520px"
    @close="$emit('close')"
    @submit="submit"
  >
    <p class="faint">Ô thông tin văn bản điền vào biến tương ứng trong mẫu, có thể để trống{{ decisionId ? ' (để trống thì lấy theo quyết định)' : '' }}. Biến nhạy cảm chỉ được điền khi người tạo có quyền quản lý hồ sơ.</p>
  </HrmFormModal>
  <ConfirmModal
    :open="!!confirming"
    title="Tạo văn bản hàng loạt"
    :message="`Sẽ tạo ${confirming?.user_ids?.length || 0} văn bản trong một tệp .zip chứa dữ liệu cá nhân của nhiều người. Tên tệp có họ tên. Tiếp tục?`"
    :loading="busy"
    @close="confirming = null"
    @confirm="generate(confirming)"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { api } from '@/api/client';
import { hrmApi } from '@/api/hrm';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import HrmFormModal from './HrmFormModal.vue';
import { useAction } from './hrmShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  userIds: { type: Array, default: () => [] },
  decisionId: { type: Number, default: null },
  templateId: { type: Number, default: null }
});
const emit = defineEmits(['close']);
const { busy, run, toast } = useAction();
const templates = ref([]);
const initial = ref({});
const confirming = ref(null);

const fields = computed(() => {
  const list = [{ key: 'template_id', label: 'Mẫu văn bản', type: 'select', required: true, options: templates.value }];
  if (!props.decisionId) list.push({ key: 'user_ids', label: 'Nhân sự (tối đa 200)', type: 'users', required: true });
  list.push(
    { key: 'so_quyet_dinh', label: 'Số văn bản {{so_quyet_dinh}}', type: 'text' },
    { key: 'ngay_ky', label: 'Ngày ký {{ngay_ky}}', type: 'date' },
    { key: 'ngay_hieu_luc', label: 'Ngày hiệu lực {{ngay_hieu_luc}}', type: 'date' },
    { key: 'den_ngay', label: 'Đến ngày {{den_ngay}}', type: 'date' },
    { key: 'noi_dung', label: 'Nội dung {{noi_dung}}', type: 'textarea' },
    { key: 'save', label: 'Lưu một bản vào hồ sơ từng người', type: 'bool' }
  );
  return list;
});

watch(() => props.open, async (v) => {
  confirming.value = null;
  if (!v) return;
  initial.value = { template_id: props.templateId, user_ids: [...props.userIds] };
  try {
    templates.value = (await hrmApi.templates(0)).map((t) => ({ value: t.id, label: `${t.name} (${t.kind_label})` }));
  } catch (e) {
    toast.push(e.message, 'danger');
  }
});

const EXTRA_KEYS = ['so_quyet_dinh', 'ngay_ky', 'ngay_hieu_luc', 'den_ngay', 'noi_dung'];
function submit(m) {
  if (!props.decisionId && m.user_ids.length > 1) confirming.value = m;
  else generate(m);
}
async function generate(m) {
  const extra = Object.fromEntries(EXTRA_KEYS.filter((k) => m[k]).map((k) => [k, m[k]]));
  const body = { save: !!m.save, extra };
  if (props.decisionId) body.decision_id = props.decisionId;
  else body.user_ids = m.user_ids;
  const ok = await run(async () => {
    const res = await hrmApi.generate(m.template_id, body);
    await api.download(`/api/files/${res.file_id}`, res.name);
  }, 'Đã tạo văn bản.');
  if (ok) { confirming.value = null; emit('close'); }
}
</script>
