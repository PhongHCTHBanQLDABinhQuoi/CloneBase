<template>
  <section>
    <div class="ws-head">
      <h4>Dữ liệu theo bước</h4>
      <span>
        <BaseButton size="sm" variant="ghost" @click="setAll(true)">Mở tất cả</BaseButton>
        <BaseButton size="sm" variant="ghost" @click="setAll(false)">Thu gọn</BaseButton>
      </span>
    </div>

    <div v-if="job.status === 'active' && job.template?.options?.lock_general && job.general_locked" class="faint ws-lock">
      Thông tin chung đã khóa sau bước đầu tiên (quản lý quy trình vẫn sửa được).
    </div>

    <div v-for="g in groups" :key="g.key" :class="['ws-group', `ws-${g.state}`]">
      <button type="button" class="ws-sum" :aria-expanded="!!open[g.key]" @click="open[g.key] = !open[g.key]">
        <AppIcon :name="open[g.key] ? 'chevronDown' : 'chevronRight'" :size="14" />
        <b>{{ g.title }}</b>
        <StatusChip v-if="g.state !== 'general'" :tone="STATES[g.state].tone">{{ STATES[g.state].label }}</StatusChip>
        <span v-if="g.total" class="faint">{{ g.filled }}/{{ g.total }} trường</span>
        <StatusChip v-if="g.missing" tone="danger">thiếu {{ g.missing }} bắt buộc</StatusChip>
      </button>

      <div v-if="open[g.key] && editing === g.key" class="ws-edit">
        <WfDataFields v-model="draft" :fields="editFields(g)" :all-fields="job.fields" :hidden="job.hidden_fields" :files-meta="job.files_meta || {}" />
        <div class="ws-actions">
          <BaseButton size="sm" :loading="saving" @click="save(g)">Lưu dữ liệu bước</BaseButton>
          <BaseButton size="sm" variant="ghost" @click="editing = ''">Bỏ qua</BaseButton>
        </div>
      </div>
      <div v-else-if="open[g.key] && canEdit(g)" class="ws-actions">
        <BaseButton size="sm" variant="secondary" @click="start(g)">Nhập / sửa tại chỗ</BaseButton>
      </div>

      <dl v-if="open[g.key] && editing !== g.key" class="ws-kv">
        <template v-for="f in g.fields" :key="f.key">
          <dt v-if="f.type === 'title'" class="ws-title">{{ f.label }}</dt>
          <template v-else>
            <dt>{{ f.label }}<span v-if="f.required" class="ws-req"> *</span> <span v-if="g.state !== 'general' && f.io === 'input'" class="ws-io">vào</span></dt>
            <dd v-if="hidden.has(f.key)" class="faint"><AppIcon name="lock" :size="12" /> Bảo mật — bạn không được xem</dd>
            <dd v-else-if="lacks(f, g)" class="ws-req">Chưa nhập</dd>
            <dd v-else><WfValue :field="f" :value="job.data?.[f.key]" :files-meta="job.files_meta || {}" /></dd>
          </template>
        </template>
      </dl>
    </div>
  </section>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import WfDataFields from './WfDataFields.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import WfValue from './WfValue.vue';
import { clone, emptyOf, isEmptyValue, NO_INPUT, same } from './wfUtils';

const props = defineProps({ job: { type: Object, required: true } });
const emit = defineEmits(['saved']);
const toast = useToastStore();
const editing = ref('');
const draft = ref({});
const saving = ref(false);

/** Theo cờ máy chủ: thông tin chung `edit`, bước hiện tại `edit_step`, bước đã qua `edit_prev`. */
function canEdit(g) {
  const perm = props.job.perm || {};
  if (props.job.status !== 'active' || !editFields(g).some((f) => !NO_INPUT.includes(f.type))) return false;
  if (g.state === 'general') return !!perm.edit;
  if (g.state === 'current') return !!perm.edit_step;
  if (g.state === 'past' && g.key !== 'orphan') return !!perm.edit_prev;
  return false;
}
const editFields = (g) => g.fields.filter((f) => !hidden.value.has(f.key));
function start(g) {
  draft.value = clone(props.job.data || {});
  editing.value = g.key;
}
async function save(g) {
  const values = {};
  for (const f of editFields(g)) {
    if (NO_INPUT.includes(f.type)) continue;
    const v = draft.value[f.key] ?? emptyOf(f);
    if (!same(v, props.job.data?.[f.key] ?? emptyOf(f))) values[f.key] = v;
  }
  if (!Object.keys(values).length) return (editing.value = '');
  saving.value = true;
  try {
    await workflowApi.updateJob(props.job.id, { data: values });
    editing.value = '';
    toast.push('Đã lưu dữ liệu bước', 'ok');
    emit('saved');
  } catch (e) {
    toast.push(e.message, 'danger', 5000);
  } finally {
    saving.value = false;
  }
}

