<template>
  <DetailDrawer :open="!!jobId" :width="760" :title="job?.title || 'Chi tiết phiếu'" @close="$emit('close')">
    <template #header>
      <div>
        <h3 class="wd-h">{{ job?.title || 'Chi tiết phiếu' }}</h3>
        <div v-if="job" class="wd-chips">
          <span class="mono">{{ job.code }}</span>
          <span v-if="job.counter_no" class="mono">Số {{ job.counter_no }}</span>
          <StatusChip :tone="jobStatus(job.status).tone">{{ jobStatus(job.status).label }}</StatusChip>
          <StatusChip v-if="job.urgent" tone="danger">Khẩn</StatusChip>
          <StatusChip v-if="job.overdue" tone="review">Quá hạn</StatusChip>
          <StatusChip v-if="job.archived_at" tone="todo">Đã lưu trữ</StatusChip>
        </div>
      </div>
    </template>

    <StateView :state="state" :message="error" @retry="load">
      <template v-if="job">
        <div v-if="job.perm?.on_behalf_name" class="wd-note">Bạn đang xử lý thay {{ job.perm.on_behalf_name }} (theo ủy quyền).</div>
        <div v-if="job.status === 'active' && job.overdue" class="wd-banner danger">Phiếu đang quá hạn bước (người xử lý: <b>{{ job.assignee_name || '—' }}</b>).</div>
        <div v-if="job.status === 'failed'" class="wd-banner danger">
          Thất bại<template v-if="job.current_step"> tại bước “{{ job.current_step.name }}”</template>: <b>{{ job.fail_reason || '—' }}</b><template v-if="job.fail_note"> — {{ job.fail_note }}</template>
          ({{ job.failed_by_name || '—' }}, {{ fmtDateTime(job.failed_at) }}).
          <span v-if="job.perm?.reopen"> Có thể bấm “Mở lại”.</span>
        </div>
        <div v-if="job.status === 'active' && job.perm?.handle" class="wd-banner info">
          <template v-if="job.assignee_id === auth.user?.id || job.perm?.on_behalf_of">Phiếu đang chờ bạn xử lý.</template>
          <template v-else>Bạn có quyền xử lý phiếu này.</template>
          <div v-if="job.current_step?.description"><b>Hướng dẫn bước “{{ job.current_step.name }}”:</b> {{ job.current_step.description }}</div>
        </div>
        <div v-if="job.status === 'done'" class="wd-banner ok">Phiếu đã hoàn thành lúc {{ fmtDateTime(job.completed_at) }}.</div>
        <div v-if="job.status === 'cancelled'" class="wd-banner danger">Phiếu đã hủy lúc {{ fmtDateTime(job.cancelled_at) }}<template v-if="job.cancel_reason">: {{ job.cancel_reason }}</template>.</div>
        <div v-if="missingSummary.length" class="wd-banner warn">
          <b>Còn thiếu trường bắt buộc:</b>
          <span v-for="g in missingSummary" :key="g.title" style="margin-left: 6px">{{ g.title }}: {{ g.fields.map((f) => f.label).join(', ') }}</span>
        </div>
        <StepBar v-if="job.steps?.length" :steps="stepBar" />

        <dl class="wd-kv">
          <dt>Quy trình</dt><dd>{{ job.template?.name }}<span v-if="job.template?.department_name" class="faint"> · {{ job.template.department_name }}</span></dd>
          <dt>Bước hiện tại</dt><dd>{{ job.current_step ? `${job.current_step.step_no}. ${job.current_step.name}` : '—' }}</dd>
          <dt>Người xử lý</dt><dd>{{ job.assignee_name || '—' }}</dd>
          <dt>Người tạo</dt><dd>{{ job.creator_name }} · {{ fmtDateTime(job.created_at) }}</dd>
          <template v-if="job.step_due_at"><dt>Hạn bước</dt><dd>{{ fmtDateTime(job.step_due_at) }}</dd></template>
          <template v-if="job.description"><dt>Mô tả</dt><dd class="pre">{{ job.description }}</dd></template>
          <template v-if="job.fail_reason"><dt>Lý do thất bại</dt><dd>{{ job.fail_reason }}<span v-if="job.fail_note"> — {{ job.fail_note }}</span> ({{ job.failed_by_name }})</dd></template>
          <template v-if="job.cancel_reason"><dt>Lý do hủy</dt><dd>{{ job.cancel_reason }}</dd></template>
          <template v-if="job.archived_at"><dt>Lưu trữ</dt><dd>{{ job.archived_by_name || 'Tự động' }} · {{ fmtDateTime(job.archived_at) }}</dd></template>
        </dl>

        <WfStepData v-if="job.fields?.length" :key="job.id" :job="job" @saved="refresh" />

        <section>
          <div class="wd-head"><h4>Nhãn &amp; người theo dõi</h4>
            <span>
              <BaseButton v-if="job.perm?.tags" size="sm" variant="ghost" @click="extra = 'tags'">Sửa nhãn</BaseButton>
              <BaseButton v-if="job.perm?.followers" size="sm" variant="ghost" @click="extra = 'followers'">Người theo dõi</BaseButton>
            </span>
          </div>
          <div class="wd-chips"><StatusChip v-for="t in job.tags || []" :key="t" tone="info">{{ t }}</StatusChip><span v-if="!job.tags?.length" class="faint">Chưa gắn nhãn</span></div>
          <div class="faint">{{ (job.followers || []).map((id) => dir.userName(id)).join(', ') || 'Chưa có người theo dõi' }}</div>
        </section>

        <section v-if="job.checklist?.length || job.perm?.checklist">
          <h4>Việc cần làm ở bước này</h4>
          <div v-if="job.current_step?.config?.checklist_required" class="faint" style="margin-bottom: 6px">Phải hoàn thành hết trước khi chuyển bước.</div>
          <div v-for="c in job.checklist" :key="c.id" class="wd-chk">
            <NCheckbox :checked="!!c.done" :disabled="!job.perm?.checklist || busy" @update:checked="(v) => toggle(c, v)"><span :class="{ 'wd-done': c.done }">{{ c.content }}</span></NCheckbox>
            <span v-if="c.done && (c.done_by || c.done_at)" class="faint"> — {{ c.done_by ? dir.userName(c.done_by) : '' }} {{ c.done_at ? fmtDateTime(c.done_at) : '' }}</span>
          </div>
          <div v-if="job.perm?.checklist" class="wd-row">
            <NInput v-model:value="newItem" :maxlength="300" placeholder="Thêm việc cần làm..." @keyup.enter="addItem" />
            <BaseButton size="sm" variant="secondary" :loading="busy" @click="addItem">Thêm</BaseButton>
          </div>
        </section>

        <AttachmentsPanel ref="attach" entity="workflow_job" :entity-id="job.id" :can-upload="!!job.perm?.attach" :locked-ids="lockedIds" @loaded="files = $event">
          <template #file-actions="{ file, locked }">
            <button v-if="job.perm?.lock_files" type="button" class="wd-lock" :title="locked ? 'Mở khóa tệp' : 'Khóa tệp'" :aria-label="locked ? 'Mở khóa tệp' : 'Khóa tệp'" @click="lock(file, !locked)">
              <AppIcon :name="locked ? 'unlock' : 'lock'" :size="14" />
            </button>
          </template>
        </AttachmentsPanel>

        <section v-if="job.esign_docs?.length || job.perm?.esign">
          <div class="wd-head"><h4>Trình ký điện tử</h4><BaseButton v-if="job.perm?.esign" size="sm" variant="ghost" @click="extra = 'esign'">Trình ký tệp</BaseButton></div>
          <div v-for="d in job.esign_docs" :key="d.id" class="wd-item">
            <div>
              <RouterLink to="/esign">{{ d.code }} · {{ d.title }}</RouterLink>
              <div class="faint">{{ (d.signers || []).map((s) => `${s.name} (${s.status_label})`).join(', ') }}</div>
            </div>
            <span class="wd-row-end">
              <StatusChip tone="info">{{ d.status_label }}</StatusChip>
              <BaseButton v-if="d.my_turn && meta.hasEsign" size="sm" @click="signDoc = d; extra = 'sign'">Ký</BaseButton>
            </span>
          </div>
        </section>

        <section v-if="tasks.length">
          <h4>Công việc đã giao từ phiếu</h4>
          <div v-for="t in tasks" :key="t.id" class="wd-item">
            <div>
              <RouterLink :to="`/tasks/${t.id}`">{{ t.title }}</RouterLink>
              <div class="faint">{{ t.assignee_name || '—' }}<span v-if="t.due_date"> · hạn {{ fmtDateTime(t.due_date) }}</span></div>
            </div>
            <span class="wd-row-end">
              <StatusChip v-if="t.overdue" tone="danger">Quá hạn</StatusChip>
              <StatusChip :tone="TASK_STATUS[t.status]?.tone || 'todo'">{{ TASK_STATUS[t.status]?.label || t.status }}</StatusChip>
            </span>
          </div>
        </section>

        <section v-if="job.request_links?.length || job.perm?.link_request">
          <div class="wd-head"><h4>Đề xuất liên kết</h4><BaseButton v-if="job.perm?.link_request" size="sm" variant="ghost" @click="extra = 'link'">Liên kết</BaseButton></div>
          <div v-for="l in job.request_links" :key="l.link_id" class="wd-item">
            <div>
              <span v-if="l.request.hidden" class="faint">{{ l.request.title }}</span>
              <RouterLink v-else :to="`/requests/${l.request.id}`">{{ l.request.counter_label || l.request.code }} · {{ l.request.title }}</RouterLink>
              <div v-if="l.note" class="faint">{{ l.note }}</div>
            </div>
            <BaseButton v-if="job.perm?.link_request" size="sm" variant="ghost" :loading="busy" @click="unlink(l.link_id)">Gỡ</BaseButton>
          </div>
          <div v-if="!job.request_links?.length" class="faint">Chưa có đề xuất liên kết.</div>
        </section>

        <section v-if="job.links?.length">
          <h4>Phiếu chuyển tiếp</h4>
          <div v-for="l in job.links" :key="l.id" class="wd-item">
            <div>
              <span class="faint">{{ l.direction === 'to' ? 'Chuyển tiếp sang' : 'Chuyển tiếp từ' }}: </span>
              <span v-if="l.job.hidden">{{ l.job.code }} ({{ l.job.template_name }}, không có quyền xem)</span>
              <button v-else type="button" class="wd-link" @click="$emit('open', l.job.id)">{{ l.job.code }} · {{ l.job.title }}</button>
              <div class="faint">{{ l.created_by_name }} · {{ fmtDateTime(l.created_at) }}<span v-if="l.note"> · {{ l.note }}</span></div>
            </div>
          </div>
        </section>

        <section v-if="job.print_templates?.length">
          <h4>In phiếu (Word)</h4>
          <div class="wd-chips">
            <BaseButton v-for="p in job.print_templates" :key="p.id" size="sm" variant="secondary" @click="print(p)"><AppIcon name="printer" :size="13" /><span>{{ p.name }}</span></BaseButton>
            <NCheckbox v-model:checked="withComments">Kèm thảo luận</NCheckbox>
          </div>
        </section>

        <section v-if="job.visits?.length">
          <h4>Lượt xử lý</h4>
          <div v-for="v in job.visits" :key="v.id" class="wd-item">
            <div>
              <b>{{ v.step_no }}. {{ v.step_name }}</b> · {{ v.assignee_name }}
              <div class="faint">
                {{ fmtDateTime(v.started_at) }} → {{ v.ended_at ? fmtDateTime(v.ended_at) : 'đang xử lý' }} · {{ fmtDur(v.hours) }}
                <span v-if="v.due_at"> · hạn {{ fmtDateTime(v.due_at) }}</span>
                <span v-if="v.ended_by_name"> · thực hiện: {{ v.ended_by_name }}</span>
              </div>
              <div v-if="v.note" class="faint">{{ v.note }}</div>
            </div>
            <div style="display: flex; gap: 4px; flex-wrap: wrap; justify-content: flex-end">
              <StatusChip v-if="isVisitLate(v)" tone="danger">Trễ hạn</StatusChip>
              <StatusChip v-if="v.result" tone="todo">{{ meta.visitResults?.[v.result] || v.result }}</StatusChip>
            </div>
          </div>
        </section>

        <CommentsPanel :entity="'workflow_job'" :entity-id="job.id" />

        <section>
          <h4>Lịch sử</h4>
          <ApprovalTimeline :items="job.history || []" />
        </section>
      </template>
    </StateView>

    <template v-if="job" #footer>
      <BaseButton variant="secondary" size="sm" @click="printOpen = true"><AppIcon name="printer" :size="13" /><span>In phiếu</span></BaseButton>
      <BaseButton variant="ghost" size="sm" @click="copyLink"><AppIcon name="link" :size="13" /><span>Sao chép liên kết</span></BaseButton>
      <BaseButton v-if="job.perm?.handle && job.next_step" variant="ok" size="sm" @click="action = 'forward'">Chuyển bước</BaseButton>
      <BaseButton v-if="job.perm?.handle && job.can_complete" size="sm" @click="action = 'complete'">Hoàn thành</BaseButton>
      <BaseButton v-if="job.perm?.handle && job.prev_steps?.length" variant="secondary" size="sm" @click="action = 'back'">Trả về</BaseButton>
      <BaseButton v-if="job.perm?.handle" variant="secondary" size="sm" @click="action = 'reassign'">Giao lại</BaseButton>
      <BaseButton v-if="job.perm?.edit || job.perm?.edit_step || job.perm?.edit_prev" variant="secondary" size="sm" @click="$emit('edit', job)">Sửa</BaseButton>
      <BaseButton v-if="job.perm?.transfer" variant="secondary" size="sm" @click="action = 'transfer'">Chuyển tiếp</BaseButton>
      <BaseButton v-if="job.perm?.task" variant="secondary" size="sm" @click="extra = 'task'">Giao việc</BaseButton>
      <BaseButton v-if="job.perm?.archive" variant="secondary" size="sm" :loading="busy" @click="archive(true)">Lưu trữ</BaseButton>
      <BaseButton v-if="job.perm?.unarchive" variant="secondary" size="sm" :loading="busy" @click="archive(false)">Bỏ lưu trữ</BaseButton>
      <BaseButton v-if="job.perm?.reopen" size="sm" @click="action = 'reopen'">Mở lại</BaseButton>
      <BaseButton v-if="job.perm?.fail" variant="warn" size="sm" @click="action = 'fail'">Thất bại</BaseButton>
      <BaseButton v-if="job.perm?.cancel" variant="danger" size="sm" @click="action = 'cancel'">Hủy phiếu</BaseButton>
    </template>
  </DetailDrawer>

  <WfActionModal :action="action" :job="job" @close="action = ''" @done="onActed" />
  <WfJobExtraModals :kind="extra" :job="job" :files="files" :doc="signDoc" @close="extra = ''" @done="onExtra" />
  <WfPrintPreview :open="printOpen && !!job" :job="job" :meta="meta" @close="closePrint" />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { TASK_STATUS } from '@/utils/status';
