<template>
  <div class="mt-stack">
    <div class="mt-between">
      <h4 class="mt-h">Biên bản họp</h4>
      <div class="mt-row">
        <BaseButton v-if="m.perm.minutes && m.conclusion_visible" variant="ghost" size="sm" @click="createOutgoingDraft">Tạo dự thảo văn bản đi</BaseButton>
        <BaseButton v-if="m.perm.minutes" variant="secondary" size="sm" @click="openMinutes">Ghi biên bản / thông báo</BaseButton>
      </div>
    </div>
    <div v-if="m.minutes" class="mt-card mt-pre">{{ m.minutes }}</div>
    <p v-else class="faint">Chưa có biên bản.</p>
    <p v-if="m.minutes_at" class="faint">{{ m.minutes_by_name }} cập nhật {{ fmtDateTime(m.minutes_at) }}</p>

    <div v-if="!m.conclusion_visible" class="mt-warn">Bạn không được xem kết luận của cuộc họp này.</div>
    <template v-else>
      <div class="mt-card mt-soft mt-stack">
        <div class="mt-between">
          <div class="mt-row">
            <StatusChip :tone="c.status === 'approved' ? 'done' : c.status === 'submitted' ? 'review' : 'todo'">{{ c.status_label }}</StatusChip>
            <span class="faint">Người tổng hợp: {{ c.drafter_name || '—' }}</span>
          </div>
          <div class="mt-row">
            <BaseButton v-if="c.can?.settings" variant="ghost" size="sm" @click="openSettings">Thiết lập</BaseButton>
            <BaseButton v-if="c.can?.submit" size="sm" @click="submit">Trình chủ trì</BaseButton>
            <BaseButton v-if="c.can?.approve" variant="ok" size="sm" @click="approve">Phê duyệt</BaseButton>
            <BaseButton v-if="c.can?.return" variant="warn" size="sm" @click="giveBack">Trả lại</BaseButton>
            <BaseButton v-if="c.can?.reopen" variant="secondary" size="sm" @click="reopen">Mở lại</BaseButton>
            <BaseButton v-if="c.can?.send" size="sm" @click="openSend">Gửi thông báo kết luận</BaseButton>
          </div>
        </div>
        <div v-if="c.approved_at" class="faint">{{ c.approved_by_name }} phê duyệt {{ fmtDateTime(c.approved_at) }}</div>
        <div v-if="c.sent_at" class="faint">{{ c.sent_by_name }} đã gửi {{ fmtDateTime(c.sent_at) }}</div>
        <div v-if="c.return_note" class="mt-warn">Ý kiến chỉnh sửa: {{ c.return_note }}</div>
      </div>

      <h4 class="mt-h">Thông báo kết luận</h4>
      <div v-if="m.conclusion_notice" class="mt-card mt-pre">{{ m.conclusion_notice }}</div>
      <p v-else class="faint">Chưa có nội dung, hoặc bản tổng hợp chưa được phê duyệt.</p>

      <div class="mt-between">
        <h4 class="mt-h">Kết luận &amp; giao việc</h4>
        <BaseButton v-if="m.perm.conclusions" variant="secondary" size="sm" @click="openItem(null)">Thêm kết luận</BaseButton>
      </div>
      <p v-if="!m.conclusions?.length" class="faint">Chưa có kết luận.</p>
      <div v-for="(k, i) in m.conclusions || []" :key="k.id" class="mt-card mt-between">
        <div>
          <div class="mt-title-cell mt-pre">{{ i + 1 }}. {{ k.content }}</div>
          <div class="faint">{{ k.assignee_name || 'Chưa phân công' }}<template v-if="k.due_date"> · hạn {{ fmtDate(k.due_date) }}</template></div>
          <div v-if="k.task_id" class="mt-row">
            <RouterLink :to="`/tasks/${k.task_id}`" class="mt-link">Công việc #{{ k.task_id }}</RouterLink>
            <StatusChip v-if="k.task_status" :tone="statusMeta(TASK_STATUS, k.task_status).tone">{{ statusMeta(TASK_STATUS, k.task_status).label }}</StatusChip>
            <span v-if="k.task_progress != null" class="cl-prog">
              <span class="cl-prog-bar"><i :style="{ width: `${Math.min(100, Number(k.task_progress) || 0)}%` }" /></span>
              <span class="faint tabular">{{ k.task_progress }}%</span>
            </span>
          </div>
        </div>
        <div v-if="m.perm.conclusions" class="mt-row">
          <button v-if="m.perm.assign && !k.task_id" type="button" class="mt-link" @click="openItem(k, true)">Giao việc</button>
          <button type="button" class="mt-link" @click="openItem(k)">Sửa</button>
          <button v-if="!k.task_id" type="button" class="mt-link" @click="removeItem(k)">Xóa</button>
        </div>
      </div>
    </template>

    <BaseModal :open="min.open" title="Biên bản và thông báo kết luận" width="720px" @close="min.open = false">
      <div class="field-group">
        <div class="mt-between" style="margin-bottom: 4px">
          <label style="margin: 0">Biên bản</label>
          <BaseButton variant="ghost" size="sm" @click="fillMinutesTpl">Chèn mẫu biên bản</BaseButton>
        </div>
        <NInput v-model:value="min.minutes" type="textarea" :autosize="{ minRows: 6, maxRows: 14 }" maxlength="100000" />
      </div>
      <div class="field-group">
        <div class="mt-between" style="margin-bottom: 4px">
          <label style="margin: 0">Nội dung thông báo kết luận</label>
          <BaseButton variant="ghost" size="sm" @click="fillNoticeTpl">Soạn theo mẫu TBKL</BaseButton>
        </div>
        <NInput v-model:value="min.notice" type="textarea" :autosize="{ minRows: 4, maxRows: 10 }" maxlength="50000" />
      </div>
      <NCheckbox v-model:checked="min.notify">Thông báo cho thành phần cuộc họp</NCheckbox>
      <template #footer>
        <BaseButton variant="ghost" @click="min.open = false">Đóng</BaseButton>
        <BaseButton :loading="busy" @click="saveMinutes">Lưu</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="it.open" :title="it.assignOnly ? 'Giao việc từ kết luận' : it.id ? 'Sửa kết luận' : 'Thêm kết luận'" @close="it.open = false">
      <div class="field-group"><label>Nội dung kết luận *</label><NInput v-model:value="it.content" type="textarea" :rows="3" maxlength="5000" :disabled="it.assignOnly" /></div>
      <div class="field-row">
        <div class="field-group"><label>Người chủ trì thực hiện</label><UserSelect v-model="it.assignee_id" /></div>
        <div class="field-group"><label>Hạn</label><input v-model="it.due_date" type="date" class="mt-input" /></div>
      </div>
      <NCheckbox v-if="!it.id && m.perm.assign" v-model:checked="it.assign">Giao thành công việc ngay</NCheckbox>
      <template v-if="it.assign || it.assignOnly">
        <div class="field-group"><label>Người phối hợp</label><UserSelect v-model="it.collaborators" multiple /></div>
        <div class="field-group"><label>Sản phẩm yêu cầu</label><NInput v-model:value="it.expected_output" /></div>
      </template>
      <template #footer>
        <BaseButton variant="ghost" @click="it.open = false">Đóng</BaseButton>
        <BaseButton :loading="busy" :disabled="!it.content.trim() || ((it.assign || it.assignOnly) && !it.assignee_id)" @click="saveItem">Lưu</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="st.open" title="Thiết lập kết luận" width="640px" @close="st.open = false">
      <div class="field-row">
        <div class="field-group"><label>Người tổng hợp</label><UserSelect v-model="st.drafter_id" /></div>
        <div class="field-group"><label>Ai được xem kết luận</label><NSelect v-model:value="st.visibility" :options="visOpts" /></div>
      </div>
      <div class="field-group"><label>Người liên quan</label><UserSelect v-model="st.recipients" multiple /></div>
      <div class="field-row">
        <div class="field-group"><label>Số thông báo</label><NInput v-model:value="st.notice_no" maxlength="30" /></div>
        <div class="field-group"><label>Ngày thông báo</label><input v-model="st.notice_date" type="date" class="mt-input" /></div>
        <div class="field-group"><label>Số giấy mời</label><NInput v-model:value="st.invite_no" maxlength="30" /></div>
        <div class="field-group"><label>Số biên bản</label><NInput v-model:value="st.minutes_no" maxlength="30" /></div>
        <div class="field-group"><label>Hình thức ký</label><NSelect v-model:value="st.signer_mode" :options="signOpts" /></div>
        <div class="field-group"><label>Họ tên người ký</label><NInput v-model:value="st.signer_name" maxlength="200" placeholder="Để trống: lấy theo cấu hình" /></div>
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="st.open = false">Đóng</BaseButton>
        <BaseButton :loading="busy" @click="saveSettings">Lưu</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="sn.open" title="Gửi thông báo kết luận" @close="sn.open = false">
      <p class="faint">Người được giao việc từ kết luận luôn nhận thông báo.</p>
      <NCheckbox v-model:checked="sn.include_members">Gửi cho thành phần dự họp</NCheckbox>
      <div class="field-group"><label>Người liên quan</label><UserSelect v-model="sn.recipients" multiple /></div>
      <NCheckbox v-if="m.mail_configured" v-model:checked="sn.email_guests">Gửi thư điện tử cho khách mời ngoài</NCheckbox>
      <template #footer>
        <BaseButton variant="ghost" @click="sn.open = false">Đóng</BaseButton>
        <BaseButton :loading="busy" @click="send">Gửi</BaseButton>
      </template>
    </BaseModal>
    <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  </div>
