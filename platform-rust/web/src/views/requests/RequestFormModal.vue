<template>
  <BaseModal :open="open" :title="modalTitle" width="1020px" @close="$emit('close')">
    <div v-if="returnedNote" class="rf-warn">
      <AppIcon name="alertTriangle" :size="16" />
      <div>
        <b>Yêu cầu bổ sung:</b> {{ returnedNote }}
      </div>
    </div>

    <div class="rf-layout">
      <div class="rf-main">
        <p v-if="requestType?.description" class="rf-desc">{{ requestType.description }}</p>

        <div class="rf-top-row">
          <div class="field-group" style="flex: 1; margin-bottom: 0">
            <label for="rf-title">Tiêu đề đề xuất <span class="rf-req">*</span></label>
            <NInput id="rf-title" v-model:value="title" maxlength="500" placeholder="Nhập tiêu đề đề xuất..." />
            <div v-if="fieldErrors.title" class="rf-err">{{ fieldErrors.title }}</div>
          </div>
          <div class="rf-urgent">
            <NCheckbox v-model:checked="urgent">Đề xuất khẩn</NCheckbox>
          </div>
        </div>

        <div class="rf-section">
          <DynamicFormFields
            :fields="requestType?.fields || []"
            v-model="formData"
            :errors="fieldErrors"
            :files-meta="filesMeta"
            @files-meta="mergeFilesMeta"
          />
        </div>

        <!-- Flexible approver choices -->
        <div v-if="flexibleSteps.length" class="rf-section rf-card">
          <h4>Chọn người duyệt cho các bước tự chọn</h4>
          <div v-for="step in flexibleSteps" :key="step.key" class="field-group">
            <label>
              {{ step.name }}
              <span v-if="step.required !== false" class="rf-req">*</span>
              <span class="faint"> ({{ MODE_LABELS[step.mode] || step.mode || 'tuần tự' }})</span>
            </label>
            <UserSelect
              v-model="approverChoices[step.key]"
              :multiple="(step.max || 1) > 1"
              :only-ids="step.candidates_all === false && Array.isArray(step.candidates) ? step.candidates : null"
              :exclude-ids="[auth.user?.id]"
              placeholder="Chọn người duyệt..."
            />
          </div>
        </div>

        <!-- SLA overrides when allowed -->
        <div v-if="requestType?.sla_editable && (requestType?.steps || []).length" class="rf-section rf-card">
          <h4>Đặt lại SLA (giờ làm việc) từng bước</h4>
          <div class="rf-sla-grid">
            <div v-for="step in requestType.steps" :key="step.key" class="field-group" style="margin-bottom: 0">
              <label>{{ step.name }}</label>
              <NInputNumber
                v-model:value="slaOverrides[step.key]"
                :min="0"
                :max="2000"
                clearable
                :placeholder="`Mặc định: ${step.sla_hours || 0}h`"
              />
            </div>
          </div>
        </div>

        <!-- Followers & attachments -->
        <div class="rf-section rf-card">
          <div class="field-group">
            <label>Người theo dõi</label>
            <UserSelect v-model="followers" multiple placeholder="Chọn người theo dõi đề xuất..." />
          </div>
          <div class="field-group" style="margin-bottom: 0">
            <label>
              {{ requestType?.attach_label || 'Tài liệu đính kèm' }}
              <span v-if="requestType?.attach_required" class="rf-req">*</span>
            </label>
            <div class="rf-files">
              <div v-for="fid in fileIds" :key="fid" class="rf-file-chip">
                <AppIcon name="paperclip" :size="13" />
                <span>{{ filesMeta[fid]?.original_name || `Tệp #${fid}` }}</span>
                <button type="button" class="rf-x" aria-label="Bỏ tệp" @click="removeFile(fid)">
                  <AppIcon name="x" :size="11" />
                </button>
              </div>
              <label class="rf-upload-btn">
                <AppIcon name="upload" :size="14" />
                <span>{{ uploading ? 'Đang tải...' : 'Tải tệp lên' }}</span>
                <input type="file" multiple hidden :disabled="uploading" @change="onPickFiles" />
              </label>
            </div>
            <div v-if="fieldErrors.files" class="rf-err">{{ fieldErrors.files }}</div>
          </div>
        </div>
      </div>

      <!-- Live flow preview -->
      <aside class="rf-preview">
        <div class="rf-prev-head">
          <AppIcon name="workflow" :size="15" />
          <b>Luồng phê duyệt dự kiến</b>
        </div>
        <div v-if="previewLoading" class="faint">Đang tính luồng duyệt...</div>
        <div v-else-if="!previewSteps.length" class="faint">Không có bước duyệt — đề xuất sẽ được duyệt tự động khi gửi.</div>
        <ol v-else class="rf-prev-list">
          <li
            v-for="(s, idx) in previewSteps"
            :key="s.key || idx"
            :class="['rf-prev-step', { skipped: s.cond_skipped || s.status === 'skipped', missing: s.missing }]"
          >
            <div class="rf-prev-title">
              <span class="rf-num">{{ idx + 1 }}</span>
              <b>{{ s.name }}</b>
            </div>
            <div class="rf-prev-meta">
              <span v-if="s.cond_skipped || s.status === 'skipped'">Bỏ qua: {{ s.skip_reason || 'Không thỏa điều kiện' }}</span>
              <span v-else-if="s.missing" class="rf-missing">Thiếu người duyệt: {{ s.note || 'Cần chọn người duyệt' }}</span>
              <span v-else>{{ (s.approver_names || []).join(', ') || 'Chưa xác định' }}</span>
            </div>
            <div v-if="s.mode && !s.cond_skipped" class="faint">{{ MODE_LABELS[s.mode] || s.mode }}<template v-if="s.sla_hours"> · SLA {{ fmtHours(s.sla_hours) }}</template></div>
            <div v-if="s.condition_text" class="faint">ĐK: {{ s.condition_text }}</div>
          </li>
        </ol>
      </aside>
    </div>

    <div v-if="submitError" class="rf-err-banner" role="alert">{{ submitError }}</div>

    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="secondary" :loading="saving && saveMode === 'draft'" :disabled="saving" @click="submitForm(false)">
        Lưu nháp
      </BaseButton>
      <BaseButton variant="primary" :loading="saving && saveMode === 'submit'" :disabled="saving || hasMissingApprover" @click="confirmSubmitOpen = true">
        <AppIcon name="send" :size="14" />
        <span>{{ isReturned ? 'Gửi lại duyệt' : 'Gửi duyệt' }}</span>
      </BaseButton>
    </template>
  </BaseModal>

  <ConfirmModal
    :open="confirmSubmitOpen"
    :title="isReturned ? 'Gửi lại đề xuất duyệt?' : 'Gửi đề xuất duyệt?'"
    message="Sau khi gửi, đề xuất sẽ được chuyển tới người duyệt theo luồng đã cấu hình."
    :ok-text="isReturned ? 'Gửi lại' : 'Gửi duyệt'"
    :loading="saving && saveMode === 'submit'"
    @close="confirmSubmitOpen = false"
    @confirm="() => { confirmSubmitOpen = false; submitForm(true); }"
  />
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber } from 'naive-ui';
import { api } from '@/api/client';
import { requestsApi } from '@/api/requests';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtHours, MODE_LABELS } from './requestsShared';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DynamicFormFields from './DynamicFormFields.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  requestType: { type: Object, default: null },
  editRequest: { type: Object, default: null }, // existing request when editing
  cloneFrom: { type: Object, default: null } // source request when cloning
});