import { NCheckbox, NInput } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import StepBar from '@/components/shared/StepBar.vue';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import WfStepData from './WfStepData.vue';
import WfActionModal from './WfActionModal.vue';
import WfJobExtraModals from './WfJobExtraModals.vue';
import WfPrintPreview from './WfPrintPreview.vue';
import { jobStatus } from './wfUtils';

const props = defineProps({
  jobId: { type: Number, default: null },
  meta: { type: Object, default: () => ({}) },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['close', 'changed', 'open', 'edit']);
const dir = useDirectoryStore();
const toast = useToastStore();

const job = ref(null);
const loading = ref(false);
const error = ref('');
const errorState = ref('error');
const busy = ref(false);
const action = ref('');
const extra = ref('');
const signDoc = ref(null);
const files = ref([]);
const attach = ref(null);
const newItem = ref('');
const withComments = ref(false);
const auth = useAuthStore();
const { getParam, setQuery } = useUrlQuery();
const printOpen = ref(false);
const tasks = ref([]);
function closePrint() {
  printOpen.value = false;
  if (getParam('print')) setQuery({ print: '' });
}
/** Danh sách do phân hệ Công việc lọc theo quyền xem của chính người dùng. */
async function loadTasks(id, mine) {
  try {
    const res = await api.get('/api/tasks', { query: { source_type: 'workflow', source_id: id, include_sub: 1 } });
    if (mine === seq) tasks.value = Array.isArray(res) ? res : res?.rows || [];
  } catch {
    if (mine === seq) tasks.value = [];
  }
}
let seq = 0;

const state = computed(() => (loading.value && !job.value ? 'loading' : error.value ? errorState.value : 'ready'));
const lockedIds = computed(() => (job.value?.locked_files || []).map((l) => l.file_id));
const missingSummary = computed(() => {
  const j = job.value;
  if (!j || j.status !== 'active') return [];
  return (j.can_complete ? j.missing_complete : j.missing_next) || [];
});
function fmtDur(h) {
  if (h === null || h === undefined) return '—';
  const n = Number(h);
  if (!Number.isFinite(n)) return '—';
  if (n < 1) return `${Math.round(n * 60)} phút`;
  if (n < 24) return `${n.toFixed(1)} giờ`;
  return `${(n / 24).toFixed(1)} ngày`;
}
function isVisitLate(v) {
  if (!v.due_at || v.result === 'reassign') return false;
  const end = v.ended_at ? new Date(String(v.ended_at).replace(' ', 'T')).getTime() : Date.now();
  const due = new Date(String(v.due_at).replace(' ', 'T')).getTime();
  return Number.isFinite(end) && Number.isFinite(due) && end > due;
}
async function copyLink() {
  const ok = await copyToClipboard(`${window.location.origin}/ui/workflow/jobs/${job.value.id}`);
  toast.push(ok ? 'Đã sao chép liên kết phiếu.' : 'Không sao chép được.', ok ? 'ok' : 'danger');
}
const stepBar = computed(() => {
  const j = job.value;
  const curNo = j.current_step?.step_no || 0;
  return j.steps.map((s) => ({
    key: s.id,
    label: s.name,
    state: j.status === 'done' || s.step_no < curNo ? 'done' : s.id === j.current_step_id ? (j.status === 'active' ? 'active' : 'danger') : 'todo'
  }));
});

async function load() {
  if (!props.jobId) return;
  const mine = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const res = await workflowApi.job(props.jobId);
    if (mine === seq) {
      job.value = res;
      if (getParam('print')) printOpen.value = true;
      loadTasks(res.id, mine);
    }
  } catch (e) {
    if (mine !== seq) return;
    job.value = null;
    errorState.value = e.status === 403 ? 'forbidden' : e.status === 404 ? 'not-found' : 'error';
    error.value = e.message;
  } finally {
    if (mine === seq) loading.value = false;
  }
}