</template>

<script setup>
import { computed, reactive } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { statusMeta, TASK_STATUS } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { useAct, useConfirm } from '../util';

const props = defineProps({ m: { type: Object, required: true } });
const emit = defineEmits(['reload']);
const router = useRouter();
const { busy, run } = useAct();
const confirm = useConfirm();

const c = computed(() => props.m.conclusion || {});
const visOpts = [
  { value: 'viewers', label: 'Ai xem được cuộc họp' },
  { value: 'members', label: 'Chỉ thành phần dự họp' },
  { value: 'restricted', label: 'Chỉ người tổ chức và người liên quan' }
];
const signOpts = [{ value: 'tl', label: 'Thừa lệnh (TL. Giám đốc)' }, { value: 'gd', label: 'Giám đốc ký' }];

const min = reactive({ open: false, minutes: '', notice: '', notify: false });
const it = reactive({ open: false, id: null, content: '', assignee_id: null, due_date: '', assign: false, assignOnly: false, collaborators: [], expected_output: '' });
const st = reactive({ open: false, drafter_id: null, visibility: 'viewers', recipients: [], notice_no: '', notice_date: '', invite_no: '', minutes_no: '', signer_mode: 'tl', signer_name: '' });
const sn = reactive({ open: false, include_members: true, recipients: [], email_guests: false });

