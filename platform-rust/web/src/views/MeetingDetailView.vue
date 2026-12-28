<template>
  <div>
    <nav class="md-crumbs" aria-label="Nhánh điều hướng">
      <RouterLink to="/meetings">Lịch họp</RouterLink>
      <template v-if="m"> › <RouterLink :to="{ path: '/meetings', query: { date: String(m.start_at).slice(0, 10) } }">{{ weekLabel }}</RouterLink></template>
    </nav>
    <PageHeader :title="m?.title || 'Chi tiết cuộc họp'" :subtitle="subtitle">
      <template v-if="m" #actions>
        <BaseButton variant="ghost" size="sm" @click="downloadIcs"><AppIcon name="calendarDays" :size="14" /><span>Thêm vào lịch (.ics)</span></BaseButton>
        <template v-if="m.perm.respond">
          <BaseButton variant="ok" size="sm" :loading="busy" :disabled="m.my_response === 'accept'" @click="accept">
            <AppIcon name="check" :size="14" /><span>Tham dự</span>
          </BaseButton>
          <BaseButton variant="secondary" size="sm" @click="decline">Báo không tham dự</BaseButton>
        </template>
        <template v-if="m.perm.respond">
          <BaseButton variant="secondary" size="sm" :disabled="m.my_response === 'tentative'" @click="reply('tentative', false, 'Đã ghi nhận có thể tham dự')">Có thể tham dự</BaseButton>
          <BaseButton variant="ghost" size="sm" :disabled="iAmRemote" @click="reply('accept', true, 'Đã gửi đề nghị dự trực tuyến')">Xin dự trực tuyến</BaseButton>
        </template>
        <BaseButton v-if="m.perm.edit" variant="secondary" size="sm" @click="openForm('edit', { meeting: m })">Sửa</BaseButton>
        <BaseButton v-if="m.perm.edit && canFollow" variant="secondary" size="sm" @click="openForm('following', { meeting: m })">Sửa lần này và sau</BaseButton>
        <BaseButton variant="ghost" size="sm" @click="duplicateNextWeek">Tạo lịch tương tự</BaseButton>
        <BaseButton variant="ghost" size="sm" @click="copyLink">Sao chép liên kết</BaseButton>
        <BaseButton v-if="m.perm.cancel" variant="warn" size="sm" @click="cancel(false)">Hủy họp</BaseButton>
        <BaseButton v-if="canFollow && m.status === 'scheduled'" variant="warn" size="sm" @click="cancel(true)">Hủy lần này và sau</BaseButton>
        <BaseButton v-if="m.perm.remove" variant="danger" size="sm" @click="remove">Xóa</BaseButton>
      </template>
    </PageHeader>

    <StateView :state="state" :message="error" @retry="load">
      <div v-if="m" :key="m.id" class="mt-stack">
        <div class="mt-row">
          <StatusChip :tone="MEETING_STATUS[m.status]?.tone">{{ MEETING_STATUS[m.status]?.label || m.status }}</StatusChip>
          <StatusChip tone="accent">{{ m.kind_name }}</StatusChip>
          <StatusChip v-if="m.series_id" tone="info">Thuộc chuỗi lặp lại</StatusChip>
          <StatusChip v-if="m.in_week_schedule" tone="info">Lịch công tác tuần</StatusChip>
          <StatusChip v-if="extras.state === 'live'" tone="doing">Đang họp</StatusChip>
          <StatusChip v-else-if="extras.state === 'ended'" tone="done">Đã kết thúc</StatusChip>
          <StatusChip v-if="iAmRemote" tone="info">Bạn xin dự trực tuyến</StatusChip>
          <StatusChip v-if="m.my_response" :tone="RESPONSE[m.my_response]?.tone">{{ RESPONSE[m.my_response]?.label }}</StatusChip>
        </div>
        <div v-if="m.status === 'cancelled'" class="mt-warn">Đã hủy: {{ m.cancel_reason }}</div>
        <div v-if="m.series_issue" class="mt-warn">
          {{ m.series_issue.detail }}<template v-if="m.series_issue.conflict_title"> — {{ m.series_issue.conflict_title }}</template>.
          Chọn <b>Sửa → Chỉ lần này</b> để đổi phòng hoặc giờ.
        </div>
        <div v-if="extras.online_link || m.perm.manage" class="mt-row">
          <a v-if="extras.online_link" :href="extras.online_link" target="_blank" rel="noopener noreferrer">Vào phòng họp trực tuyến</a>
          <span v-if="extras.remote_user_ids?.length" class="faint">Dự trực tuyến: {{ extras.remote_user_ids.map((id) => dir.userName(id)).join(', ') }}</span>
          <BaseButton v-if="m.perm.manage" variant="ghost" size="sm" @click="editLink">{{ extras.online_link ? 'Đổi đường dẫn họp' : 'Thêm đường dẫn họp trực tuyến' }}</BaseButton>
        </div>
        <div class="md-cols">
          <div class="mt-stack md-main">
        <SubNav v-model="tab" :tabs="tabs" aria-label="Nội dung cuộc họp" />

        <OverviewPanel v-if="tab === 'info'" :m="m" @series="(id) => router.push(`/meetings/series/${id}`)" />
        <MembersPanel v-else-if="tab === 'members'" :m="m" :meta="meta" @reload="changed" />
        <AgendaPanel v-else-if="tab === 'agenda'" :m="m" @reload="changed" />
        <PollsPanel v-else-if="tab === 'polls'" :m="m" @reload="changed" />
        <LivePanel v-else-if="tab === 'live'" :m="m" :extras="extras" @tab="(t) => (tab = t)" @reload="changed" @extras="loadExtras" />
        <div v-else-if="tab === 'concl'" class="mt-stack">
          <CarryOverPanel v-if="m.series_id" :meeting-id="m.id" />
          <ConclusionPanel :m="m" @reload="changed" />
        </div>
        <GuestsPanel v-else-if="tab === 'guests'" :m="m" @reload="changed" />
            <div v-else-if="tab === 'notes'" class="mt-stack">
              <NotesPanel :m="m" @reload="changed" />
              <CommentsPanel entity="meeting" :entity-id="m.id" />
            </div>
            <DocsPanel v-else-if="tab === 'docs'" :m="m" />
          </div>
          <aside class="mt-stack md-side">
            <AttachmentsPanel :key="`f${reloads}`" entity="meeting" :entity-id="m.id" :can-upload="!!m.perm.upload" title="Tài liệu họp" />
            <AttachmentsPanel entity="meeting_minutes" :entity-id="m.id" :can-upload="!!m.perm.minutes" title="Tệp biên bản" />
            <details class="mt-card" open>
              <summary><b>Lịch sử xử lý</b></summary>
              <p v-if="!m.history?.length" class="faint">Chưa có lịch sử.</p>
              <div v-for="h in m.history" :key="h.id" class="md-hist">
                <strong>{{ h.user_name || 'Hệ thống' }}</strong> <span class="faint">{{ fmtDateTime(h.created_at) }}</span>
                <div class="mt-pre">{{ h.text }}</div>
              </div>
            </details>
          </aside>
        </div>
      </div>
    </StateView>
    <MeetingFormModal :open="form.open" :mode="form.mode" :meeting="form.meeting" :prefill="form.prefill" :meta="meta" @close="form.open = false" @saved="onSaved" />
    <SeriesResultModal />
    <BaseModal :open="link.open" title="Đường dẫn họp trực tuyến" width="520px" @close="link.open = false">
      <form id="md-link" @submit.prevent="saveLink">
        <label for="md-link-in">Đường dẫn (để trống để gỡ)</label>
        <NInput v-model:value="link.value" :input-props="{ id: 'md-link-in', type: 'url' }" placeholder="https://..." />
      </form>
      <template #footer><BaseButton type="submit" form="md-link">Lưu</BaseButton></template>
    </BaseModal>
  <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useDirectoryStore } from '@/stores/directory';
