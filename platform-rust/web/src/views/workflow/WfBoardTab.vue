<template>
  <div class="wk-bar">
    <NSelect :value="templateId" :options="templates.map((t) => ({ value: t.id, label: t.name }))" filterable placeholder="Chọn quy trình" style="width: 320px; max-width: 100%" @update:value="choose" />
    <span class="faint">Kéo thẻ sang cột sau để chuyển bước, về cột trước để trả về, vào Hoàn thành hoặc Thất bại để kết thúc. Bấm thẻ để mở phiếu.</span>
  </div>
  <div v-if="truncated" class="faint">Chỉ hiện 1000 phiếu đang xử lý đầu tiên.</div>

  <StateView :state="state" icon="workflow" title="" :message="state === 'error' ? error : 'Chọn một quy trình để xem bảng theo bước.'" @retry="load">
    <div class="wk-board">
      <div
        v-for="c in columns"
        :key="c.key"
        :class="['wk-col', { allowed: allowed.has(c.key), over: overKey === c.key }]"
        @dragover="onOver($event, c)"
        @dragleave="onLeave($event, c)"
        @drop.prevent="onDrop(c)"
      >
        <div class="wk-head">
          <b>{{ c.title }}</b>
          <div class="faint">
            {{ c.jobs.length }} phiếu<span v-if="c.overdue" class="wk-late"> · {{ c.overdue }} quá hạn</span><span v-if="c.duration"> · hạn {{ c.duration }} ngày</span>
          </div>
        </div>
        <button
          v-for="j in c.jobs"
          :key="j.id"
          type="button"
          :draggable="j.status === 'active' && !checking"
          :class="['wk-card', { late: j.overdue, pending: pendingId === j.id }]"
          @dragstart="onStart($event, j)"
          @dragend="onEnd"
          @click="$emit('open', j.id)"
        >
          <span class="wk-line">
            <span class="mono">{{ j.code }}</span><span v-if="j.counter_no" class="faint">số {{ j.counter_no }}</span>
            <StatusChip v-if="j.urgent" tone="danger">Khẩn</StatusChip>
          </span>
          <span class="wk-title">{{ j.title }}</span>
          <span class="faint">{{ j.assignee_name || '—' }}</span>
          <span v-if="j.status === 'active' && j.step_due_at" :class="j.overdue ? 'wk-late' : 'faint'">Hạn {{ fmtDateTime(j.step_due_at) }}</span>
          <span v-if="j.comment_count" class="faint">{{ j.comment_count }} trao đổi</span>
          <span v-if="pendingId === j.id" class="faint">Đang chờ xác nhận…</span>
        </button>
        <div v-if="!c.jobs.length" class="faint wk-none">Trống</div>
      </div>
    </div>
  </StateView>

  <WfActionModal :action="move.action" :job="move.job" :preset-step="move.step" @close="clearMove" @done="onDone" />
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDateTime } from '@/utils/format';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import WfActionModal from './WfActionModal.vue';
import { dropPlan } from './wfUtils';

