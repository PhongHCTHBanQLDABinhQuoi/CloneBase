<template>
  <BaseModal :open="open" title="Khởi tạo quy trình hội nhập, nghỉ việc" width="760px" @close="close">
    <div class="field-group">
      <label>Mẫu quy trình *</label>
      <NSelect v-model:value="form.template_id" :options="templateOptions" :loading="loadingTpl" placeholder="Chọn mẫu..." />
    </div>
    <div class="field-group">
      <label>Nhân sự *</label>
      <UserSelect v-model="form.employee_id" />
    </div>
    <div class="field-row">
      <div class="field-group">
        <label>Ngày bắt đầu *</label>
        <NDatePicker v-model:formatted-value="form.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      </div>
      <div class="field-group">
        <label>Ngày hết thử việc</label>
        <NDatePicker v-model:formatted-value="form.probation_end" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable />
      </div>
    </div>
    <div class="field-group">
      <label>Ghi chú</label>
      <NInput v-model:value="form.note" type="textarea" :rows="2" />
    </div>

    <div v-if="tplError" class="error-banner" role="alert">
      <span>{{ tplError }}</span><BaseButton variant="secondary" size="sm" @click="loadTemplates">Thử lại</BaseButton>
    </div>
    <p v-else-if="!loadingTpl && !templates.length" class="faint">Chưa có mẫu quy trình đang áp dụng.</p>
    <p v-else-if="!ready" class="faint">Chọn mẫu, nhân sự và ngày bắt đầu để xem trước các đầu mục.</p>
    <p v-else-if="previewing" class="faint">Đang tính người phụ trách và hạn...</p>
    <div v-else-if="previewError" class="error-banner" role="alert">
      <span>{{ previewError }}</span><BaseButton variant="secondary" size="sm" @click="loadPreview">Thử lại</BaseButton>
    </div>
    <template v-else-if="preview">
      <b>{{ preview.items.length }} đầu mục</b>
      <ul class="ob-preview">
        <li v-for="it in preview.items" :key="it.template_item_id">
          <div class="ob-preview-main">
            <div>{{ it.title }}</div>
            <div class="faint">{{ it.basis }} · Hạn {{ fmtDate(it.due_date) }}</div>
          </div>
          <span v-if="SELF_KINDS.includes(it.item_kind)" class="faint">Chính người mới</span>
          <UserSelect v-else class="ob-preview-owner" :model-value="owners[it.template_item_id] ?? it.owner_id" :clearable="false" placeholder="Chưa xác định" @update:model-value="(v) => (owners[it.template_item_id] = v)" />
        </li>
      </ul>
    </template>

    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="close">Hủy</BaseButton>
      <BaseButton :loading="saving" :disabled="!ready || previewing || !preview?.items?.length" @click="submit">Khởi tạo, giao việc</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import { onboardingApi } from '@/api/onboarding';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { SELF_KINDS, todayLocal } from './onboardingShared';

const props = defineProps({ open: { type: Boolean, default: false }, meta: { type: Object, required: true } });
const emit = defineEmits(['close', 'created']);
const toast = useToastStore();

const form = reactive({ template_id: null, employee_id: null, start_date: todayLocal(), probation_end: null, note: '' });
const templates = ref([]);
const loadingTpl = ref(false);
const tplError = ref('');
const preview = ref(null);
const previewing = ref(false);
const previewError = ref('');
const owners = ref({});
const saving = ref(false);
let seq = 0;

const ready = computed(() => !!(form.template_id && form.employee_id && form.start_date));
const templateOptions = computed(() => templates.value.map((t) => ({
  value: t.id,
  label: `${props.meta.kinds?.[t.kind] || t.kind}: ${t.name} (${t.item_count} đầu mục)`
})));

async function loadTemplates() {
  loadingTpl.value = true;
  tplError.value = '';
  try { templates.value = await onboardingApi.templates(); }
  catch (e) { tplError.value = e.message; }
  finally { loadingTpl.value = false; }
}
async function loadPreview() {
  const my = ++seq;
  preview.value = null;
  previewError.value = '';
  owners.value = {};
  if (!ready.value) { previewing.value = false; return; }
  previewing.value = true;
  try {
    const r = await onboardingApi.preview(form.template_id, { employee_id: form.employee_id, start_date: form.start_date });
    if (my === seq) preview.value = r;
  } catch (e) {
    if (my === seq) previewError.value = e.message;
  } finally {
    if (my === seq) previewing.value = false;
  }
}
function close() { if (!saving.value) emit('close'); }
async function submit() {
  const changed = {};
  for (const it of preview.value.items) {
    const v = owners.value[it.template_item_id];
    if (v && v !== it.owner_id) changed[it.template_item_id] = v;
  }
  saving.value = true;
  try {
    const r = await onboardingApi.startProcess({
      template_id: form.template_id,
      employee_id: form.employee_id,
      start_date: form.start_date,
      probation_end: form.probation_end || null,
      note: form.note.trim() || null,
      owners: changed
    });
    toast.push(`Đã khởi tạo: ${r.items} đầu mục, giao ${r.tasks} công việc`, 'ok');
    emit('created', r.id);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}

watch(() => props.open, (v) => {
  if (!v) return;
  Object.assign(form, { template_id: null, employee_id: null, start_date: todayLocal(), probation_end: null, note: '' });
  loadPreview();
  loadTemplates();
}, { immediate: true });
watch(() => [form.template_id, form.employee_id, form.start_date], loadPreview);
</script>

<style scoped>
.ob-preview { list-style: none; padding: 0; margin: 8px 0 0; display: flex; flex-direction: column; gap: 8px; }
.ob-preview li { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface-2); }
.ob-preview-main { flex: 1 1 260px; min-width: 0; }
.ob-preview-owner { width: 260px; max-width: 100%; }
</style>
