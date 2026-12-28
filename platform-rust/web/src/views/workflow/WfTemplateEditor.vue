<template>
  <BaseModal :open="open" :title="template?.id ? `Thiết kế quy trình: ${template.name}` : 'Tạo quy trình mới'" width="900px" @close="$emit('close')">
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
        <div class="we-fbar">
          <NInput v-model:value="fieldQ" size="small" clearable placeholder="Lọc trường theo tên..." style="width: 220px" />
          <BaseButton variant="ghost" size="sm" @click="setAllGroups(true)">Mở tất cả</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="setAllGroups(false)">Thu gọn</BaseButton>
          <BaseButton variant="secondary" size="sm" @click="addField('title')">+ Tiêu đề nhóm</BaseButton>
          <BaseButton variant="primary" size="sm" :disabled="d.fields.length >= 250" @click="addField('text')">+ Thêm trường</BaseButton>
        </div>
        <div class="we-split">
          <div class="we-list">
            <div v-for="grp in groupedFields" :key="grp.key" class="we-grp">
              <button type="button" class="we-grp-head" @click="openGroups[grp.key] = !isGroupOpen(grp.key)">
                <span>{{ isGroupOpen(grp.key) ? '▾' : '▸' }} <b>{{ grp.label }}</b></span>
                <span class="faint">{{ grp.items.length }} trường<template v-if="grp.reqCount"> · {{ grp.reqCount }} bb</template><template v-if="grp.inCount"> · {{ grp.inCount }} vào</template></span>
              </button>
              <template v-if="isGroupOpen(grp.key)">
                <button v-for="item in grp.items" :key="item.idx" type="button" :class="['we-item', { active: fieldIdx === item.idx }]" @click="fieldIdx = item.idx">
                  {{ item.f.label || '(chưa đặt tên)' }}
                  <span class="faint">{{ meta.fieldTypes?.[item.f.type] || item.f.type }}<template v-if="item.f.required"> · *</template></span>
                </button>
              </template>
            </div>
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
        <p v-if="meta.mailConfigured" class="faint">Thư gửi cho tài khoản nội bộ có địa chỉ thư, sau khi phiếu vào bước, hoàn thành, thất bại hoặc quá hạn. Biến: <span v-text="emailVarText" /></p>
        <p v-else class="faint" role="status">Hệ thống chưa cấu hình máy chủ thư nên các mẫu dưới đây được lưu nhưng chưa gửi. Biến: <span v-text="emailVarText" /></p>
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
        <div class="we-auto">
          <b>Tự động hóa</b>
          <p class="faint">Ghi kết quả vào bảng dữ liệu, giao việc hoặc báo tin khi phiếu của quy trình này đổi trạng thái.</p>
          <template v-if="props.template?.id">
            <RouterLink v-for="(label, ev) in AUTO_EVENTS" :key="ev" :to="{ path: '/automation', query: { newEvent: ev, template: props.template.id } }">{{ label }}</RouterLink>
          </template>
          <p v-else class="faint">Lưu quy trình trước rồi mới tạo được luật tự động.</p>
        </div>
        <BaseButton variant="secondary" size="sm" @click="d.options.email_rules.push({ event: 'enter', step_key: '', to: ['assignee'], subject: '', body: '', active: true })">Thêm mẫu thư</BaseButton>
      </div>
    </template>
    <template #footer>
      <BaseButton variant="secondary" @click="previewOpen = true">Xem trước biểu mẫu</BaseButton>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton :loading="saving" @click="save">Lưu quy trình</BaseButton>
    </template>
  </BaseModal>

  <BaseModal :open="previewOpen" title="Xem trước biểu mẫu tạo phiếu" width="680px" @close="previewOpen = false">
    <div v-if="previewFields.length">
      <WfDataFields v-model="previewData" :fields="previewFields" />
    </div>
    <p v-else class="faint">Chưa có trường chung hoặc trường đầu vào ở bước bắt đầu.</p>
    <template #footer><BaseButton variant="ghost" @click="previewOpen = false">Đóng</BaseButton></template>
  </BaseModal>