async function act(fn, msg) {
  const ok = await run(fn, msg);
  if (ok) emit('reload');
  return ok;
}

// Chưa có biên bản thì mở ra đã có khung dựng sẵn; khung chưa sửa gì thì không lưu thành biên bản.
let untouched = null;
function openMinutes() {
  Object.assign(min, { open: true, minutes: props.m.minutes || '', notice: props.m.conclusion_notice || '', notify: false });
  untouched = null;
  if (!min.minutes) {
    fillMinutesTpl();
    untouched = min.minutes;
  }
}
function fillMinutesTpl() {
  const m = props.m;
  const chair = m.chair_name || m.chair_text || '—';
  const sec = m.secretary_name || '—';
  const place = m.room_name || m.location || '—';
  const part = m.participants_label || (m.members || []).map((x) => x.user_name).join(', ') || '—';
  min.minutes = [
    `Thời gian: ${fmtDateTime(m.start_at)} – ${fmtDateTime(m.end_at)}`,
    `Địa điểm: ${place}`,
    `Chủ trì: ${chair}`,
    `Thư ký: ${sec}`,
    `Thành phần: ${part}`,
    '',
    'NỘI DUNG:',
    m.agenda_text || (m.agenda || []).map((a, i) => `${i + 1}. ${a.title}`).join('\n') || ''
  ].join('\n');
}
function fillNoticeTpl() {
  const m = props.m;
  const chair = m.chair_name || m.chair_text || 'chủ trì';
  const place = m.room_name || m.location || 'phòng họp Ban QLDA';
  const part = m.participants_label || (m.members || []).map((x) => x.user_name).join(', ') || 'các thành viên dự họp';
  const conclLines = (m.conclusions || []).map((k, i) => {
    const who = k.assignee_name ? ` (giao ${k.assignee_name}` : '';
    const due = k.due_date ? `${who ? ', ' : ' ('}hạn ${fmtDate(k.due_date)})` : (who ? ')' : '');
    return `${i + 1}. ${k.content}${who}${due}.`;
  });
  min.notice = [
    `Ngày ${fmtDate(m.start_at)}, tại ${place}, ${chair} đã chủ trì cuộc họp “${m.title}”. Tham dự có: ${part}.`,
    '',
    `Sau khi nghe báo cáo và ý kiến của các thành viên dự họp, ${chair} kết luận như sau:`,
    ...(conclLines.length ? conclLines : ['1. ...']),
    '',
    'Phòng Hành chính - Tổng hợp thông báo để các bộ phận, cá nhân liên quan biết và triển khai thực hiện./.'
  ].join('\n');
}
function createOutgoingDraft() {
  const m = props.m;
  const internalIds = (m.members || []).map((x) => x.user_id).filter(Boolean).join(',');
  router.push({
    path: '/docs',
    query: {
      tab: 'outgoing',
      new: '1',
      type_code: 'TBKL',
      subject: `Thông báo kết luận cuộc họp: ${m.title}`,
      note: `Từ cuộc họp #${m.id}: /meetings/${m.id}`,
      internal_ids: internalIds
    }
  });
}
async function saveMinutes() {
  const body = { notify: min.notify };
  if (min.minutes !== untouched) body.minutes = min.minutes;
  // Người không thấy được thông báo kết luận thì không ghi đè nó bằng chuỗi rỗng.
  if (props.m.conclusion_visible && (min.notice || props.m.conclusion_notice)) body.conclusion_notice = min.notice;
  if (await act(() => meetingsApi.minutes(props.m.id, body), 'Đã lưu')) min.open = false;
}

