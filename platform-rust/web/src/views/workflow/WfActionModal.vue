<template>
  <BaseModal :open="!!action" :title="TITLES[action] || ''" width="680px" @close="$emit('close')">
    <template v-if="job && action">
      <template v-if="action === 'forward'">
        <div v-if="job.perm?.manage && job.later_steps?.length > 1" class="field-group">
          <label>Chuyển đến bước</label>
          <NSelect v-model:value="form.to_step_id" :options="job.later_steps.map((s) => ({ value: s.id, label: `${s.step_no}. ${s.name}` }))" @update:value="onTargetStep" />
        </div>
        <p v-else>Chuyển sang bước <b>{{ job.next_step?.name }}</b></p>
        <div v-if="targetStepInfo && (targetStepInfo.duration_days || assignHowText(targetStepInfo.assign_how))" class="faint wam-hint">
          <span v-if="targetStepInfo.duration_days">Thời hạn: <b>{{ targetStepInfo.duration_days }} ngày làm việc</b>. </span>
          <span v-if="assignHowText(targetStepInfo.assign_how)">{{ assignHowText(targetStepInfo.assign_how) }}</span>
        </div>
      </template>

      <div v-if="missing.length" class="wam-missing">
        <b>Trường bắt buộc còn thiếu:</b>
        <div v-for="g in missing" :key="g.title">{{ g.title }}: {{ g.fields.map((f) => f.label).join(', ') }}</div>
      </div>

      <div v-if="action === 'back'" class="field-group">
        <label>Trả về bước</label>
        <NSelect v-model:value="form.to_step_id" :options="(job.prev_steps || []).map((s) => ({ value: s.id, label: `${s.step_no}. ${s.name} — ${dir.userName(s.default_assignee_id)}` }))" />
      </div>

      <div v-if="action === 'transfer'" class="field-group">
        <label>Quy trình đích *</label>
        <NSelect v-model:value="form.template_id" :options="(job.template?.forwards || []).map((t) => ({ value: t.id, label: t.name }))" />
      </div>
      <div v-if="action === 'transfer'" class="field-group"><label>Tiêu đề phiếu mới</label><NInput v-model:value="form.title" /></div>

      <WfDataFields v-if="dataFields.length" v-model="data" :fields="dataFields" :all-fields="job.fields" :hidden="job.hidden_fields" :files-meta="job.files_meta || {}" />

      <div v-if="['forward', 'reassign', 'reopen', 'transfer'].includes(action)" class="field-group">
        <label>{{ action === 'reassign' ? 'Người xử lý mới *' : 'Người xử lý (để trống: theo cấu hình)' }}</label>
        <UserSelect v-model="form.assignee_id" />
      </div>

      <p v-if="action === 'fail'" class="faint">Khác với “Hủy phiếu”: phiếu thất bại được thống kê theo lý do và có thể mở lại. Chọn “Khác” thì phải ghi chú cụ thể.</p>
      <div v-if="action === 'fail'" class="field-group">
        <label>Lý do thất bại *</label>
        <NSelect v-if="reasons.length" v-model:value="form.reason" :options="reasons.map((r) => ({ value: r, label: r }))" />
        <NInput v-else v-model:value="form.reason" :maxlength="300" />
      </div>
      <div v-if="action === 'cancel'" class="field-group"><label>Lý do hủy *</label><NInput v-model:value="form.reason" type="textarea" :maxlength="2000" /></div>

      <div v-if="action !== 'cancel'" class="field-group">
        <label>{{ action === 'back' ? 'Lý do trả về *' : 'Ghi chú' }}</label>
        <NInput v-model:value="form.note" type="textarea" :maxlength="4000" :autosize="{ minRows: 2, maxRows: 5 }" />
      </div>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton :variant="['cancel', 'fail'].includes(action) ? 'danger' : 'accent'" :loading="saving" @click="submit">Xác nhận</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import WfDataFields from './WfDataFields.vue';
import { clone, emptyOf, NO_INPUT, same } from './wfUtils';

const TITLES = {
  forward: 'Chuyển bước', complete: 'Hoàn thành phiếu', back: 'Trả về bước trước', reassign: 'Giao lại người xử lý',
  cancel: 'Hủy phiếu', fail: 'Đánh dấu thất bại', reopen: 'Mở lại phiếu', transfer: 'Chuyển tiếp sang quy trình khác'
};

const props = defineProps({
  action: { type: String, default: '' },
  job: { type: Object, default: null },
  /** Bước đích chọn sẵn (kéo thả Kanban) cho "Chuyển bước" / "Trả về". */
  presetStep: { type: Number, default: null }
});
const emit = defineEmits(['close', 'done']);
const dir = useDirectoryStore();
const toast = useToastStore();
const saving = ref(false);
const data = ref({});
const form = reactive({ to_step_id: null, assignee_id: null, template_id: null, title: '', reason: null, note: '' });
const serverMissing = ref(null);

