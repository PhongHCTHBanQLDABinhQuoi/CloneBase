<template>
  <BaseModal :open="open" :title="template ? `Thiết kế quy trình: ${template.name}` : 'Tạo quy trình mới'" width="900px" @close="$emit('close')">
    <template v-if="d">
      <SubNav v-model="tab" :tabs="TABS" />

      <div v-show="tab === 'info'">
        <div class="field-row">
          <div class="field-group"><label>Tên quy trình *</label><NInput v-model:value="d.name" :maxlength="200" /></div>
          <div class="field-group"><label>Ký hiệu mã phiếu (tối đa 10 chữ, số)</label><NInput v-model:value="d.code" :maxlength="10" /></div>
        </div>
        <div class="field-group"><label>Mô tả</label><NInput v-model:value="d.description" type="textarea" :maxlength="4000" /></div>
        <div class="field-row">
          <div class="field-group"><label>Phòng phụ trách</label><DeptSelect v-model="d.department_id" /></div>
          <div class="field-group"><label>Màu</label><NColorPicker :value="d.color || null" :modes="['hex']" :show-alpha="false" :actions="['clear']" @update:value="d.color = $event" /></div>
        </div>
        <div class="field-group"><NCheckbox v-model:checked="d.counter_enabled">Đánh số phiếu tự động</NCheckbox></div>
        <template v-if="d.counter_enabled">
          <div class="field-row">
            <div class="field-group"><label>Mẫu số (phải có {counter}; {day} {month} {year} {yy})</label><NInput v-model:value="d.counter_pattern" /></div>
            <div class="field-group"><label>Đặt lại</label><NSelect v-model:value="d.counter_reset" :options="opts(meta.counterReset)" /></div>
          </div>
          <div class="field-group"><label>Số tiếp theo</label><NInputNumber v-model:value="d.counter_next" :min="1" clearable /></div>
        </template>
      </div>

      <div v-show="tab === 'steps'">
        <div class="we-split">
          <div class="we-list">
            <button v-for="(s, i) in d.steps" :key="s.step_key" type="button" :class="['we-item', { active: stepIdx === i }]" @click="stepIdx = i">{{ i + 1 }}. {{ s.name || '(chưa đặt tên)' }}</button>
            <BaseButton variant="secondary" size="sm" :disabled="d.steps.length >= 40" @click="addStep">Thêm bước</BaseButton>
          </div>
          <div v-if="curStep" class="we-body">
            <div class="we-tools">
              <BaseButton variant="ghost" size="sm" :disabled="stepIdx === 0" @click="move(d.steps, stepIdx, -1); stepIdx--">Lên</BaseButton>
              <BaseButton variant="ghost" size="sm" :disabled="stepIdx >= d.steps.length - 1" @click="move(d.steps, stepIdx, 1); stepIdx++">Xuống</BaseButton>
              <BaseButton variant="ghost" size="sm" :disabled="d.steps.length <= 1" @click="removeStep">Xóa bước</BaseButton>
            </div>
            <WfStepEditor :key="curStep.step_key" :step="curStep" :fields="d.fields" :later-steps="stepOptions.slice(stepIdx + 1)" :meta="meta" />
          </div>
        </div>
      </div>

      <div v-show="tab === 'fields'">
        <div class="we-split">
          <div class="we-list">
            <button v-for="(f, i) in d.fields" :key="i" type="button" :class="['we-item', { active: fieldIdx === i }]" @click="fieldIdx = i">
              {{ f.label || '(chưa đặt tên)' }}
              <span class="faint">{{ meta.fieldTypes?.[f.type] }}<template v-if="f.stage_key"> · B{{ stepNo(f.stage_key) }}</template></span>
            </button>
            <BaseButton variant="secondary" size="sm" :disabled="d.fields.length >= 250" @click="addField">Thêm trường</BaseButton>
          </div>
          <div v-if="curField" class="we-body">
            <div class="we-tools">
              <BaseButton variant="ghost" size="sm" :disabled="fieldIdx === 0" @click="move(d.fields, fieldIdx, -1); fieldIdx--">Lên</BaseButton>
              <BaseButton variant="ghost" size="sm" :disabled="fieldIdx >= d.fields.length - 1" @click="move(d.fields, fieldIdx, 1); fieldIdx++">Xuống</BaseButton>
              <BaseButton variant="ghost" size="sm" @click="d.fields.splice(fieldIdx, 1); fieldIdx = 0">Xóa trường</BaseButton>
            </div>
            <WfFieldEditor :field="curField" :steps="stepOptions" :meta="meta" />
          </div>
          <div v-else class="faint">Chưa có trường nào trong biểu mẫu.</div>
        </div>
      </div>

      <div v-show="tab === 'perms'">
        <div class="field-group"><label>Bước bắt đầu</label><NSelect v-model:value="d.start_step_key" :options="stepOptions" clearable placeholder="Bước đầu tiên" /></div>
        <div class="field-group"><label>Quản lý quy trình</label><UserSelect v-model="d.managers" multiple /></div>
        <div class="field-group"><label>Người theo dõi mặc định</label><UserSelect v-model="d.default_followers" multiple /></div>
        <div class="field-group"><label>Phòng được tạo phiếu (trống: mọi người)</label><DeptSelect v-model="d.create_depts" multiple /></div>
        <div class="field-group"><label>Phòng được xem mọi phiếu</label><DeptSelect v-model="d.view_depts" multiple /></div>
        <div class="field-group"><label>Lý do thất bại (mỗi dòng một, tối đa 30)</label><NInput v-model:value="d.failText" type="textarea" :autosize="{ minRows: 2, maxRows: 8 }" /></div>
        <div class="field-group"><label>Được chuyển tiếp sang quy trình</label><NSelect v-model:value="d.forwards" multiple filterable :options="forwardOptions" /></div>
        <div class="field-group"><NCheckbox v-model:checked="d.options.lock_general">Khóa thông tin chung sau bước đầu tiên</NCheckbox></div>
        <div class="field-row">
          <div class="field-group"><label>Sửa dữ liệu bước đã qua</label><NSelect v-model:value="d.options.prev_edit" :options="opts(meta.prevEdit)" /></div>
          <div class="field-group"><label>Kéo ngược phiếu</label><NSelect v-model:value="d.options.back_mode" :options="opts(meta.backModes)" /></div>
        </div>
        <div class="field-group"><label>Tự lưu trữ phiếu đã kết thúc sau (ngày, 0: không)</label><NInputNumber v-model:value="d.options.auto_archive_days" :min="0" :max="3650" /></div>
      </div>

      <div v-show="tab === 'mail'">
        <p class="faint">Cấu hình được lưu; máy chủ hiện chưa gửi thư ra ngoài. Biến: <span v-text="emailVarText" /></p>
        <div v-for="(r, i) in d.options.email_rules" :key="i" class="we-rule">
          <div class="field-row">
            <div class="field-group"><label>Sự kiện</label><NSelect v-model:value="r.event" :options="opts(meta.emailEvents)" /></div>
            <div class="field-group"><label>Bước (trống: mọi bước)</label><NSelect :value="r.step_key || null" :options="stepOptions" clearable @update:value="r.step_key = $event || ''" /></div>
          </div>
          <div class="field-group"><label>Người nhận</label><NSelect v-model:value="r.to" multiple :options="opts(meta.emailTo)" /></div>
          <div class="field-group"><label>Tiêu đề thư</label><NInput v-model:value="r.subject" :maxlength="200" /></div>
          <div class="field-group"><label>Nội dung</label><NInput v-model:value="r.body" type="textarea" :maxlength="4000" /></div>
          <NCheckbox v-model:checked="r.active">Đang dùng</NCheckbox>
          <BaseButton variant="ghost" size="sm" @click="d.options.email_rules.splice(i, 1)">Xóa mẫu thư</BaseButton>
        </div>
        <BaseButton variant="secondary" size="sm" @click="d.options.email_rules.push({ event: 'enter', step_key: '', to: ['assignee'], subject: '', body: '', active: true })">Thêm mẫu thư</BaseButton>
      </div>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton :loading="saving" @click="save">Lưu quy trình</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox, NColorPicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import SubNav from '@/components/ui/SubNav.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import WfStepEditor from './WfStepEditor.vue';