</template>

<script setup>
import { RouterLink } from 'vue-router';
import { computed, reactive, ref, watch } from 'vue';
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
import WfDataFields from './WfDataFields.vue';
import { formulaError } from './wfFormula';
import { clone, genStepKey } from './wfUtils';

const AUTO_EVENTS = { 'workflow.created': 'Khi tạo phiếu', 'workflow.stage': 'Khi chuyển bước', 'workflow.done': 'Khi hoàn thành', 'workflow.failed': 'Khi thất bại' };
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
const fieldQ = ref('');
const openGroups = reactive({});
const previewOpen = ref(false);
const previewData = ref({});
const isGroupOpen = (k) => openGroups[k] !== false;
function setAllGroups(val) { for (const g of groupedFields.value) openGroups[g.key] = val; }
const groupedFields = computed(() => {
  const k = fieldQ.value.trim().toLowerCase();
  const list = (d.value?.fields || []).map((f, idx) => ({ f, idx })).filter(({ f }) => !k || `${f.label || ''} ${f.key || ''}`.toLowerCase().includes(k));
  const groups = [{ key: '__general', label: 'Thông tin chung', items: [] }, ...(d.value?.steps || []).map((s, i) => ({ key: s.step_key, label: `Bước ${i + 1}: ${s.name || '(chưa đặt tên)'}`, items: [] }))];
  const map = new Map(groups.map((g) => [g.key, g]));
  for (const item of list) {
    const g = map.get(item.f.stage_key || '__general') || groups[0];
    g.items.push(item);
  }
  return groups.filter((g) => g.items.length || !k).map((g) => ({
    ...g,
    reqCount: g.items.filter((x) => x.f.required).length,
    inCount: g.items.filter((x) => x.f.stage_key && x.f.io === 'input').length
  }));
});
const previewFields = computed(() => {
  if (!d.value) return [];
  const startKey = d.value.start_step_key || d.value.steps?.[0]?.step_key;
  return (d.value.fields || []).filter((f) => !f.stage_key || (f.stage_key === startKey && f.io === 'input')).map(outField);
});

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
function addField(type = 'text') {
  // Tiêu đề nhóm không mang dữ liệu nhưng máy chủ vẫn đòi mã riêng.
  const key = type === 'title' ? `nhom_${genStepKey(d.value.fields.map((f) => String(f.key).replace('nhom_', '')))}` : '';
  d.value.fields.push(draftField({ key, label: '', type, required: false, stage_key: '', io: '' }));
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

function validateTemplate(x) {
  if (!x.name.trim()) { tab.value = 'info'; return 'Nhập tên quy trình.'; }
  for (let i = 0; i < x.steps.length; i++) {
    const s = x.steps[i];
    if (!s.name?.trim()) { tab.value = 'steps'; stepIdx.value = i; return `Bước ${i + 1} chưa có tên.`; }
    if (s.assignee_type === 'user' && !s.assignee_user_id) { tab.value = 'steps'; stepIdx.value = i; return `Bước “${s.name}” chưa chọn người phụ trách.`; }
    if (s.assignee_type === 'role' && !s.assignee_role) { tab.value = 'steps'; stepIdx.value = i; return `Bước “${s.name}” chưa chọn vai trò phụ trách.`; }
    if (s.assignee_type === 'department' && !s.assignee_dept_id) { tab.value = 'steps'; stepIdx.value = i; return `Bước “${s.name}” chưa chọn phòng phụ trách.`; }
  }
  const badCond = (cond) => (cond?.groups || []).some((g) => (g.items || []).some((it) => {
    const noValue = it.value === null || it.value === undefined || String(it.value).trim() === '';
    if (it.kind === 'tag') return noValue;
    if (it.kind === 'expr') return !!formulaError(it.expr) || noValue;
    return !it.field || noValue;
  }));
  for (let i = 0; i < x.steps.length; i++) {
    const { config: c, name } = x.steps[i];
    const rules = [...c.assign_rules, ...c.jumps, ...c.sla_rules];
    if (rules.some((r) => badCond(r.cond))) { tab.value = 'steps'; stepIdx.value = i; return `Bước “${name}” có điều kiện thiếu trường, giá trị hoặc công thức sai.`; }
    for (const r of c.assign_rules) {
      if ((r.assignee_type === 'user' && !r.assignee_user_id) || (r.assignee_type === 'role' && !r.assignee_role) || (r.assignee_type === 'department' && !r.assignee_dept_id)) {
        tab.value = 'steps'; stepIdx.value = i; return `Bước “${name}” có quy tắc giao người chưa chọn người, vai trò hoặc phòng.`;
      }
    }
  }
  const seenKeys = new Set();
  for (let i = 0; i < x.fields.length; i++) {
    const f = x.fields[i];
    if (!f.label?.trim()) { tab.value = 'fields'; fieldIdx.value = i; return `Trường thứ ${i + 1} chưa có tên.`; }
    if (f.type !== 'title') {
      if (!f.key || !/^[a-z][a-z0-9_]{0,39}$/.test(f.key)) { tab.value = 'fields'; fieldIdx.value = i; return `Mã trường “${f.label}” không hợp lệ (chữ thường, số, gạch dưới, bắt đầu bằng chữ).`; }
      if (seenKeys.has(f.key)) { tab.value = 'fields'; fieldIdx.value = i; return `Mã trường “${f.key}” bị trùng.`; }
      seenKeys.add(f.key);
    }
    if (['select', 'select_multi'].includes(f.type) && !String(f.optionsText || '').split('\n').map((s) => s.trim()).filter(Boolean).length) {
      tab.value = 'fields'; fieldIdx.value = i; return `Trường “${f.label}” chưa có lựa chọn nào.`;
    }
    if (f.type === 'table' && !(f.columns || []).length) {
      tab.value = 'fields'; fieldIdx.value = i; return `Bảng “${f.label}” chưa có cột nào.`;
    }
    if (f.type === 'formula') {
      const bad = formulaError(f.formula);
      if (bad) { tab.value = 'fields'; fieldIdx.value = i; return `Trường công thức “${f.label}”: ${bad}.`; }
    }
    if (f.type === 'table' && f.columns.some((c) => !c.label?.trim())) {
      tab.value = 'fields'; fieldIdx.value = i; return `Bảng “${f.label}” có cột chưa đặt tên.`;
    }
  }
  return '';
}

async function save() {
  const x = d.value;
  const err = validateTemplate(x);
  if (err) return toast.push(err, 'warn', 5000);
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
    if (props.template?.id) await workflowApi.updateTemplate(props.template.id, body);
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
.we-split { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 14px; margin-top: 10px; }
.we-fbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 10px; }
.we-grp { display: flex; flex-direction: column; gap: 3px; margin-bottom: 6px; }
.we-grp-head { display: flex; flex-direction: column; align-items: flex-start; border: none; background: var(--surface-2); border-radius: var(--r-xs); padding: 5px 8px; font-size: 12px; cursor: pointer; text-align: left; }
.we-list { display: flex; flex-direction: column; gap: 4px; max-height: 60vh; overflow-y: auto; }
.we-item { text-align: left; border: 1px solid var(--border); background: var(--surface); color: var(--ink); border-radius: var(--r-sm); padding: 6px 9px; cursor: pointer; font-size: 13px; }
.we-item span { display: block; font-size: 11.5px; }
.we-item.active { border-color: var(--accent); font-weight: 600; }
.we-body { max-height: 60vh; overflow-y: auto; padding-right: 6px; }
.we-tools { display: flex; gap: 4px; justify-content: flex-end; }
.we-rule { border: 1px solid var(--border); border-radius: var(--r-sm); padding: 8px; margin-bottom: 8px; }
@media (max-width: 700px) { .we-split { grid-template-columns: 1fr; } }
.we-auto { margin: 14px 0; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-sm); display: flex; flex-wrap: wrap; gap: 6px 14px; }
.we-auto b, .we-auto p { flex-basis: 100%; margin: 0; }
</style>
