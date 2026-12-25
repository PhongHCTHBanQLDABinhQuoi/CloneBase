<template>
  <DetailDrawer :open="open" :title="m?.title || 'Chi tiết cuộc họp'" :width="860" @close="$emit('close')">
    <StateView :state="state" :message="error" @retry="load">
      <div v-if="m" :key="m.id" class="mt-stack">
        <div class="mt-row">
          <StatusChip :tone="MEETING_STATUS[m.status]?.tone">{{ MEETING_STATUS[m.status]?.label || m.status }}</StatusChip>
          <StatusChip tone="accent">{{ m.kind_name }}</StatusChip>
          <span class="tabular">{{ whenText(m) }}</span>
        </div>
        <div v-if="m.status === 'cancelled'" class="mt-warn">Đã hủy: {{ m.cancel_reason }}</div>
        <div v-if="m.series_issue" class="mt-warn">
          {{ m.series_issue.detail }}<template v-if="m.series_issue.conflict_title"> — {{ m.series_issue.conflict_title }}</template>.
          Chọn <b>Sửa → Chỉ lần này</b> để đổi phòng hoặc giờ.
        </div>
        <SubNav v-model="tab" :tabs="tabs" aria-label="Nội dung cuộc họp" />

        <OverviewPanel v-if="tab === 'info'" :m="m" @series="(id) => $emit('series', id)" />
        <MembersPanel v-else-if="tab === 'members'" :m="m" :meta="meta" @reload="changed" />
        <AgendaPanel v-else-if="tab === 'agenda'" :m="m" @reload="changed" />
        <PollsPanel v-else-if="tab === 'polls'" :m="m" @reload="changed" />
        <ConclusionPanel v-else-if="tab === 'concl'" :m="m" @reload="changed" />
        <GuestsPanel v-else-if="tab === 'guests'" :m="m" @reload="changed" />
        <NotesPanel v-else-if="tab === 'notes'" :m="m" @reload="changed" />
        <div v-else-if="tab === 'files'" class="mt-stack">
          <AttachmentsPanel entity="meeting" :entity-id="m.id" :can-upload="!!m.perm.upload" title="Tài liệu họp" />
          <AttachmentsPanel entity="meeting_minutes" :entity-id="m.id" :can-upload="!!m.perm.minutes" title="Tệp biên bản" />
          <CommentsPanel entity="meeting" :entity-id="m.id" />
        </div>
        <DocsPanel v-else-if="tab === 'docs'" :m="m" />
        <div v-else-if="tab === 'history'" class="mt-stack">
          <p v-if="!m.history?.length" class="faint">Chưa có lịch sử.</p>
          <div v-for="h in m.history" :key="h.id" class="mt-card">
            <strong>{{ h.user_name || 'Hệ thống' }}</strong> <span class="faint">{{ fmtDateTime(h.created_at) }}</span>
            <div class="mt-pre">{{ h.text }}</div>
          </div>
        </div>
      </div>
    </StateView>

    <template v-if="m && hasActions" #footer>
      <template v-if="m.perm.respond">
        <BaseButton variant="ok" size="sm" :loading="busy" :disabled="m.my_response === 'accept'" @click="accept">
          <AppIcon name="check" :size="14" /><span>Tham dự</span>
        </BaseButton>
        <BaseButton variant="secondary" size="sm" @click="decline">Báo không tham dự</BaseButton>
      </template>
      <BaseButton v-if="m.perm.edit" variant="secondary" size="sm" @click="$emit('edit', { meeting: m, following: false })">Sửa</BaseButton>
      <BaseButton v-if="m.perm.edit && canFollow" variant="secondary" size="sm" @click="$emit('edit', { meeting: m, following: true })">Sửa lần này và sau</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="duplicateNextWeek">Tạo lịch tương tự</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="copyLink">Sao chép liên kết</BaseButton>
      <BaseButton v-if="m.perm.cancel" variant="warn" size="sm" @click="cancel(false)">Hủy họp</BaseButton>
      <BaseButton v-if="canFollow && m.status === 'scheduled'" variant="warn" size="sm" @click="cancel(true)">Hủy lần này và sau</BaseButton>
      <BaseButton v-if="m.perm.remove" variant="danger" size="sm" @click="remove">Xóa</BaseButton>
    </template>
  </DetailDrawer>
  <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { meetingsApi } from '@/api/meetings';
import { copyToClipboard, fmtDateTime } from '@/utils/format';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import OverviewPanel from './detail/OverviewPanel.vue';
import MembersPanel from './detail/MembersPanel.vue';
import AgendaPanel from './detail/AgendaPanel.vue';
import PollsPanel from './detail/PollsPanel.vue';
import ConclusionPanel from './detail/ConclusionPanel.vue';
import GuestsPanel from './detail/GuestsPanel.vue';
import NotesPanel from './detail/NotesPanel.vue';
import DocsPanel from './detail/DocsPanel.vue';
import { MEETING_STATUS, addDays, useAct, useConfirm, whenText } from './util';

const props = defineProps({
  open: { type: Boolean, default: false },
  meetingId: { type: Number, default: null },
  meta: { type: Object, required: true },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['close', 'changed', 'edit', 'series', 'duplicate']);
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
    { key: 'members', label: 'Thành phần', count: d?.members?.length },
    { key: 'agenda', label: 'Chương trình', count: d?.agenda?.length },
    { key: 'polls', label: 'Biểu quyết', count: d?.polls?.length },
    { key: 'concl', label: 'Biên bản & kết luận', count: d?.conclusions?.length }
  ];
  if (d?.perm?.guests) list.push({ key: 'guests', label: 'Khách mời', count: d?.guests_list?.length });
  list.push({ key: 'notes', label: 'Ghi chú' }, { key: 'files', label: 'Tài liệu & trao đổi' }, { key: 'docs', label: 'Văn bản' }, { key: 'history', label: 'Lịch sử' });
  return list;
});
const canFollow = computed(() => !!m.value?.series?.can_manage && m.value.series.status !== 'ended');
const hasActions = computed(() => {
  const p = m.value?.perm || {};
  return p.respond || p.edit || p.cancel || p.remove || (canFollow.value && m.value.status === 'scheduled');
});

async function load() {
  const id = props.meetingId;
  if (!id) return;
  const my = ++seq;
  loading.value = true;
  error.value = '';
  errorStatus.value = 0;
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
watch(() => [props.meetingId, props.version], load, { immediate: true });

// Cha tăng `version` → watch ở trên nạp lại chi tiết.
const changed = () => emit('changed');

async function copyLink() {
  const url = `${window.location.origin}/ui/meetings/${m.value.id}`;
  const ok = await copyToClipboard(url);
  toast.push(ok ? 'Đã sao chép liên kết cuộc họp.' : 'Không sao chép được liên kết.', ok ? 'ok' : 'danger');
}
function duplicateNextWeek() {
  const nextDate = addDays(String(m.value.start_at).slice(0, 10), 7);
  emit('duplicate', { date: nextDate, copy: m.value });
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
      emit('close');
      changed();
    }
    return ok;
  });
}
</script>
