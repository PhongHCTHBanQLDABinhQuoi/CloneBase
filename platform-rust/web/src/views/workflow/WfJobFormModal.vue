<template>
  <BaseModal :open="open" :title="job ? 'Sửa phiếu quy trình' : 'Khởi tạo phiếu quy trình'" width="720px" @close="$emit('close')">
    <WfTemplatePicker v-if="picking" :templates="templates" @pick="pick" />
    <template v-else>
    <div v-if="!job" class="field-group wjf-chosen">
      <span>Quy trình: <b>{{ tpl?.name }}</b></span>
      <BaseButton variant="ghost" size="sm" @click="form.template_id = null">Đổi quy trình</BaseButton>
    </div>
    <div v-if="!job && tpl" class="wjf-intro">
      <div v-if="tpl.description" class="wjf-desc">{{ tpl.description }}</div>
      <div class="wjf-meta">
        <span>Bắt đầu tại bước: <b>{{ startStep?.name || 'Bước 1' }}</b></span>
        <span>Tổng cộng: <b>{{ (tpl.steps || []).length }}</b> bước</span>
        <StatusChip v-if="tpl.counter_enabled" tone="info">Có bộ đếm số phiếu</StatusChip>
      </div>
    </div>
    <template v-if="!job || job.perm?.edit">
      <div class="field-group"><label>Tiêu đề phiếu *</label><NInput v-model:value="form.title" :maxlength="500" /></div>
      <div class="field-group"><label>Mô tả, ghi chú</label><NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" /></div>
      <div class="field-group"><NCheckbox v-model:checked="form.urgent">Phiếu khẩn</NCheckbox></div>
    </template>
    <div v-else class="faint field-group">Thông tin chung của phiếu đang khóa — chỉ sửa được trường của bước.</div>

    <WfDataFields v-model="data" :fields="shownFields" :all-fields="job?.fields || tpl?.fields || []" :hidden="job?.hidden_fields || []" :files-meta="job?.files_meta || {}" />

    <template v-if="!job && form.template_id">
      <div class="field-group"><label>Người xử lý bước đầu (để trống: theo cấu hình quy trình)</label><UserSelect v-model="form.assignee_id" /></div>
      <div class="field-group"><label>Người theo dõi</label><UserSelect v-model="form.followers" multiple /></div>
      <div class="field-group">
        <label>Liên kết đề xuất</label>
        <NSelect v-model:value="form.link_request_id" filterable remote clearable :options="reqOptions" placeholder="Gõ để tìm đề xuất" @focus="searchReq('')" @search="searchReq" />
      </div>
      <div class="field-group">
        <label>Tài liệu đính kèm khác</label>
        <div class="wjf-files">
          <span v-for="f in extraFiles" :key="f.id" class="wjf-chip">
            <AppIcon name="paperclip" :size="12" /><span>{{ f.original_name }}</span>
            <button type="button" class="wjf-x" aria-label="Gỡ tệp" @click="extraFiles = extraFiles.filter((x) => x.id !== f.id)"><AppIcon name="x" :size="11" /></button>
          </span>
          <label class="wjf-up">
            <AppIcon name="upload" :size="13" /><span>{{ uploading ? 'Đang tải...' : 'Chọn tệp' }}</span>
            <input type="file" multiple class="wjf-input" :disabled="uploading" @change="uploadExtra" />
          </label>
        </div>
      </div>
    </template>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton v-if="!picking" :loading="saving" @click="save">{{ job ? 'Lưu thay đổi' : 'Khởi tạo' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import WfDataFields from './WfDataFields.vue';
import WfTemplatePicker from './WfTemplatePicker.vue';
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
const extraFiles = ref([]);
const uploading = ref(false);

const picking = computed(() => !props.job && !form.template_id);
const tpl = computed(() => props.templates.find((t) => t.id === form.template_id) || null);
const startStep = computed(() => {
  const steps = tpl.value?.steps || [];
  return steps.find((s) => s.step_key === tpl.value?.start_step_key) || steps[0] || null;
});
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
  // Đọc người theo dõi mặc định SAU khi đã gán quy trình (trước đó `tpl` còn là quy trình cũ).
  form.followers = [...(tpl.value?.default_followers || [])];
  extraFiles.value = [];
  data.value = clone(j?.data || {});
}, { immediate: true });

function pick(id) {
  form.template_id = id;
  data.value = {};
  form.followers = [...(tpl.value?.default_followers || [])];
}
async function uploadExtra(e) {
  const list = e.target.files;
  if (!list?.length) return;
  uploading.value = true;
  try {
    const r = await api.upload(list);
    if (Array.isArray(r)) extraFiles.value = extraFiles.value.concat(r);
  } catch (err) { toast.push(err.message || 'Lỗi tải tệp.', 'danger'); }
  finally { uploading.value = false; e.target.value = ''; }
}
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
    if (f.required && isEmptyValue(v)) return toast.push(`Vui lòng nhập trường bắt buộc: ${f.label}`, 'warn');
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
        data: values, followers: form.followers, assignee_id: form.assignee_id || undefined,
        link_request_id: form.link_request_id || undefined,
        file_ids: extraFiles.value.length ? extraFiles.value.map((f) => f.id) : undefined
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

<style scoped>
.wjf-intro { padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); margin-bottom: 12px; font-size: 13px; }
.wjf-desc { color: var(--ink-soft); margin-bottom: 6px; white-space: pre-wrap; }
.wjf-meta { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.wjf-input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.wjf-up:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.wjf-chosen { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.wjf-files { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.wjf-chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border-radius: var(--r-xs); border: 1px solid var(--border); background: var(--surface-2); font-size: 12px; }
.wjf-x { border: none; background: transparent; color: var(--ink-faint); padding: 0; }
.wjf-up { display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: var(--r-sm); border: 1px dashed var(--border-strong); font-size: 12.5px; cursor: pointer; }
</style>