function openItem(k, assignOnly = false) {
  Object.assign(it, {
    open: true, id: k?.id || null, content: k?.content || '', assignee_id: k?.assignee_id || null,
    due_date: k?.due_date || '', assign: false, assignOnly, collaborators: [], expected_output: ''
  });
}
async function saveItem() {
  const task = { assignee_id: it.assignee_id, due_date: it.due_date, collaborators: it.collaborators, expected_output: it.expected_output };
  const base = { content: it.content.trim(), assignee_id: it.assignee_id, due_date: it.due_date };
  let fn;
  if (it.assignOnly) fn = () => meetingsApi.assignConclusion(it.id, task);
  else if (it.id) fn = () => meetingsApi.updateConclusion(it.id, base);
  else fn = () => meetingsApi.addConclusion(props.m.id, { ...base, ...(it.assign ? { ...task, assign: true } : {}) });
  if (await act(fn, it.assignOnly || it.assign ? 'Đã giao việc' : 'Đã lưu kết luận')) it.open = false;
}
function removeItem(k) {
  confirm.ask({ title: 'Xóa kết luận', message: k.content, okText: 'Xóa', danger: true }, () => act(() => meetingsApi.deleteConclusion(k.id), 'Đã xóa'));
}

function openSettings() {
  const v = c.value;
  Object.assign(st, {
    open: true, drafter_id: v.drafter_id || null, visibility: v.visibility || 'viewers', recipients: [...(v.recipients || [])],
    notice_no: v.notice_no || '', notice_date: v.notice_date || '', invite_no: v.invite_no || '', minutes_no: v.minutes_no || '',
    signer_mode: v.signer_mode || 'tl', signer_name: v.signer_name || ''
  });
}
async function saveSettings() {
  const { open, ...body } = st;
  if (await act(() => meetingsApi.conclSettings(props.m.id, body), 'Đã lưu thiết lập')) st.open = false;
}
function submit() {
  confirm.ask({ title: 'Trình chủ trì phê duyệt kết luận' }, () => act(() => meetingsApi.conclSubmit(props.m.id), 'Đã trình'));
}
function approve() {
  confirm.ask({ title: 'Phê duyệt kết luận', okText: 'Phê duyệt', reasonMode: 'optional', reasonLabel: 'Ý kiến' }, (note) => act(() => meetingsApi.conclApprove(props.m.id, note), 'Đã phê duyệt'));
}
function giveBack() {
  confirm.ask({ title: 'Trả lại kết luận', okText: 'Trả lại', reasonMode: 'required', reasonLabel: 'Ý kiến chỉnh sửa' }, (note) => act(() => meetingsApi.conclReturn(props.m.id, note), 'Đã trả lại'));
}
function reopen() {
  confirm.ask({ title: 'Mở lại kết luận', message: 'Kết luận sẽ cần được phê duyệt lại.' }, () => act(() => meetingsApi.conclReopen(props.m.id), 'Đã mở lại'));
}
function openSend() {
  Object.assign(sn, { open: true, include_members: true, recipients: [...(c.value.recipients || [])], email_guests: false });
}
async function send() {
  const body = { include_members: sn.include_members, recipients: sn.recipients };
  if (sn.email_guests) body.email_guests = true;
  if (await act(() => meetingsApi.conclSend(props.m.id, body), 'Đã gửi thông báo kết luận')) sn.open = false;
}
</script>

<style scoped>
.cl-prog { display: inline-flex; align-items: center; gap: 6px; }
.cl-prog-bar { width: 72px; height: 6px; border-radius: 6px; background: var(--surface-3); overflow: hidden; display: inline-block; }
.cl-prog-bar i { display: block; height: 100%; background: var(--accent); }
</style>