import { useAuthStore } from '@/stores/auth';
import { NInput } from 'naive-ui';
import BaseModal from '@/components/ui/BaseModal.vue';
import LivePanel from './meetings/detail/LivePanel.vue';
import CarryOverPanel from './meetings/detail/CarryOverPanel.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import MeetingFormModal from './meetings/MeetingFormModal.vue';
import SeriesResultModal from './meetings/SeriesResultModal.vue';
import './meetings/meetings.css';
import { meetingsApi } from '@/api/meetings';
import { copyToClipboard, fmtDate, fmtDateTime } from '@/utils/format';
import SubNav from '@/components/ui/SubNav.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import OverviewPanel from './meetings/detail/OverviewPanel.vue';
import MembersPanel from './meetings/detail/MembersPanel.vue';
import AgendaPanel from './meetings/detail/AgendaPanel.vue';
import PollsPanel from './meetings/detail/PollsPanel.vue';
import ConclusionPanel from './meetings/detail/ConclusionPanel.vue';
import GuestsPanel from './meetings/detail/GuestsPanel.vue';
import NotesPanel from './meetings/detail/NotesPanel.vue';
import DocsPanel from './meetings/detail/DocsPanel.vue';
import { MEETING_STATUS, RESPONSE, WEEKDAY_NAMES, addDays, mondayOf, useAct, useConfirm, whenText } from './meetings/util';