const reasons = computed(() => {
  const list = props.job?.template?.fail_reasons || [];
  return list.length ? [...list, 'Khác'] : [];
});
const targetStepInfo = computed(() => {
  const j = props.job;
  if (!j || props.action !== 'forward') return null;
  // Bước kế lấy thẳng từ `next_step`; bước vượt (chỉ quản lý) lấy từ `later_steps`.
  if (!form.to_step_id || form.to_step_id === j.next_step?.id) return j.next_step || null;
  return (j.later_steps || []).find((s) => s.id === form.to_step_id) || null;
});
function assignHowText(how) {
  const map = {
    rule: 'Giao tự động theo quy tắc điều kiện.',
    random: 'Nếu để trống, hệ thống chọn ngẫu nhiên trong nhóm phụ trách.',
    least_busy: 'Nếu để trống, hệ thống giao người đang ít việc nhất trong nhóm.',
    owner_decides: 'Người phụ trách bước sẽ tự phân công.'
  };
  return map[how] || '';
}

const missing = computed(() => {
  if (serverMissing.value) return serverMissing.value;
  if (props.action === 'complete') return props.job?.missing_complete || [];
  if (props.action === 'forward' && form.to_step_id === props.job?.next_step?.id) return props.job?.missing_next || [];
  return [];
});

const dataFields = computed(() => {
  const j = props.job;
  if (!j || !['forward', 'complete'].includes(props.action)) return [];
  const hidden = new Set(j.hidden_fields || []);
  const cur = j.current_step?.step_key;
  const target = props.action === 'forward' ? (j.steps || []).find((s) => s.id === form.to_step_id)?.step_key : null;
  const wanted = new Set((props.action === 'complete' ? j.missing_complete : j.missing_next)?.flatMap((g) => g.fields.map((f) => f.key)) || []);
  return (j.fields || []).filter((f) => {
    if (hidden.has(f.key)) return false;
    if (!f.stage_key) return wanted.has(f.key);
    if (f.stage_key === cur) return true;
    return !!target && f.stage_key === target && f.io === 'input';
  });
});

/** Ngẫu nhiên / ít việc nhất: để trống cho máy chủ chọn lúc chuyển, không chốt người từ lúc xem. */
const prefill = (s) => (!s || ['random', 'least_busy'].includes(s.assign_how) ? null : s.default_assignee_id || null);
function onTargetStep(id) {
  serverMissing.value = null;
  form.assignee_id = prefill(props.job.later_steps.find((s) => s.id === id));
}

watch(() => props.action, (a) => {
  if (!a) return;
  const j = props.job;
  serverMissing.value = null;
  data.value = clone(j?.data || {});
  Object.assign(form, {
    to_step_id: a === 'forward' ? j?.next_step?.id || null : a === 'back' ? j?.prev_steps?.[0]?.id || null : null,
    assignee_id: a === 'forward' ? prefill(j?.next_step) : null,
    template_id: null, title: j?.title || '', reason: null, note: ''
  });
  if (props.presetStep) {
    form.to_step_id = props.presetStep;
    if (a === 'forward' && props.presetStep !== j?.next_step?.id) onTargetStep(props.presetStep);
  }
});

async function submit() {
  const a = props.action;
  const note = form.note.trim();
  const body = {};
  if (a === 'back') {
    if (!note) return toast.push('Nhập lý do trả về', 'warn');
    Object.assign(body, { to_step_id: form.to_step_id || undefined, note });
  } else if (a === 'cancel') {
    if (!form.reason?.trim()) return toast.push('Nhập lý do hủy', 'warn');
    body.reason = form.reason.trim();
  } else if (a === 'fail') {
    if (!form.reason?.trim()) return toast.push('Chọn lý do thất bại', 'warn');
    if (form.reason.trim() === 'Khác' && !note) return toast.push('Chọn “Khác” cần nhập ghi chú cụ thể.', 'warn');
    Object.assign(body, { reason: form.reason.trim(), note });
  } else {
    if (a === 'reassign' && !form.assignee_id) return toast.push('Chọn người xử lý mới', 'warn');
    if (a === 'transfer' && !form.template_id) return toast.push('Chọn quy trình đích', 'warn');
    body.note = note || undefined;
    if (form.assignee_id) body.assignee_id = form.assignee_id;
    if (a === 'forward') body.to_step_id = form.to_step_id || undefined;
    if (a === 'transfer') Object.assign(body, { template_id: form.template_id, title: form.title.trim() || undefined });
    if (a === 'forward' || a === 'complete') {
      const values = {};
      for (const f of dataFields.value) {
        if (NO_INPUT.includes(f.type)) continue;
        const v = data.value[f.key] ?? emptyOf(f);
        if (!same(v, props.job.data?.[f.key] ?? emptyOf(f))) values[f.key] = v;
      }
      if (Object.keys(values).length) body.data = values;
    }
  }
  saving.value = true;
  try {
    const res = await workflowApi.act(props.job.id, a, body);
    toast.push(a === 'transfer' ? `Đã tạo phiếu chuyển tiếp ${res.code || ''}` : 'Đã cập nhật phiếu', 'ok');
    emit('done', res);
  } catch (e) {
    serverMissing.value = e.data?.missing || null;
    toast.push(e.message, 'danger', 6000);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.wam-missing { border: 1px solid #b45309; border-radius: var(--r-sm); padding: 8px 12px; margin-bottom: 12px; font-size: 13px; }
.wam-hint { padding: 6px 10px; border-radius: var(--r-xs); background: var(--surface-2); margin-bottom: 10px; font-size: 12.5px; }
</style>
