<template>
  <BaseModal :open="open" :title="modalTitle" width="760px" @close="$emit('close')">
    <div class="tf-grid">
      <div class="field-group full">
        <label for="tf-title">Tên công việc <span class="tf-req">*</span></label>
        <NInput id="tf-title" v-model:value="form.title" placeholder="Nhập tên công việc rõ ràng..." />
        <div v-if="errors.title" class="tf-err">{{ errors.title }}</div>
      </div>

      <div class="field-group">
        <label>Người chủ trì <span class="tf-req">*</span></label>
        <UserSelect v-model="form.assignee_id" placeholder="Chọn người chủ trì..." />
        <div v-if="errors.assignee_id" class="tf-err">{{ errors.assignee_id }}</div>
      </div>

      <div class="field-group">
        <label>Mức ưu tiên</label>
        <NSelect v-model:value="form.priority" :options="prioOpts" />
      </div>

      <div class="field-group">
        <label>Ngày bắt đầu</label>
        <NDatePicker v-model:formatted-value="form.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" />
      </div>

      <div class="field-group">
        <label>Hạn hoàn thành</label>
        <NDatePicker v-model:formatted-value="form.due_date" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" clearable style="width: 100%" />
      </div>

      <div v-if="!parentId" class="field-group">
        <label>Dự án</label>
        <NSelect
          v-model:value="form.project_id"
          :options="projectOpts"
          clearable
          filterable
          placeholder="Không thuộc dự án"
          @update:value="loadProjectFields"
        />
      </div>

      <div class="field-group">
        <label>Thời lượng định mức (giờ)</label>
        <NInputNumber v-model:value="form.estimated_hours" :min="0" :max="10000" clearable style="width: 100%" />
      </div>

      <div class="field-group">
        <label>Người phối hợp</label>
        <UserSelect v-model="form.collaborators" multiple placeholder="Chọn người phối hợp..." />
      </div>

      <div class="field-group">
        <label>Người theo dõi</label>
        <UserSelect v-model="form.followers" multiple placeholder="Chọn người theo dõi..." />
      </div>

      <div class="field-group full">
        <label>Nhãn</label>
        <NSelect v-model:value="form.labels" multiple :options="labelOpts" clearable placeholder="Gắn nhãn..." />
      </div>

      <div class="field-group full">
        <label>Sản phẩm đầu ra dự kiến</label>
        <NInput v-model:value="form.expected_output" placeholder="VD: Báo cáo thẩm định, biên bản nghiệm thu..." />
      </div>

      <div class="field-group full">
        <label>Nội dung / mô tả</label>
        <NInput v-model:value="form.description" type="textarea" :rows="3" placeholder="Mô tả chi tiết yêu cầu..." />
      </div>

      <div v-if="!isEdit" class="field-group full">
        <label>Các bước thực hiện (mỗi dòng một bước)</label>
        <NInput v-model:value="checklistText" type="textarea" :rows="3" placeholder="Bước 1&#10;Bước 2&#10;Bước 3" />
      </div>

      <div class="field-group full tf-checks">
        <NCheckbox v-model:checked="form.is_urgent">Khẩn cấp</NCheckbox>
        <NCheckbox v-model:checked="form.is_important">Quan trọng</NCheckbox>
        <NCheckbox v-model:checked="form.require_approval">Người giao duyệt kết quả trước khi hoàn thành</NCheckbox>
      </div>

      <div v-if="!isEdit" class="field-group full">
        <label>Tệp đính kèm</label>
        <div class="tf-files">
          <span v-for="f in uploadedFiles" :key="f.id" class="tf-chip">
            <AppIcon name="paperclip" :size="12" />
            <span>{{ f.original_name }}</span>
            <button type="button" class="tf-x" @click="uploadedFiles = uploadedFiles.filter((x) => x.id !== f.id)">
              <AppIcon name="x" :size="11" />
            </button>
          </span>
          <label class="tf-up">
            <AppIcon name="upload" :size="14" />
            <span>{{ uploading ? 'Đang tải...' : 'Tải tệp lên' }}</span>
            <input type="file" multiple hidden :disabled="uploading" @change="onPickFiles" />
          </label>
        </div>
      </div>

      <div v-if="visibleProjectFields.length" class="field-group full tf-cf">
        <h4>Thông tin bổ sung của dự án</h4>
        <div class="tf-cf-grid">
          <template v-for="cf in visibleProjectFields" :key="cf.id">
            <div v-if="cf.type === 'heading'" class="tf-cf-head">{{ cf.name }}</div>
            <div v-else class="field-group" style="margin-bottom: 0">
              <label>{{ cf.name }}<span v-if="cf.required" class="tf-req">*</span></label>
              <NInput v-if="cf.type === 'text' || cf.type === 'textarea'" v-model:value="cfValues[cf.id]" :type="cf.type === 'textarea' ? 'textarea' : 'text'" :placeholder="cf.help || ''" />
              <NInputNumber v-else-if="cf.type === 'int' || cf.type === 'decimal' || cf.type === 'money'" v-model:value="cfValues[cf.id]" style="width: 100%" />
              <NDatePicker v-else-if="cf.type === 'date'" v-model:formatted-value="cfValues[cf.id]" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" />
              <NDatePicker v-else-if="cf.type === 'datetime'" v-model:formatted-value="cfValues[cf.id]" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" clearable style="width: 100%" />
              <NSelect v-else-if="cf.type === 'select' || cf.type === 'multiselect'" v-model:value="cfValues[cf.id]" :multiple="cf.type === 'multiselect'" :options="(cf.options || []).map((o) => ({ value: o, label: o }))" clearable />
              <NCheckbox v-else-if="cf.type === 'checkbox'" v-model:checked="cfValues[cf.id]">Có</NCheckbox>
              <UserSelect v-else-if="cf.type === 'user'" v-model="cfValues[cf.id]" />
              <div v-else-if="cf.type === 'file'" class="tf-files">
                <span v-for="fid in (Array.isArray(cfValues[cf.id]) ? cfValues[cf.id] : [])" :key="fid" class="tf-chip">
                  <AppIcon name="paperclip" :size="12" /><span>{{ cfFileNames[fid] || `Tệp #${fid}` }}</span>
                  <button type="button" class="tf-x" @click="cfValues[cf.id] = cfValues[cf.id].filter((x) => x !== fid)"><AppIcon name="x" :size="11" /></button>
                </span>
                <label class="tf-up">
                  <AppIcon name="upload" :size="14" /><span>Tải tệp</span>
                  <input type="file" multiple hidden @change="(ev) => onPickCfFiles(cf.id, ev)" />
                </label>
              </div>
              <NInput v-else v-model:value="cfValues[cf.id]" />
              <div v-if="errors[`cf_${cf.id}`]" class="tf-err">{{ errors[`cf_${cf.id}`] }}</div>
            </div>
          </template>
        </div>
      </div>
    </div>

    <div v-if="submitErr" class="tf-err-banner">{{ submitErr }}</div>

    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="saving" @click="submit">{{ isEdit ? 'Lưu thay đổi' : 'Giao việc' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { showWarnings, TASK_PRIORITY } from './tasksShared';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  editTask: { type: Object, default: null },
  defaultProjectId: { type: [Number, String], default: null },
  parentId: { type: [Number, String], default: null },
  projects: { type: Array, default: () => [] },
  labels: { type: Array, default: () => [] }
});