const route = useRoute();
const router = useRouter();
const dir = useDirectoryStore();
const meetingId = computed(() => Number(route.params.id) || null);
const meta = ref({ kinds: {}, perms: {}, rooms: [], series: {} });
const form = reactive({ open: false, mode: 'create', meeting: null, prefill: null });
const reloads = ref(0);
const { busy, run, toast } = useAct();
const confirm = useConfirm();

const m = ref(null);
const loading = ref(false);
const error = ref('');
const errorStatus = ref(0);
const tab = ref('info');
let seq = 0;

const state = computed(() => {
  if (loading.value && !m.value) return 'loading';
  if (errorStatus.value === 403) return 'forbidden';
  if (errorStatus.value === 404) return 'not-found';
  return error.value ? 'error' : 'ready';
});
const tabs = computed(() => {
  const d = m.value;
  const list = [
    { key: 'info', label: 'Tổng quan' },
    ...(d?.status === 'scheduled' ? [{ key: 'live', label: 'Đang họp' }] : []),
    { key: 'members', label: 'Thành phần', count: d?.members?.length },
    { key: 'agenda', label: 'Chương trình', count: d?.agenda?.length },
    { key: 'polls', label: 'Biểu quyết', count: d?.polls?.length },
    { key: 'concl', label: 'Biên bản & kết luận', count: d?.conclusions?.length }
  ];
  if (d?.perm?.guests) list.push({ key: 'guests', label: 'Khách mời', count: d?.guests_list?.length });
  list.push({ key: 'notes', label: 'Ghi chú & trao đổi' }, { key: 'docs', label: 'Văn bản' });
  return list;
});
const canFollow = computed(() => !!m.value?.series?.can_manage && m.value.series.status !== 'ended');
const hasActions = computed(() => {
  const p = m.value?.perm || {};
  return p.respond || p.edit || p.cancel || p.remove || (canFollow.value && m.value.status === 'scheduled');
});

const auth = useAuthStore();
const extras = ref({});
const link = reactive({ open: false, value: '' });
const iAmRemote = computed(() => (extras.value.remote_user_ids || []).includes(auth.user?.id));
async function loadExtras() {
  const id = meetingId.value;
  if (!id) return;
  try {
    const x = await meetingsApi.extras(id);
    if (meetingId.value === id) extras.value = { ...x, loadedAt: Date.now() };
  } catch {
    extras.value = {};
  }
}
async function downloadIcs() {
  try { await meetingsApi.ics(m.value.id); } catch (e) { toast.push(e.message, 'danger'); }
}
function editLink() {
  Object.assign(link, { open: true, value: extras.value.online_link || '' });
}
async function saveLink() {
  if (await run(() => meetingsApi.setOnline(m.value.id, link.value.trim()), 'Đã lưu đường dẫn họp')) {
    link.open = false;
    loadExtras();
  }
}
async function reply(response, remote, message) {
  if (await run(() => meetingsApi.respond(m.value.id, { response, remote }), message)) changed();
}

async function load() {
  const id = meetingId.value;
  if (!id) return;
  const my = ++seq;
  loading.value = true;
  error.value = '';
  errorStatus.value = 0;
  if (m.value?.id !== id) extras.value = {};
  loadExtras();
  if (m.value?.id !== id) {
    m.value = null;
    tab.value = 'info';
  }
  try {
    // API chi tiết ghi đè khóa `agenda` bằng mảng mục chương trình; chuỗi “nội dung dự kiến” lấy từ print-data.
    const [r, pd] = await Promise.all([meetingsApi.detail(id), meetingsApi.printData(id, 'invite').catch(() => null)]);
    if (my === seq) m.value = { ...r, perm: r?.perm || {}, agenda_text: pd?.meeting?.agenda_text ?? null };
  } catch (e) {
    if (my !== seq) return;
    m.value = null;
    error.value = e.message;
    errorStatus.value = e.status;
  } finally {
    if (my === seq) loading.value = false;
  }
}
// Chỉ nạp khi còn đứng ở trang chi tiết (đổi sang trang khác cũng làm `params` thay đổi).
watch(meetingId, () => { if (route.path === `/meetings/${meetingId.value}`) load(); }, { immediate: true });