watch(() => props.jobId, () => {
  job.value = null;
  tasks.value = [];
  printOpen.value = false;
  files.value = [];
  newItem.value = '';
  action.value = '';
  extra.value = '';
  load();
}, { immediate: true });
watch(() => props.version, load);

async function refresh() {
  await load();
  attach.value?.reload();
  emit('changed');
}
function onActed(res) {
  const a = action.value;
  action.value = '';
  if (a === 'transfer' && res?.id) {
    emit('changed');
    emit('open', res.id);
  } else refresh();
}
function onExtra() { extra.value = ''; refresh(); }

async function run(fn) {
  busy.value = true;
  try {
    await fn();
    await refresh();
  } catch (e) {
    toast.push(e.message, 'danger', 5000);
  } finally {
    busy.value = false;
  }
}
const toggle = (c, done) => run(() => workflowApi.setChecklist(job.value.id, c.id, done));
function addItem() {
  const text = newItem.value.trim();
  if (!text || busy.value) return;
  run(async () => { await workflowApi.addChecklist(job.value.id, text); newItem.value = ''; });
}
const archive = (want) => run(() => workflowApi.act(job.value.id, 'archive', { archived: want }));
const unlink = (lid) => run(() => workflowApi.unlinkRequest(job.value.id, lid));
const lock = (file, locked) => run(() => workflowApi.lockFile(job.value.id, file.id, locked));
async function print(p) {
  try { await workflowApi.printJob(job.value.id, p.id, withComments.value || !!p.include_comments); } catch (e) { toast.push(e.message, 'danger'); }
}
</script>