const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();

const isEdit = computed(() => !!props.editTask?.id);
const modalTitle = computed(() => {
  if (isEdit.value) return `Sửa công việc ${props.editTask.code || ''}`;
  if (props.parentId) return 'Thêm việc con';
  return 'Giao công việc mới';
});

const prioOpts = Object.entries(TASK_PRIORITY).map(([value, m]) => ({ value, label: m.label }));
const projectOpts = computed(() => (props.projects || []).map((p) => ({ value: Number(p.id), label: p.name })));
const labelOpts = computed(() => (props.labels || []).map((l) => ({ value: Number(l.id), label: l.name })));

const form = reactive({
  title: '', assignee_id: null, priority: 'normal', start_date: null, due_date: null,
  project_id: null, estimated_hours: null, collaborators: [], followers: [], labels: [],
  expected_output: '', description: '', is_urgent: false, is_important: false, require_approval: true
});
const checklistText = ref('');
const uploadedFiles = ref([]);
const uploading = ref(false);
const projectFields = ref([]);
const cfValues = reactive({});
const cfFileNames = reactive({});
const errors = reactive({});
const submitErr = ref('');
const saving = ref(false);

async function loadProjectFields(pid) {
  projectFields.value = [];
  if (!pid) return;
  try {
    const res = await tasksApi.projectFields(pid);
    projectFields.value = Array.isArray(res) ? res : [];
  } catch { projectFields.value = []; }
}

