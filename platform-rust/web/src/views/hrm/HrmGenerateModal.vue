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
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { api } from '@/api/client';
import { hrmApi } from '@/api/hrm';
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

const fields = computed(() => {
  const list = [{ key: 'template_id', label: 'Mẫu văn bản', type: 'select', required: true, options: templates.value }];
  if (!props.decisionId) list.push({ key: 'user_ids', label: 'Nhân sự (tối đa 200)', type: 'users', required: true });
  list.push({ key: 'save', label: 'Lưu một bản vào hồ sơ từng người', type: 'bool' });
  return list;
});

watch(() => props.open, async (v) => {
  if (!v) return;
  initial.value = { template_id: props.templateId, user_ids: [...props.userIds] };
  try {
    templates.value = (await hrmApi.templates(0)).map((t) => ({ value: t.id, label: `${t.name} (${t.kind_label})` }));
  } catch (e) {
    toast.push(e.message, 'danger');
  }
});

async function submit(m) {
  const body = { save: !!m.save };
  if (props.decisionId) body.decision_id = props.decisionId;
  else body.user_ids = m.user_ids;
  const ok = await run(async () => {
    const res = await hrmApi.generate(m.template_id, body);
    await api.download(`/api/files/${res.file_id}`, res.name);
  }, 'Đã tạo văn bản.');
  if (ok) emit('close');
}
</script>