const emit = defineEmits(['close', 'saved']);
const auth = useAuthStore();
const toast = useToastStore();

const title = ref('');
const urgent = ref(false);
const formData = ref({});
const approverChoices = reactive({});
const slaOverrides = reactive({});
const followers = ref([]);
const fileIds = ref([]);
const filesMeta = reactive({});
const fieldErrors = reactive({});
const submitError = ref('');
const uploading = ref(false);
const saving = ref(false);
const saveMode = ref('draft');
const confirmSubmitOpen = ref(false);

const previewSteps = ref([]);
const previewLoading = ref(false);
let previewTimer = null;

const isEdit = computed(() => !!props.editRequest?.id);
const isReturned = computed(() => props.editRequest?.status === 'returned');
const returnedNote = computed(() => (isReturned.value ? props.editRequest?.decided_note || '' : ''));
const modalTitle = computed(() => {
  if (isEdit.value) return `Sửa đề xuất: ${props.editRequest.code || ''}`;
  if (props.cloneFrom) return `Tạo đề xuất tương tự (${props.requestType?.name || ''})`;
  return `Tạo đề xuất: ${props.requestType?.name || ''}`;
});

const skippedKeys = computed(() => new Set(previewSteps.value.filter((s) => s.cond_skipped || s.status === 'skipped').map((s) => s.key)));
const flexibleSteps = computed(() =>
  (props.requestType?.steps || []).filter((s) => s.approver_type === 'flexible' && !skippedKeys.value.has(s.key))
);
const hasMissingApprover = computed(() => previewSteps.value.some((s) => s.missing && !s.cond_skipped));

