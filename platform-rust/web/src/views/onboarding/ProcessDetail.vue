<template>
  <div>
    <div class="ob-back">
      <BaseButton variant="ghost" size="sm" @click="emit('back')"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách quy trình</span></BaseButton>
    </div>
    <StateView :state="state" :message="error" @retry="load">
      <template v-if="p">
        <section class="ob-card">
          <div class="ob-head">
            <div class="ob-grow">
              <h2>{{ meta.kinds?.[p.kind] || p.kind }}: {{ employeeName }}</h2>
              <div class="faint">{{ p.template_name }} · khởi tạo bởi {{ p.created_by_name || '—' }}</div>
              <div class="ob-chips">
                <StatusChip :tone="procStatus(meta, p).tone">{{ procStatus(meta, p).label }}</StatusChip>
                <StatusChip v-if="progress.overdue && p.status === 'active'" tone="danger">{{ progress.overdue }} đầu mục quá hạn</StatusChip>
              </div>
            </div>
            <div class="ob-actions">
              <BaseButton size="sm" variant="ghost" @click="reload"><AppIcon name="refresh" :size="14" /><span>Tải lại</span></BaseButton>
              <BaseButton v-if="can.manage && p.status === 'active'" size="sm" @click="openEdit('add')"><AppIcon name="plus" :size="14" /><span>Thêm đầu mục</span></BaseButton>
              <BaseButton v-if="can.manage" size="sm" variant="secondary" @click="ask('pnote')">Ghi chú</BaseButton>
              <BaseButton v-if="can.manage && p.kind === 'onboard'" size="sm" variant="secondary" @click="openProbation">Hạn thử việc</BaseButton>
              <RouterLink v-if="p.kind === 'offboard' && auth.hasPerm('admin.handover.manage')" class="ob-link" :to="`/hrm?uid=${p.employee_id}&handover=1`">Bàn giao công việc</RouterLink>
              <BaseButton v-if="can.cancel" size="sm" variant="danger" @click="ask('cancel')">Hủy quy trình</BaseButton>
            </div>
          </div>

          <div v-if="p.status === 'cancelled'" class="info-banner">
            Đã hủy ngày {{ fmtDate(p.cancelled_at) }}<template v-if="p.cancelled_by_name"> bởi <b>{{ p.cancelled_by_name }}</b></template>: {{ p.cancel_reason || '—' }}
          </div>

          <div class="ob-progress">
            <div class="ob-bar"><span :style="{ width: `${progress.pct || 0}%`, background: progressBarColor }" /></div>
            <b class="tabular">{{ progress.pct ?? 0 }}%</b>
          </div>
          <div class="faint">
            Hoàn thành {{ progress.done ?? 0 }}/{{ (progress.total || 0) - (progress.skipped || 0) }} đầu mục<template v-if="progress.skipped">, bỏ qua {{ progress.skipped }}</template><template v-if="progress.open">, còn {{ progress.open }} chưa xong</template>.
            Đầu mục có công việc liên kết tự hoàn thành khi công việc được báo cáo kết quả, duyệt hoàn thành.
          </div>

          <dl class="ob-kv">
            <div>
              <dt>Nhân sự</dt>
              <dd>
                <PersonChip :user-id="p.employee_id" :name="employeeName" />
                <RouterLink v-if="meta.has_hrm && p.employee_id" class="ob-link" style="margin-left: 8px; font-size: 12px" :to="`/hrm?uid=${p.employee_id}`">Hồ sơ nhân sự</RouterLink>
              </dd>
            </div>
            <div><dt>Phòng</dt><dd>{{ p.department_name || p.employee?.department_name || '—' }}</dd></div>
            <div><dt>Chức danh</dt><dd>{{ p.employee?.title || p.employee?.position_name || '—' }}</dd></div>
            <div><dt>Quản lý trực tiếp</dt><dd><PersonChip v-if="p.manager_id" :user-id="p.manager_id" :name="p.manager_name" /><template v-else>Chưa khai báo</template></dd></div>
            <div><dt>Bắt đầu</dt><dd>{{ fmtDate(p.start_date) }}</dd></div>
            <div><dt>Hạn dự kiến</dt><dd>{{ fmtDate(p.end_date) }}</dd></div>
            <div v-if="p.kind === 'onboard'"><dt>Hết thử việc</dt><dd>{{ fmtDate(p.probation_end, 'Chưa đặt') }}</dd></div>
            <div v-if="p.completed_at"><dt>Hoàn thành</dt><dd>{{ fmtDate(p.completed_at) }}</dd></div>
          </dl>
          <div v-if="p.note" class="ob-pre">{{ p.note }}</div>
        </section>

        <div class="ob-itemshead">
          <h3 class="ob-h3">Đầu mục ({{ items.length }})</h3>
          <label class="ob-groupby">Nhóm theo
            <select v-model="groupBy">
              <option v-if="p.kind === 'onboard'" value="milestone">Mốc ngày</option>
              <option value="dept">Phòng phối hợp</option>
              <option value="">Không nhóm</option>
            </select>
          </label>
        </div>
        <StateView :state="items.length ? 'ready' : 'empty'" icon="list" title="Chưa có đầu mục">
          <ol class="ob-items">
            <template v-for="(it, idx) in ordered" :key="it.id">
            <li v-if="groupOf(it) && (!idx || groupOf(it) !== groupOf(ordered[idx - 1]))" class="ob-mile">
              <b>{{ groupOf(it) }}</b>
              <span class="faint tabular">{{ groupDone(groupOf(it)) }}</span>
            </li>
            <li :class="['ob-card', { 'ob-self': SELF_KINDS.includes(it.item_kind) }]">
              <div class="ob-head">
                <div class="ob-grow">
                  <b :class="{ 'ob-struck': it.status === 'done' }">{{ idx + 1 }}. {{ it.title }}</b>
                  <div v-if="it.description" class="faint ob-pre">{{ it.description }}</div>
                </div>
                <StatusChip :tone="ITEM_TONE[it.status] || 'todo'">{{ meta.item_status?.[it.status] || it.status }}</StatusChip>
              </div>
              <div class="ob-meta">
                <span>
                  Phụ trách:
                  <PersonChip v-if="it.owner_id" :user-id="it.owner_id" :name="it.owner_name" :size="20" />
                  <b v-else :class="{ 'ob-danger': !SELF_KINDS.includes(it.item_kind) }">Chưa xác định</b>
                </span>
                <span :class="{ 'ob-danger': it.overdue }">Hạn {{ fmtDate(it.due_date) }}<template v-if="it.overdue"> (quá hạn)</template></span>
                <span v-if="it.done_at && it.status === 'done'">Xong {{ fmtDate(it.done_at) }}<template v-if="it.done_by_name"> · {{ it.done_by_name }}</template></span>
                <span v-if="SELF_KINDS.includes(it.item_kind)">{{ SELF_LABEL[it.item_kind] }}</span>
                <span v-else-if="it.task_id && it.task_deleted_at" class="ob-danger">Công việc đã bị xóa</span>
                <span v-else-if="it.task_id">
                  <RouterLink class="ob-link" :to="`/tasks/${it.task_id}`">Công việc #{{ it.task_id }}</RouterLink>
                  · {{ statusMeta(TASK_STATUS, it.task_status).label }}
                </span>
                <span v-else>Chưa giao công việc</span>
                <span v-if="it.change_request">
                  <RouterLink class="ob-link" :to="`/hrm?tab=changes&change=${it.change_request.id}`">Đề xuất cập nhật #{{ it.change_request.id }}</RouterLink>
                  <template v-if="it.change_request.status"> · {{ it.change_request.status === 'pending' ? 'Chờ duyệt' : it.change_request.status === 'approved' ? 'Đã duyệt' : it.change_request.status === 'rejected' ? 'Từ chối' : it.change_request.status }}</template>
                </span>
              </div>
              <RouterLink v-if="it.course_id" class="ob-link" :to="`/training?learn=${it.course_id}`">Khóa học gắn kèm</RouterLink>
              <div v-if="it.note" class="ob-note ob-pre">{{ it.note }}</div>
              <div v-if="it.item_kind === 'read_ack' && (docLink(it.doc_url) || it.docs?.length)" class="ob-docs">
                <a v-if="docLink(it.doc_url)" class="ob-link" :href="docLink(it.doc_url)" target="_blank" rel="noopener noreferrer" @click="markStarted(it)">
                  <AppIcon name="link" :size="13" />Mở tài liệu
                </a>
                <a v-for="f in it.docs || []" :key="f.id" class="ob-link" :href="`/api/files/${f.id}?inline=1`" target="_blank" rel="noopener" @click="markStarted(it)">
                  <AppIcon name="paperclip" :size="13" />{{ f.original_name }} <small>{{ fmtSize(f.size) }}</small>
                </a>
              </div>
              <div v-if="it.can" class="ob-actions">
                <BaseButton v-if="it.can.start" size="sm" :loading="acting === it.id" @click="run(it, () => onboardingApi.start(it.id), 'Đã chuyển sang Đang thực hiện')">Bắt đầu</BaseButton>
                <BaseButton v-if="it.can.ack" size="sm" variant="ok" @click="ask('ack', it)">Tôi đã đọc và xác nhận</BaseButton>
                <BaseButton v-if="it.can.form" size="sm" @click="formItem = it.id">Điền biểu mẫu</BaseButton>
                <BaseButton v-if="it.can.done" size="sm" variant="ok" @click="ask('done', it)">Hoàn thành</BaseButton>
                <BaseButton v-if="it.can.assign || (can.manage && !it.active_task && ['open', 'pending'].includes(it.status))" size="sm" variant="secondary" @click="openEdit('assign', it)">{{ it.can.assign ? 'Giao / đổi hạn' : 'Đổi hạn' }}</BaseButton>
                <BaseButton v-if="it.can.skip" size="sm" variant="ghost" @click="ask('skip', it)">Bỏ qua</BaseButton>
                <BaseButton v-if="it.can.reopen" size="sm" variant="ghost" @click="ask('reopen', it)">Mở lại</BaseButton>
                <BaseButton v-if="it.can.note" size="sm" variant="ghost" @click="ask('inote', it)">Ghi chú</BaseButton>
              </div>
            </li>
            </template>
          </ol>
        </StateView>

        <div class="ob-cols">
          <CommentsPanel entity="ob_process" :entity-id="p.id" />
          <div class="ob-stack">
            <AttachmentsPanel entity="ob_process" :entity-id="p.id" :can-upload="!!can.attach" title="Hồ sơ, biên bản kèm theo" />
            <section class="ob-card">
              <h3 class="ob-h3">Lịch sử</h3>
              <p v-if="!p.history?.length" class="faint">Chưa có lịch sử.</p>
              <ul v-else class="ob-history">
                <li v-for="h in p.history" :key="h.id">
                  <div><b>{{ h.user_name || 'Hệ thống' }}</b> {{ h.text }}</div>
                  <div class="faint">{{ fmtDateTime(h.created_at) }}</div>
                </li>
              </ul>
            </section>
          </div>
        </div>

        <ConfirmModal
          :open="!!dialog"
          :title="dialogCfg.title"
          :message="dialogCfg.message"
          :ok-text="dialogCfg.ok"
          :danger="!!dialogCfg.danger"
          :reason-mode="dialogCfg.reason || 'none'"
          :reason-label="dialogCfg.label"
          :initial-reason="dialogCfg.initial || ''"
          :loading="saving"
          @close="dialog = null"
          @confirm="confirm"
        />
        <ItemEditModal :open="!!editMode" :mode="editMode || 'add'" :process-id="p.id" :item="editItem" @close="editMode = ''" @saved="onEdited" />
        <SelfFormModal :item-id="formItem" @close="formItem = null" @saved="onFormSaved" />
        <BaseModal :open="probationOpen" title="Ngày hết thử việc" width="420px" @close="probationOpen = false">
          <NDatePicker v-model:formatted-value="probation" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" />
          <p class="faint">Hệ thống nhắc quản lý trực tiếp và Phòng HCTH trước ngày này.</p>
          <template #footer>
            <BaseButton variant="ghost" @click="probationOpen = false">Hủy</BaseButton>
            <BaseButton :loading="saving" @click="saveProbation">Lưu</BaseButton>
          </template>
        </BaseModal>
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NDatePicker } from 'naive-ui';
import { onboardingApi } from '@/api/onboarding';
import { useToastStore } from '@/stores/toast';
import { fmtDate, fmtDateTime, fmtSize } from '@/utils/format';
import { statusMeta, TASK_STATUS } from '@/utils/status';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import ItemEditModal from './ItemEditModal.vue';
import PersonChip from './PersonChip.vue';
import SelfFormModal from './SelfFormModal.vue';
import { errorState, ITEM_TONE, procStatus, SELF_KINDS, SELF_LABEL } from './onboardingShared';