const visibleProjectFields = computed(() => {
  const byId = new Map(projectFields.value.map((f) => [f.id, f]));
  const isVis = (f, depth = 0) => {
    if (!f.cond_field_id || depth > 20) return true;
    const parent = byId.get(f.cond_field_id);
    if (!parent) return true;
    if (!isVis(parent, depth + 1)) return false;
    const raw = cfValues[parent.id];
    const curVals = Array.isArray(raw)
      ? raw.map(String)
      : parent.type === 'checkbox'
        ? [raw ? '1' : '0']
        : raw !== null && raw !== undefined && raw !== ''
          ? [String(raw)]
          : [];
    return (f.cond_values || []).some((cv) => curVals.includes(String(cv)));
  };
  return projectFields.value.filter((f) => isVis(f));
});

async function onPickCfFiles(cfId, e) {
  const list = e.target.files;
  if (!list?.length) return;
  try {
    const res = await api.upload(list);
    if (Array.isArray(res)) {
      const prev = Array.isArray(cfValues[cfId]) ? cfValues[cfId] : [];
      for (const f of res) cfFileNames[f.id] = f.original_name;
      cfValues[cfId] = prev.concat(res.map((f) => f.id));
    }
  } catch (err) { toast.push(err.message || 'Lỗi tải tệp.', 'error'); }
  finally { e.target.value = ''; }
}

function init() {
  submitErr.value = '';
  for (const k of Object.keys(errors)) delete errors[k];
  for (const k of Object.keys(cfValues)) delete cfValues[k];
  uploadedFiles.value = [];
  checklistText.value = '';

  const t = props.editTask;
  if (t) {
    Object.assign(form, {
      title: t.title || '',
      assignee_id: t.assignee_id ? Number(t.assignee_id) : null,
      priority: t.priority || 'normal',
      start_date: t.start_date ? String(t.start_date).slice(0, 10) : null,
      due_date: t.due_date ? String(t.due_date).replace('T', ' ').slice(0, 16) : null,
      project_id: t.project_id ? Number(t.project_id) : null,
      estimated_hours: t.estimated_hours ?? null,
      collaborators: (t.collaborators || []).map((u) => Number(u.id || u)),
      followers: (t.followers || []).map((u) => Number(u.id || u)),
      labels: (t.label_ids || t.labels || []).map((l) => Number(l.id || l)),
      expected_output: t.expected_output || '',
      description: t.description || '',
      is_urgent: Boolean(t.is_urgent),
      is_important: Boolean(t.is_important),
      require_approval: t.require_approval !== 0
    });
    if (t.field_values) Object.assign(cfValues, t.field_values);
    for (const f of t.field_files || []) cfFileNames[f.id] = f.original_name;
    if (form.project_id) loadProjectFields(form.project_id);
  } else {
    Object.assign(form, {
      title: '', assignee_id: null, priority: 'normal', start_date: null, due_date: null,
      project_id: props.defaultProjectId ? Number(props.defaultProjectId) : null,
      estimated_hours: null, collaborators: [], followers: [], labels: [],
      expected_output: '', description: '', is_urgent: false, is_important: false, require_approval: true
    });
    if (form.project_id) loadProjectFields(form.project_id);
  }
}