const props = defineProps({
  templates: { type: Array, default: () => [] },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['open', 'changed']);
const toast = useToastStore();
const { getParam, setQuery } = useUrlQuery();

const templateId = ref(Number(getParam('tpl')) || null);
const active = ref([]);
const done = ref([]);
const failed = ref([]);
const loading = ref(false);
const error = ref('');
const overKey = ref('');
const allowed = ref(new Set());
const pendingId = ref(null);
const checking = ref(false);
const move = reactive({ action: '', job: null, step: null });
let seq = 0;
// Thẻ đang kéo và yêu cầu chi tiết (kèm cờ quyền) của chính nó. Không phải trạng thái hiển thị.
let drag = null;

const template = computed(() => props.templates.find((t) => t.id === templateId.value) || null);
const state = computed(() => (!template.value ? 'empty' : loading.value && !active.value.length ? 'loading' : error.value ? 'error' : 'ready'));
const truncated = computed(() => active.value.length >= 1000);

const columns = computed(() => {
  const steps = template.value?.steps || [];
  const col = (key, title, jobs, extra = {}) => ({ key, title, jobs, overdue: jobs.filter((j) => j.overdue).length, ...extra });
  const list = steps.map((s) => col(`s${s.id}`, `${s.step_no}. ${s.name}`, active.value.filter((j) => j.current_step_id === s.id), { kind: 'step', step: s, duration: s.duration_days }));
  const known = new Set(steps.map((s) => s.id));
  const orphan = active.value.filter((j) => !known.has(j.current_step_id));
  if (orphan.length) list.push(col('orphan', 'Bước không còn trong quy trình', orphan, { kind: 'none' }));
  list.push(col('done', 'Hoàn thành (gần đây)', done.value, { kind: 'done' }));
  list.push(col('failed', 'Thất bại (gần đây)', failed.value, { kind: 'failed' }));
  return list;
});

async function load() {
  const mine = ++seq;
  const id = templateId.value;
  error.value = '';
  if (!id) return;
  loading.value = true;
  try {
    const [a, d, f] = await Promise.all([
      workflowApi.jobs({ template_id: id, tab: 'active' }),
      workflowApi.jobs({ template_id: id, tab: 'done', sort: 'recent', limit: 20 }),
      workflowApi.jobs({ template_id: id, tab: 'failed', sort: 'recent', limit: 20 })
    ]);
    if (mine !== seq) return;
    active.value = a;
    done.value = d;
    failed.value = f;
  } catch (e) {
    if (mine === seq) error.value = e.message;
  } finally {
    if (mine === seq) loading.value = false;
  }
}

function choose(id) {
  templateId.value = id;
  active.value = [];
  done.value = [];
  failed.value = [];
  setQuery({ tpl: id || '' });
  load();
}

function onStart(event, job) {
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', String(job.id));
  const request = workflowApi.job(job.id);
  const mine = { job, request };
  drag = mine;
  // Khi có cờ quyền thì tô những cột máy chủ cho phép thả.
  request.then((detail) => {
    if (drag !== mine) return;
    allowed.value = new Set(columns.value.filter((c) => dropPlan(detail, c).action).map((c) => c.key));
  }).catch(() => {});
}
function onEnd() {
  drag = null;
  overKey.value = '';
  allowed.value = new Set();
}
// Chỉ nhận thẻ của bảng này (không nhận tệp hay chữ kéo từ nơi khác vào).
function onOver(event, col) {
  if (!drag) return;
  event.preventDefault();
  overKey.value = col.key;
}
function onLeave(event, col) {
  if (!event.currentTarget.contains(event.relatedTarget) && overKey.value === col.key) overKey.value = '';
}

async function onDrop(col) {
  const current = drag;
  onEnd();
  if (!current || checking.value) return;
  const { job, request } = current;
  if (col.kind === 'step' && col.step.id === job.current_step_id) return;
  checking.value = true;
  pendingId.value = job.id;
  try {
    const detail = await request;
    if (detail.status !== 'active' || detail.current_step_id !== job.current_step_id) {
      toast.push('Phiếu vừa được người khác xử lý, bảng đã tải lại.', 'warn', 5000);
      pendingId.value = null;
      await load();
      return;
    }
    const plan = dropPlan(detail, col);
    if (!plan.action) {
      toast.push(plan.reason, 'warn', 5000);
      pendingId.value = null;
      return;
    }
    Object.assign(move, { action: plan.action, job: detail, step: plan.step || null });
  } catch (e) {
    toast.push(e.message, 'danger', 5000);
    pendingId.value = null;
  } finally {
    checking.value = false;
  }
}

// Thẻ chỉ đổi cột sau khi máy chủ nhận và bảng được tải lại, nên đóng hộp thoại là thẻ vẫn ở chỗ cũ.
function clearMove() {
  Object.assign(move, { action: '', job: null, step: null });
  pendingId.value = null;
  load();
}
function onDone() {
  Object.assign(move, { action: '', job: null, step: null });
  pendingId.value = null;
  emit('changed');
}

watch(() => props.version, load);
watch(() => props.templates, () => { if (templateId.value && !active.value.length && !loading.value) load(); });
onMounted(load);
</script>

<style scoped>
.wk-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.wk-board { display: flex; gap: 10px; overflow-x: auto; align-items: flex-start; padding-bottom: 8px; }
.wk-col { flex: 0 0 250px; min-height: 160px; border: 1px solid var(--border); border-radius: var(--r); background: var(--surface-2); padding: 8px; }
.wk-col.allowed { border-color: var(--accent); border-style: dashed; }
.wk-col.over { background: var(--accent-soft); }
.wk-head { margin-bottom: 8px; font-size: 13px; }
.wk-card { display: flex; flex-direction: column; gap: 3px; width: 100%; text-align: left; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); color: var(--ink); padding: 8px 10px; margin-bottom: 8px; cursor: pointer; font-size: 12.5px; }
.wk-card[draggable='true'] { cursor: grab; }
.wk-card.late { border-color: var(--danger); border-left-width: 4px; }
.wk-card.pending { opacity: 0.6; }
.wk-line { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.wk-title { font-weight: 600; font-size: 13px; }
.wk-late { color: var(--danger); font-weight: 600; }
.wk-none { text-align: center; padding: 14px 0; }
</style>