const props = defineProps({ meta: { type: Object, required: true }, processId: { type: String, required: true } });
const emit = defineEmits(['back']);
const router = useRouter();
const toast = useToastStore();

const p = ref(null);
const loading = ref(true);
const error = ref('');
const failState = ref('error');
const saving = ref(false);
const acting = ref(null);
const dialog = ref(null); // { type, item }
const editMode = ref('');
const editItem = ref(null);
const formItem = ref(null);
const probationOpen = ref(false);
const probation = ref(null);
let seq = 0;

const state = computed(() => (loading.value ? 'loading' : error.value ? failState.value : 'ready'));
const can = computed(() => p.value?.can || {});
const items = computed(() => p.value?.items || []);
const progress = computed(() => p.value?.progress || {});
const auth = useAuthStore();
const directory = useDirectoryStore();
directory.load();
// Mốc hội nhập theo số ngày lịch kể từ ngày bắt đầu (ngày bắt đầu = ngày 1).
function milestone(it) {
  if (p.value?.kind !== 'onboard' || !it.due_date || !p.value.start_date) return '';
  const day = Math.round((Date.parse(it.due_date) - Date.parse(p.value.start_date)) / 864e5);
  if (day <= 1) return 'Mốc T+1 · ngày đầu';
  if (day <= 3) return 'Mốc T+3';
  if (day <= 7) return 'Mốc T+7 · tuần đầu';
  if (day <= 30) return 'Mốc T+30 · tháng đầu';
  return 'Sau 30 ngày';
}
const groupBy = ref('milestone');
// Quy trình nghỉ việc/chuyển công tác không có mốc ngày: mặc định không nhóm.
watch(() => p.value?.kind, (k) => { if (k) groupBy.value = k === 'onboard' ? 'milestone' : ''; }, { immediate: true });
function groupOf(it) {
  if (groupBy.value === 'dept') return it.owner_id ? directory.dept(directory.user(it.owner_id)?.department_id)?.name || 'Chưa thuộc phòng' : 'Chưa xác định người phụ trách';
  return groupBy.value === 'milestone' ? milestone(it) : '';
}
const ordered = computed(() => {
  const list = [...items.value];
  if (groupBy.value === 'dept') return list.sort((a, b) => groupOf(a).localeCompare(groupOf(b), 'vi'));
  return p.value?.kind === 'onboard' ? list.sort((a, b) => String(a.due_date).localeCompare(String(b.due_date))) : list;
});
function groupDone(g) {
  const list = items.value.filter((it) => groupOf(it) === g);
  return `${list.filter((it) => ['done', 'skipped'].includes(it.status)).length}/${list.length} đầu mục đã xong`;
}
const progressBarColor = computed(() => {
  if (p.value?.status === 'done' || (progress.value.pct || 0) >= 100) return 'var(--ok)';
  if (progress.value.overdue && p.value?.status === 'active') return 'var(--danger)';
  return 'var(--accent)';
});
const employeeName = computed(() => p.value?.employee_name || p.value?.employee?.full_name || '—');