function resetReactive(obj) {
  for (const k of Object.keys(obj)) delete obj[k];
}

function initForm() {
  resetReactive(approverChoices);
  resetReactive(slaOverrides);
  resetReactive(fieldErrors);
  resetReactive(filesMeta);
  submitError.value = '';
  previewSteps.value = [];

  const rt = props.requestType;
  const src = props.editRequest || props.cloneFrom;
  if (src) {
    title.value = props.cloneFrom ? `${src.title || rt?.name || ''}` : (src.title || '');
    urgent.value = Boolean(src.urgent);
    const cleaned = { ...(src.data || {}) };
    if (props.cloneFrom) {
      for (const f of rt?.fields || []) {
        if (f.approver_step || f.type === 'files' || f.type === 'formula') delete cleaned[f.key];
      }
    }
    formData.value = cleaned;
    followers.value = Array.isArray(src.followers) ? src.followers.map((u) => (typeof u === 'object' ? u.id : u)) : [];
    fileIds.value = props.cloneFrom ? [] : (Array.isArray(src.file_ids) ? [...src.file_ids] : []);
    if (src.files_meta) Object.assign(filesMeta, src.files_meta);
    if (src.approver_choices && typeof src.approver_choices === 'object') {
      Object.assign(approverChoices, src.approver_choices);
    }
  } else {
    const meName = auth.user?.full_name || auth.user?.username || '';
    title.value = rt?.name ? `${rt.name} – ${meName}` : '';
    urgent.value = false;
    formData.value = {};
    followers.value = Array.isArray(rt?.default_followers) ? [...rt.default_followers] : [];
    fileIds.value = [];
  }
  schedulePreview();
}

function mergeFilesMeta(patch) {
  Object.assign(filesMeta, patch);
}

async function onPickFiles(e) {
  const list = e.target.files;
  if (!list?.length) return;
  uploading.value = true;
  try {
    const uploaded = await api.upload(list);
    for (const f of uploaded || []) {
      filesMeta[f.id] = f;
      fileIds.value.push(f.id);
    }
  } catch (err) {
    toast.push(err.message || 'Không tải lên được tệp.', 'error');
  } finally {
    uploading.value = false;
    e.target.value = '';
  }
}

function removeFile(fid) {
  fileIds.value = fileIds.value.filter((x) => x !== fid);
}

function normalizeApproverChoices() {
  const out = {};
  for (const [k, v] of Object.entries(approverChoices)) {
    if (Array.isArray(v)) out[k] = v.map(Number).filter(Boolean);
    else if (v) out[k] = [Number(v)];
  }
  return out;
}

function stripFormulaData() {
  const formulaKeys = new Set((props.requestType?.fields || []).filter((f) => f.type === 'formula').map((f) => f.key));
  const out = {};
  for (const [k, v] of Object.entries(formData.value || {})) {
    if (!formulaKeys.has(k)) out[k] = v;
  }
  return out;
}

function schedulePreview() {
  clearTimeout(previewTimer);
  if (!props.open || !props.requestType?.id) return;
  previewTimer = setTimeout(async () => {
    previewLoading.value = true;
    try {
      const res = await requestsApi.flowPreview({
        type_id: props.requestType.id,
        request_id: props.editRequest?.id || undefined,
        data: stripFormulaData(),
        approver_choices: normalizeApproverChoices(),
        sla_overrides: slaOverrides
      });
      previewSteps.value = Array.isArray(res) ? res : (res?.steps || []);
    } catch {
      // keep existing preview
    } finally {
      previewLoading.value = false;
    }
  }, 400);
}

function validate(doSubmit) {
  resetReactive(fieldErrors);
  if (!title.value.trim()) fieldErrors.title = 'Vui lòng nhập tiêu đề đề xuất.';
  if (doSubmit) {
    for (const f of props.requestType?.fields || []) {
      if (f.approver_step || f.type === 'title' || f.type === 'formula') continue;
      const v = formData.value?.[f.key];
      const empty = v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
      if (f.required && empty) fieldErrors[f.key] = `Bắt buộc nhập “${f.label}”.`;
    }
    if (props.requestType?.attach_required && !fileIds.value.length) {
      fieldErrors.files = 'Loại đề xuất này bắt buộc đính kèm tệp khi gửi.';
    }
  }
  return Object.keys(fieldErrors).length === 0;
}