async function onPickFiles(e) {
  const list = e.target.files;
  if (!list?.length) return;
  uploading.value = true;
  try {
    const res = await api.upload(list);
    if (Array.isArray(res)) uploadedFiles.value = uploadedFiles.value.concat(res);
  } catch (err) { toast.push(err.message || 'Lỗi tải tệp.', 'error'); }
  finally { uploading.value = false; e.target.value = ''; }
}

async function submit() {
  submitErr.value = '';
  for (const k of Object.keys(errors)) delete errors[k];
  if (!form.title.trim()) errors.title = 'Vui lòng nhập tên công việc.';
  if (!form.assignee_id) errors.assignee_id = 'Vui lòng chọn người chủ trì.';
  for (const cf of visibleProjectFields.value) {
    if (cf.type === 'heading' || !cf.required) continue;
    const val = cfValues[cf.id];
    const empty = val === undefined || val === null || val === '' || (Array.isArray(val) && !val.length);
    if (empty) errors[`cf_${cf.id}`] = `Vui lòng nhập ${cf.name}.`;
  }
  if (Object.keys(errors).length) return;

  const payload = {
    ...form,
    title: form.title.trim(),
    parent_id: props.parentId ? Number(props.parentId) : undefined,
    checklist: !isEdit.value ? checklistText.value.split('\n').map((s) => s.trim()).filter(Boolean) : undefined,
    file_ids: !isEdit.value ? uploadedFiles.value.map((f) => f.id) : undefined,
    fields: projectFields.value.length ? { ...cfValues } : undefined
  };

  saving.value = true;
  try {
    const res = isEdit.value
      ? await tasksApi.update(props.editTask.id, payload)
      : await tasksApi.create(payload);
    showWarnings(toast, res);
    toast.push(isEdit.value ? 'Đã cập nhật công việc.' : 'Đã giao công việc.', 'success');
    emit('saved', res?.id || props.editTask?.id);
  } catch (e) {
    submitErr.value = e.message || 'Không lưu được công việc.';
  } finally {
    saving.value = false;
  }
}

watch(() => props.open, (o) => { if (o) init(); });
</script>

<style scoped>
.tf-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 14px; max-height: 66vh; overflow-y: auto; padding-right: 4px; }
.tf-grid .full { grid-column: 1 / -1; }
.tf-req { color: var(--danger); }
.tf-err { color: var(--danger); font-size: 12px; margin-top: 2px; }
.tf-checks { display: flex; flex-wrap: wrap; gap: 12px 20px; }
.tf-files { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.tf-chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border-radius: var(--r-xs); border: 1px solid var(--border); background: var(--surface-2); font-size: 12px; }
.tf-x { border: none; background: transparent; color: var(--ink-faint); padding: 0; }
.tf-up { display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: var(--r-sm); border: 1px dashed var(--border-strong); font-size: 12.5px; cursor: pointer; }
.tf-cf { padding: 12px; border-radius: var(--r); border: 1px solid var(--border); background: var(--surface-2); }
.tf-cf h4 { margin: 0 0 10px; font-size: 13px; }
.tf-cf-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.tf-cf-head { grid-column: 1 / -1; font-size: 12.5px; font-weight: 700; color: var(--ink-soft); padding-top: 6px; border-bottom: 1px solid var(--border); }
.tf-err-banner { margin-top: 10px; padding: 9px 12px; border-radius: var(--r-sm); background: var(--danger-soft); color: var(--danger); font-size: 13px; }
@media (max-width: 768px) { .tf-grid, .tf-cf-grid { grid-template-columns: 1fr; } }
</style>