function changed() {
  reloads.value += 1;
  load();
}
const weekLabel = computed(() => {
  const mon = mondayOf(String(m.value?.start_at || '').slice(0, 10));
  return `Tuần ${fmtDate(mon)} – ${fmtDate(addDays(mon, 6))}`;
});
const subtitle = computed(() => {
  const d = m.value;
  if (!d) return '';
  const day = WEEKDAY_NAMES[(new Date(`${String(d.start_at).slice(0, 10)}T00:00:00`).getDay() + 6) % 7];
  return [d.kind_name, day, whenText(d), d.place].filter(Boolean).join(' · ');
});

function openForm(mode, extra = {}) {
  Object.assign(form, { mode, meeting: null, prefill: null }, extra, { open: true });
}
function onSaved({ id, seriesId }) {
  form.open = false;
  if (seriesId) router.push(`/meetings/series/${seriesId}`);
  else if (id && id !== meetingId.value) router.push(`/meetings/${id}`);
  else changed();
}
onMounted(async () => {
  dir.load();
  try {
    const x = await meetingsApi.meta();
    meta.value = { ...x, perms: x?.perms || {}, rooms: x?.rooms || [] };
  } catch (e) {
    toast.push(e.message, 'danger');
  }
});
async function copyLink() {
  const url = `${window.location.origin}/ui/meetings/${m.value.id}`;
  const ok = await copyToClipboard(url);
  toast.push(ok ? 'Đã sao chép liên kết cuộc họp.' : 'Không sao chép được liên kết.', ok ? 'ok' : 'danger');
}
function duplicateNextWeek() {
  const nextDate = addDays(String(m.value.start_at).slice(0, 10), 7);
  openForm('create', { prefill: { date: nextDate, copy: m.value } });
}
async function accept() {
  if (await run(() => meetingsApi.respond(m.value.id, { response: 'accept' }), 'Đã xác nhận tham dự')) changed();
}
function decline() {
  const id = m.value.id;
  confirm.ask({ title: 'Báo không tham dự', okText: 'Gửi', reasonMode: 'required', reasonLabel: 'Lý do không tham dự' }, async (note) => {
    const ok = await run(() => meetingsApi.respond(id, { response: 'decline', note }), 'Đã ghi nhận');
    if (ok) changed();
    return ok;
  });
}
function cancel(following) {
  const id = m.value.id;
  confirm.ask({
    title: following ? 'Hủy lần này và các lần sau' : 'Hủy cuộc họp',
    message: following ? 'Chuỗi họp lặp lại sẽ kết thúc từ lần này.' : '',
    okText: 'Hủy họp', danger: true, reasonMode: 'required', reasonLabel: 'Lý do hủy'
  }, async (reason) => {
    const ok = await run(() => meetingsApi.cancel(id, following ? { reason, scope: 'following' } : { reason }), 'Đã hủy');
    if (ok) changed();
    return ok;
  });
}
function remove() {
  const id = m.value.id;
  confirm.ask({ title: 'Xóa cuộc họp', message: `Xóa cuộc họp “${m.value.title}”?`, okText: 'Xóa', danger: true }, async () => {
    const ok = await run(() => meetingsApi.remove(id), 'Đã xóa cuộc họp');
    if (ok) {
      router.push('/meetings');
    }
    return ok;
  });
}
</script>

<style scoped>
.md-crumbs { font-size: 12.5px; color: var(--ink-faint); margin-bottom: 6px; }
.md-cols { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: start; }
.md-main, .md-side { min-width: 0; }
.md-hist { border-top: 1px solid var(--border); padding: 6px 0; font-size: 12.5px; }
@media (max-width: 1000px) { .md-cols { grid-template-columns: minmax(0, 1fr); } }
</style>