const STATES = {
  current: { label: 'Bước hiện tại', tone: 'doing' },
  past: { label: 'Đã qua — chỉ đọc', tone: 'done' },
  future: { label: 'Chưa đến', tone: 'todo' },
  stopped: { label: 'Dừng tại bước này', tone: 'danger' },
  skipped: { label: 'Không đi qua', tone: 'todo' }
};

const hidden = computed(() => new Set(props.job.hidden_fields || []));
const open = reactive({});

function stateOf(step) {
  const j = props.job;
  const cur = j.current_step?.step_no || 0;
  if (step.step_no < cur) return 'past';
  if (step.step_no > cur) return j.status === 'active' ? 'future' : 'skipped';
  if (j.status === 'active') return 'current';
  return j.status === 'done' ? 'past' : 'stopped';
}

/** Trường bắt buộc còn trống ở phần đã tới lượt (bước chưa đến thì chưa tính là thiếu). */
function lacks(f, g) {
  return !!f.required && f.type !== 'title' && f.type !== 'formula' && !['future', 'skipped'].includes(g.state)
    && !hidden.value.has(f.key) && isEmptyValue(props.job.data?.[f.key]);
}

function build(key, title, state, fields) {
  const g = { key, title, state, fields };
  const real = fields.filter((f) => f.type !== 'title' && !hidden.value.has(f.key));
  g.total = real.length;
  g.filled = real.filter((f) => !isEmptyValue(props.job.data?.[f.key])).length;
  g.missing = real.filter((f) => lacks(f, g)).length;
  return g;
}

const groups = computed(() => {
  const fields = props.job.fields || [];
  const steps = props.job.steps || [];
  const keys = new Set(steps.map((s) => s.step_key));
  const out = [];
  const general = fields.filter((f) => !f.stage_key);
  if (general.length) out.push(build('general', 'Thông tin chung', 'general', general));
  for (const s of steps) {
    const own = fields.filter((f) => f.stage_key === s.step_key);
    if (own.length) out.push(build(s.step_key, `Bước ${s.step_no}: ${s.name}`, stateOf(s), own));
  }
  // Trường gắn vào bước đã bị xóa khỏi quy trình vẫn phải thấy được.
  const orphan = fields.filter((f) => f.stage_key && !keys.has(f.stage_key));
  if (orphan.length) out.push(build('orphan', 'Bước không còn trong quy trình', 'past', orphan));
  return out;
});

const setAll = (v) => { for (const g of groups.value) open[g.key] = v; };

// Mặc định mở phần chung, bước đang xử lý và phần đang thiếu; không đụng phần người dùng đã tự mở / đóng.
watch(groups, (list) => {
  for (const g of list) {
    if (open[g.key] === undefined) open[g.key] = ['general', 'current', 'stopped'].includes(g.state) || g.missing > 0;
  }
}, { immediate: true });
</script>

<style scoped>
section { margin: 18px 0; }
h4 { margin: 0; font-size: 13px; }
.ws-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
.ws-group { border: 1px solid var(--border); border-radius: var(--r-sm); margin-bottom: 8px; }
.ws-current { border-color: var(--accent); }
.ws-sum { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; width: 100%; padding: 8px 10px; border: 0; background: none; color: var(--ink); cursor: pointer; text-align: left; font-size: 13px; }
.ws-kv { display: grid; grid-template-columns: minmax(110px, 180px) 1fr; gap: 6px 14px; margin: 0; padding: 4px 12px 10px; font-size: 13.5px; }
.ws-kv dt { color: var(--ink-faint); }
.ws-kv dd { margin: 0; min-width: 0; word-break: break-word; }
.ws-edit { padding: 4px 12px 10px; }
.ws-actions { display: flex; gap: 8px; flex-wrap: wrap; padding: 4px 12px 8px; }
.ws-edit .ws-actions { padding-inline: 0; }
.ws-lock { margin-bottom: 8px; font-size: 12.5px; }
.ws-title { grid-column: 1 / -1; font-weight: 700; }
.ws-req { color: var(--danger); }
.ws-io { font-size: 11px; border: 1px solid var(--border); border-radius: var(--r-pill); padding: 0 6px; }
@media (max-width: 560px) { .ws-kv { grid-template-columns: 1fr; } }
</style>
