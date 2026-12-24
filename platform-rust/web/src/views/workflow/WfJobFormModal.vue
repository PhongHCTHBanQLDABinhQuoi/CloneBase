<template>
  <BaseModal :open="open" :title="job ? 'Sửa phiếu quy trình' : 'Khởi tạo phiếu quy trình'" width="720px" @close="$emit('close')">
    <div v-if="!job" class="field-group">
      <label>Quy trình *</label>
      <NSelect v-model:value="form.template_id" filterable :options="tplOptions" placeholder="Chọn quy trình..." @update:value="onTemplate" />
      <div v-if="!tplOptions.length" class="faint">Không có quy trình nào bạn được tạo phiếu.</div>
    </div>
    <template v-if="!job || job.perm?.edit">
      <div class="field-group"><label>Tiêu đề phiếu *</label><NInput v-model:value="form.title" :maxlength="500" /></div>
      <div class="field-group"><label>Mô tả, ghi chú</label><NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" /></div>
      <div class="field-group"><NCheckbox v-model:checked="form.urgent">Phiếu khẩn</NCheckbox></div>
    </template>
    <div v-else class="faint field-group">Thông tin chung của phiếu đang khóa — chỉ sửa được trường của bước.</div>

    <WfDataFields v-model="data" :fields="shownFields" :files-meta="job?.files_meta || {}" />

    <template v-if="!job && form.template_id">
      <div class="field-group"><label>Người xử lý bước đầu (để trống: theo cấu hình quy trình)</label><UserSelect v-model="form.assignee_id" /></div>
      <div class="field-group"><label>Người theo dõi</label><UserSelect v-model="form.followers" multiple /></div>
      <div class="field-group">
        <label>Liên kết đề xuất</label>
        <NSelect v-model:value="form.link_request_id" filterable remote clearable :options="reqOptions" placeholder="Gõ để tìm đề xuất" @focus="searchReq('')" @search="searchReq" />
      </div>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton :loading="saving" @click="save">{{ job ? 'Lưu thay đổi' : 'Khởi tạo' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import WfDataFields from './WfDataFields.vue';
import { clone, emptyOf, isEmptyValue, NO_INPUT, same } from './wfUtils';

const props = defineProps({
  open: { type: Boolean, default: false },
  templates: { type: Array, default: () => [] },
  job: { type: Object, default: null },
  templateId: { type: Number, default: null }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const saving = ref(false);
const form = reactive({ template_id: null, title: '', description: '', urgent: false, assignee_id: null, followers: [], link_request_id: null });
const data = ref({});
const reqs = ref([]);

const tplOptions = computed(() => props.templates.filter((t) => t.can_create).map((t) => ({ label: t.name, value: t.id })));
const tpl = computed(() => props.templates.find((t) => t.id === form.template_id) || null);
const reqOptions = computed(() => reqs.value.map((r) => ({ label: `${r.counter_label || r.code || `#${r.id}`} · ${r.title}`, value: r.id })));

const shownFields = computed(() => {
  const j = props.job;
  if (!j) {
    const steps = tpl.value?.steps || [];
    const start = steps.find((s) => s.step_key === tpl.value?.start_step_key) || steps[0];
    return (tpl.value?.fields || []).filter((f) => !f.stage_key || (f.stage_key === start?.step_key && f.io === 'input'));
  }
  const curNo = j.current_step?.step_no || 0;
  const noOf = Object.fromEntries((j.steps || []).map((s) => [s.step_key, s.step_no]));
  const hidden = new Set(j.hidden_fields || []);
  return (j.fields || []).filter((f) => {
    if (hidden.has(f.key)) return false;
    if (!f.stage_key) return j.perm?.edit;
    if (f.stage_key === j.current_step?.step_key) return j.perm?.edit_step;
    return (noOf[f.stage_key] || 999) < curNo && j.perm?.edit_prev;
  });
});

watch(() => props.open, (v) => {
  if (!v) return;
  const j = props.job;
  Object.assign(form, {
    template_id: j?.template_id || props.templateId || null,
    title: j?.title || '', description: j?.description || '', urgent: !!j?.urgent,
    assignee_id: null, followers: [], link_request_id: null
  });
  data.value = clone(j?.data || {});
}, { immediate: true });

function onTemplate() { data.value = {}; }
async function searchReq(q) {
  try { const r = await workflowApi.requests(q); reqs.value = Array.isArray(r) ? r : []; } catch { reqs.value = []; }
}

async function save() {
  const j = props.job;
  if (!j && !form.template_id) return toast.push('Chọn quy trình', 'warn');
  if ((!j || j.perm?.edit) && !form.title.trim()) return toast.push('Nhập tiêu đề phiếu', 'warn');
  const values = {};
  for (const f of shownFields.value) {
    if (NO_INPUT.includes(f.type)) continue;
    const v = data.value[f.key] ?? emptyOf(f);
    if (j ? !same(v, j.data?.[f.key] ?? emptyOf(f)) : !isEmptyValue(v)) values[f.key] = v;
  }
  saving.value = true;
  try {
    if (j) {
      const body = { data: values };
      if (j.perm?.edit) Object.assign(body, { title: form.title.trim(), description: form.description, urgent: form.urgent });
      await workflowApi.updateJob(j.id, body);
      toast.push('Đã cập nhật phiếu', 'ok');
      emit('saved', j.id);
    } else {
      const res = await workflowApi.createJob({
        template_id: form.template_id, title: form.title.trim(), description: form.description || undefined, urgent: form.urgent,
        data: values, followers: form.followers, assignee_id: form.assignee_id || undefined, link_request_id: form.link_request_id || undefined
      });
      toast.push(`Đã tạo phiếu ${res.code || ''}`, 'ok');
      emit('saved', res.id);
    }
  } catch (e) {
    toast.push(e.message, 'danger', 5000);
  } finally {
    saving.value = false;
  }
}
</script>