import WfFieldEditor from './WfFieldEditor.vue';
import { clone, genStepKey } from './wfUtils';

const props = defineProps({
  open: { type: Boolean, default: false },
  template: { type: Object, default: null },
  templates: { type: Array, default: () => [] },
  meta: { type: Object, default: () => ({}) }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const TABS = [
  { key: 'info', label: 'Thông tin' }, { key: 'steps', label: 'Các bước' }, { key: 'fields', label: 'Biểu mẫu' },
  { key: 'perms', label: 'Quyền & tùy chọn' }, { key: 'mail', label: 'Mẫu email' }
];
const tab = ref('info');
const d = ref(null);
const stepIdx = ref(0);
const fieldIdx = ref(0);
const saving = ref(false);

const opts = (o) => Object.entries(o || {}).map(([value, label]) => ({ value, label }));
const emailVarText = computed(() => (props.meta.emailVars || []).map((v) => `{{${v}}}`).join(' '));
const curStep = computed(() => d.value?.steps[stepIdx.value]);
const curField = computed(() => d.value?.fields[fieldIdx.value]);
const stepOptions = computed(() => (d.value?.steps || []).map((s, i) => ({ value: s.step_key, label: `${i + 1}. ${s.name || '(chưa đặt tên)'}` })));
const forwardOptions = computed(() => props.templates.filter((t) => t.id !== props.template?.id).map((t) => ({ value: t.id, label: t.name })));
const stepNo = (k) => d.value.steps.findIndex((s) => s.step_key === k) + 1;

function draftStep(s) {
  const config = clone(s.config || {});
  config.assign_rules ||= [];
  config.jumps ||= [];
  config.sla_rules ||= [];
  config.pool_users ||= [];
  config.pool_depts ||= [];
  return { ...clone(s), followers: s.followers || [], follower_depts: s.follower_depts || [], config, checklistText: (config.checklist || []).join('\n') };
}
function draftField(f) {
  return {
    ...clone(f), optionsText: (f.options || []).join('\n'), columns: clone(f.columns || []), help: f.help || '',
    secure: { users: f.secure?.users || [], steps: f.secure?.steps || [] }
  };
}
function addStep() {
  const key = genStepKey(d.value.steps.map((s) => s.step_key));
  d.value.steps.push(draftStep({ step_key: key, name: '', assignee_type: 'creator', description: '', duration_days: null, is_final: false }));
  stepIdx.value = d.value.steps.length - 1;
}
function removeStep() {
  const key = curStep.value.step_key;
  d.value.steps.splice(stepIdx.value, 1);
  stepIdx.value = 0;
  // Bỏ mọi tham chiếu tới bước đã xóa để máy chủ không từ chối.
  for (const f of d.value.fields) {
    if (f.stage_key === key) f.stage_key = '';
    f.secure.steps = f.secure.steps.filter((k) => k !== key);
  }
  for (const s of d.value.steps) s.config.jumps = s.config.jumps.filter((j) => j.to !== key);
  if (d.value.start_step_key === key) d.value.start_step_key = null;
}
function addField() {
  d.value.fields.push(draftField({ key: '', label: '', type: 'text', required: false, stage_key: '', io: '' }));
  fieldIdx.value = d.value.fields.length - 1;
}
function move(list, i, dir) {
  const [x] = list.splice(i, 1);
  list.splice(i + dir, 0, x);
}

watch(() => props.open, (v) => {
  if (!v) return;
  const t = props.template || {};
  tab.value = 'info';
  stepIdx.value = 0;
  fieldIdx.value = 0;
  const o = t.options || {};
  d.value = {
    name: t.name || '', code: t.code || '', description: t.description || '', department_id: t.department_id || null, color: t.color || null,
    counter_enabled: !!t.counter_enabled, counter_pattern: t.counter_pattern || props.meta.defaultCounterPattern || '{counter}/{day}-{month}-{year}',
    counter_reset: t.counter_reset || 'none', counter_next: t.counter_next || null,
    start_step_key: t.start_step_key || null, managers: clone(t.managers || []), default_followers: clone(t.default_followers || []),
    create_depts: clone(t.create_depts || []), view_depts: clone(t.view_depts || []), forwards: clone(t.forwards || []),
    failText: (t.fail_reasons || []).join('\n'),
    options: { lock_general: !!o.lock_general, prev_edit: o.prev_edit || 'locked', back_mode: o.back_mode || 'any', auto_archive_days: o.auto_archive_days || 0, email_rules: clone(o.email_rules || []) },
    steps: (t.steps || []).map(draftStep),
    fields: (t.fields || []).map(draftField)
  };
  if (!d.value.steps.length) addStep();
}, { immediate: true });

function outStep(s) {
  const { checklistText, ...rest } = s;
  return { ...rest, config: { ...s.config, checklist: checklistText.split('\n').map((x) => x.trim()).filter(Boolean) } };
}
function outField(f) {
  const { optionsText, secure, ...rest } = f;
  const out = { ...rest, io: f.stage_key ? f.io || 'output' : '' };
  if (['select', 'select_multi'].includes(f.type)) out.options = optionsText.split('\n').map((x) => x.trim()).filter(Boolean);
  if (secure.users.length || secure.steps.length) out.secure = secure;
  return out;
}

async function save() {
  const x = d.value;
  if (!x.name.trim()) { tab.value = 'info'; return toast.push('Nhập tên quy trình', 'warn'); }
  const body = {
    name: x.name.trim(), code: x.code.trim() || undefined, description: x.description, department_id: x.department_id, color: x.color || '',
    counter_enabled: x.counter_enabled, counter_pattern: x.counter_pattern, counter_reset: x.counter_reset,
    start_step_key: x.start_step_key, managers: x.managers, default_followers: x.default_followers, create_depts: x.create_depts,
    view_depts: x.view_depts, forwards: x.forwards, fail_reasons: x.failText.split('\n').map((s) => s.trim()).filter(Boolean),
    options: x.options, steps: x.steps.map(outStep), fields: x.fields.map(outField)
  };
  // Chỉ gửi "số tiếp theo" khi người dùng đổi, tránh ghi đè bộ đếm đang chạy.
  if (x.counter_next && x.counter_next !== props.template?.counter_next) body.counter_next = x.counter_next;
  saving.value = true;
  try {
    if (props.template) await workflowApi.updateTemplate(props.template.id, body);
    else await workflowApi.createTemplate(body);
    toast.push('Đã lưu quy trình', 'ok');
    emit('saved');
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.we-split { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 14px; margin-top: 12px; }
.we-list { display: flex; flex-direction: column; gap: 4px; max-height: 60vh; overflow-y: auto; }
.we-item { text-align: left; border: 1px solid var(--border); background: var(--surface); color: var(--ink); border-radius: var(--r-sm); padding: 6px 9px; cursor: pointer; font-size: 13px; }
.we-item span { display: block; font-size: 11.5px; }
.we-item.active { border-color: var(--accent); font-weight: 600; }
.we-body { max-height: 60vh; overflow-y: auto; padding-right: 6px; }
.we-tools { display: flex; gap: 4px; justify-content: flex-end; }
.we-rule { border: 1px solid var(--border); border-radius: var(--r-sm); padding: 8px; margin-bottom: 8px; }
@media (max-width: 700px) { .we-split { grid-template-columns: 1fr; } }
</style>