async function submitForm(doSubmit) {
  submitError.value = '';
  if (!validate(doSubmit)) return;
  saving.value = true;
  saveMode.value = doSubmit ? 'submit' : 'draft';
  const payload = {
    type_id: props.requestType.id,
    title: title.value.trim(),
    urgent: urgent.value,
    data: stripFormulaData(),
    approver_choices: normalizeApproverChoices(),
    sla_overrides: slaOverrides,
    followers: followers.value,
    file_ids: fileIds.value,
    submit: doSubmit
  };
  try {
    let res;
    if (isEdit.value) {
      res = await requestsApi.update(props.editRequest.id, payload);
      if (doSubmit) {
        res = await requestsApi.submit(props.editRequest.id);
      }
    } else {
      res = await requestsApi.create(payload);
    }
    if (doSubmit) {
      const auto = res?.status === 'approved';
      toast.push(
        auto
          ? `Đã gửi và tự động duyệt (${res.code || ''}).`
          : `Đã gửi đề xuất ${res?.code || ''} ${res?.counter_label ? `(${res.counter_label})` : ''}.`,
        'success',
        4500
      );
    } else {
      toast.push('Đã lưu nháp đề xuất.', 'success');
    }
    emit('saved', res?.id || props.editRequest?.id);
  } catch (err) {
    submitError.value = err.message || 'Không lưu được đề xuất.';
  } finally {
    saving.value = false;
  }
}

watch(() => [props.open, props.requestType?.id, props.editRequest?.id], ([isOpen]) => {
  if (isOpen && props.requestType) initForm();
});
watch([formData, approverChoices, slaOverrides], schedulePreview, { deep: true });
</script>

<style scoped>
.rf-warn {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 14px;
  border-radius: var(--r-sm);
  background: var(--warn-soft);
  border: 1px solid var(--warn-border);
  color: var(--warn);
  font-size: 13px;
  margin-bottom: 14px;
}
.rf-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 270px;
  gap: 20px;
  max-height: 68vh;
  overflow-y: auto;
  padding-right: 4px;
}
.rf-main { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.rf-desc { margin: 0; font-size: 13px; color: var(--ink-soft); }
.rf-top-row { display: flex; align-items: flex-end; gap: 14px; flex-wrap: wrap; }
.rf-urgent { padding-bottom: 6px; }
.rf-section { padding-top: 12px; border-top: 1px solid var(--border); }
.rf-card { background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--r); padding: 12px 14px; }
.rf-card h4 { margin: 0 0 10px; font-size: 13px; font-weight: 700; }
.rf-sla-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.rf-req { color: var(--danger); }
.rf-err { color: var(--danger); font-size: 12px; margin-top: 3px; }
.rf-err-banner {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--danger-soft);
  border: 1px solid var(--danger-border);
  color: var(--danger);
  font-size: 13px;
}
.rf-files { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.rf-file-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: var(--r-xs);
  border: 1px solid var(--border);
  background: var(--surface);
  font-size: 12px;
}
.rf-x { border: none; background: transparent; color: var(--ink-faint); padding: 0; }
.rf-upload-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: var(--r-sm);
  border: 1px dashed var(--border-strong);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.rf-preview {
  border-left: 1px solid var(--border);
  padding-left: 16px;
}
.rf-prev-head { display: flex; align-items: center; gap: 6px; font-size: 13px; margin-bottom: 10px; }
.rf-prev-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.rf-prev-step {
  padding: 8px 10px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
  font-size: 12.5px;
}
.rf-prev-step.skipped { opacity: 0.6; text-decoration: line-through; }
.rf-prev-step.missing { border-color: var(--danger-border); background: var(--danger-soft); }
.rf-prev-title { display: flex; align-items: center; gap: 6px; }
.rf-num {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--accent);
  color: #fff;
  font-size: 10.5px;
  font-weight: 700;
  display: grid;
  place-items: center;
}
.rf-prev-meta { margin-top: 3px; color: var(--ink-soft); }
.rf-missing { color: var(--danger); font-weight: 600; }
@media (max-width: 820px) {
  .rf-layout { grid-template-columns: 1fr; }
  .rf-preview { border-left: none; border-top: 1px solid var(--border); padding-left: 0; padding-top: 14px; }
}
</style>