const dialogCfg = computed(() => {
  const it = dialog.value?.item;
  switch (dialog.value?.type) {
    case 'done': return { title: 'Xác nhận hoàn thành đầu mục', message: it.title, ok: 'Hoàn thành', reason: 'optional', label: 'Kết quả, ghi chú' };
    case 'skip': return { title: 'Bỏ qua đầu mục', message: it.title, ok: 'Bỏ qua', reason: 'required', label: 'Lý do' };
    case 'reopen': return { title: 'Mở lại đầu mục', message: `${it.title}. Sau khi mở lại, dùng “Giao” để giao công việc mới nếu cần.`, ok: 'Mở lại' };
    case 'ack': return { title: 'Xác nhận đã đọc', message: `Bạn đã đọc và nắm nội dung: “${it.title}”?`, ok: 'Tôi đã đọc và xác nhận' };
    case 'inote': return { title: 'Ghi chú đầu mục', message: it.title, ok: 'Lưu', reason: 'required', label: 'Ghi chú', initial: it.note || '' };
    case 'pnote': return { title: 'Ghi chú quy trình', ok: 'Lưu', reason: 'optional', label: 'Ghi chú', initial: p.value?.note || '' };
    case 'cancel': return { title: 'Hủy quy trình', message: 'Công việc đang mở của quy trình cũng được hủy.', ok: 'Hủy quy trình', danger: true, reason: 'required', label: 'Lý do hủy' };
    default: return { title: 'Xác nhận', ok: 'Xác nhận', label: 'Ghi chú' };
  }
});