<style scoped>
.wd-h { font-size: 16.5px; font-weight: 700; margin: 0; }
.wd-chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 4px; }
.wd-note { padding: 8px 12px; border-radius: var(--r-sm); background: var(--surface-2); margin-bottom: 10px; }
.wd-banner { padding: 8px 12px; border-radius: var(--r-sm); font-size: 13px; margin-bottom: 8px; border: 1px solid; }
.wd-banner.danger { background: var(--danger-soft); border-color: var(--danger-border); color: var(--danger); }
.wd-banner.warn { background: var(--warn-soft); border-color: var(--warn-border); color: var(--warn); }
.wd-banner.ok { background: var(--ok-soft); border-color: var(--ok-border); color: var(--ok); }
.wd-banner.info { background: var(--info-soft); border-color: var(--info-border); color: var(--info); }
.wd-chk { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-bottom: 4px; }
.wd-kv { display: grid; grid-template-columns: minmax(110px, 160px) 1fr; gap: 6px 14px; font-size: 13.5px; margin: 14px 0; }
.wd-kv dt { color: var(--ink-faint); }
.wd-kv dd { margin: 0; word-break: break-word; min-width: 0; }
.pre { white-space: pre-wrap; }
section { margin: 18px 0; }
h4 { margin: 0 0 8px; font-size: 13px; }
.wd-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.wd-item { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; padding: 7px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.wd-row, .wd-row-end { display: flex; gap: 8px; align-items: center; }
.wd-row { margin-top: 8px; }
.wd-done { text-decoration: line-through; color: var(--ink-faint); }
.wd-link { border: 0; background: none; color: var(--accent); cursor: pointer; padding: 0; }
.wd-lock { border: 0; background: none; cursor: pointer; color: var(--ink-faint); }
@media (max-width: 560px) { .wd-kv { grid-template-columns: 1fr; } }
</style>