async function load({ silent = false } = {}) {
  const my = ++seq;
  if (!silent) { loading.value = true; p.value = null; }
  error.value = '';
  try {
    const r = await onboardingApi.process(props.processId);
    if (my !== seq) return;
    p.value = r;
  } catch (e) {
    if (my !== seq) return;
    error.value = e.message;
    failState.value = errorState(e);
    p.value = null;
  } finally {
    if (my === seq) loading.value = false;
  }
}
const reload = () => load({ silent: true });

function ask(type, item = null) { dialog.value = { type, item }; }
function openEdit(mode, item = null) { editItem.value = item; editMode.value = mode; }
function openProbation() { probation.value = p.value.probation_end || null; probationOpen.value = true; }
function onEdited() { editMode.value = ''; reload(); }
function onFormSaved() { formItem.value = null; reload(); }

async function run(item, fn, msg) {
  acting.value = item.id;
  try { await fn(); toast.push(msg, 'ok'); await reload(); }
  catch (e) { toast.push(e.message, 'danger'); }
  finally { acting.value = null; }
}
async function confirm(text) {
  const { type, item } = dialog.value;
  const pid = p.value.id;
  saving.value = true;
  try {
    let msg = 'Đã lưu';
    if (type === 'done') { await onboardingApi.done(item.id, text); msg = 'Đã hoàn thành đầu mục'; }
    else if (type === 'skip') { await onboardingApi.skip(item.id, text); msg = 'Đã bỏ qua đầu mục'; }
    else if (type === 'reopen') { await onboardingApi.reopen(item.id); msg = 'Đã mở lại đầu mục'; }
    else if (type === 'ack') { await onboardingApi.ack(item.id); msg = 'Đã xác nhận'; }
    else if (type === 'inote') await onboardingApi.updateItem(item.id, { note: text });
    else if (type === 'pnote') await onboardingApi.updateProcess(pid, { note: text });
    else if (type === 'cancel') {
      const r = await onboardingApi.cancelProcess(pid, text);
      msg = r?.open_tasks
        ? `Đã hủy quy trình. Còn ${r.open_tasks} công việc không đổi trạng thái, kiểm tra trong Công việc.`
        : `Đã hủy quy trình${r?.cancelled_tasks ? ` và ${r.cancelled_tasks} công việc kèm theo` : ''}`;
    }
    toast.push(msg, 'ok');
    dialog.value = null;
    await reload();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
async function saveProbation() {
  saving.value = true;
  try {
    await onboardingApi.updateProcess(p.value.id, { probation_end: probation.value || null });
    toast.push('Đã lưu', 'ok');
    probationOpen.value = false;
    await reload();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}

// Chỉ nhận http(s) hoặc đường dẫn nội bộ; trang chưa có trong bản mới thì mở bản /app.
function docLink(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  if (!url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) return '';
  const r = router.resolve(url);
  const known = r.matched.length && !r.matched.some((m) => m.path.includes('pathMatch'));
  return known ? r.href : `/app#${url}`;
}
function markStarted(it) {
  if (it.can?.start) onboardingApi.start(it.id).then(reload).catch(() => {});
}

watch(() => props.processId, () => {
  dialog.value = null;
  editMode.value = '';
  formItem.value = null;
  probationOpen.value = false;
  load();
}, { immediate: true });
</script>

<style scoped>
.ob-mile { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; margin: 6px 0 0; }
.ob-back { margin-bottom: 10px; }
.ob-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; }
.ob-head { display: flex; gap: 10px; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; }
.ob-grow { flex: 1 1 240px; min-width: 0; overflow-wrap: anywhere; }
.ob-head h2 { font-size: 18px; }
.ob-chips, .ob-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.ob-progress { display: flex; align-items: center; gap: 10px; margin-top: 14px; }
.ob-bar { flex: 1; height: 8px; border-radius: var(--r-pill); background: var(--surface-3); overflow: hidden; }
.ob-bar span { display: block; height: 100%; background: var(--accent); }
.ob-kv { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; margin: 14px 0; }
.ob-kv dt { font-size: 12px; color: var(--ink-faint); }
.ob-kv dd { margin: 0; font-weight: 600; }
.ob-pre { white-space: pre-wrap; overflow-wrap: anywhere; }
.ob-h3 { font-size: 14.5px; margin: 18px 0 10px; }
.ob-itemshead { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.ob-groupby { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.ob-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ob-struck { text-decoration: line-through; color: var(--ink-faint); }
.ob-meta, .ob-docs { display: flex; gap: 6px 16px; flex-wrap: wrap; margin-top: 8px; font-size: 13px; color: var(--ink-soft); }
.ob-note { margin-top: 6px; font-size: 13px; color: var(--warn); }
.ob-link { display: inline-flex; align-items: center; gap: 5px; color: var(--accent-strong); font-weight: 600; }
.ob-self { border-left: 3px solid var(--accent); }
.ob-danger { color: var(--danger); }
.ob-cols { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 14px; margin-top: 18px; align-items: start; }
.ob-stack { display: flex; flex-direction: column; gap: 14px; }
.ob-stack .ob-h3 { margin-top: 0; }
.ob-history { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
@media (max-width: 900px) { .ob-cols { grid-template-columns: 1fr; } }
</style>
