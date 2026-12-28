<template>
  <BaseModal
    :open="open"
    :title="modalTitle"
    width="520px"
    @close="onClose"
  >
    <StateView :state="viewState" :message="errorMsg" title="Không tải được chi tiết" @retry="load">
      <template v-if="detail">
        <div v-if="onBehalfName" class="info-banner nqa-banner">
          <AppIcon name="key" :size="15" />
          <span>Bạn đang xử lý thay cho <b>{{ onBehalfName }}</b> theo ủy quyền.</span>
        </div>

        <div class="nqa-head">
          <StatusChip :tone="statusInfo.tone">{{ statusInfo.label }}</StatusChip>
          <span v-if="codeLabel" class="mono">{{ codeLabel }}</span>
          <StatusChip v-if="detail.urgent || detail.is_urgent" tone="danger">Khẩn</StatusChip>
          <StatusChip v-if="detail.overdue" tone="danger">Quá hạn</StatusChip>
        </div>

        <h4 class="nqa-title">{{ titleText }}</h4>

        <dl class="nqa-kv">
          <template v-for="(row, idx) in summaryRows" :key="idx">
            <dt>{{ row.label }}</dt>
            <dd>{{ row.value }}</dd>
          </template>
        </dl>

        <div v-if="!availableActions.length" class="nqa-readonly">
          Hiện không có thao tác xử lý nhanh khả dụng (mục này có thể đã được xử lý hoặc bạn không có quyền thực hiện).
        </div>
      </template>
    </StateView>

    <template #footer>
      <div class="nqa-foot">
        <BaseButton v-if="openLink" variant="ghost" size="sm" @click="goDetail">
          <AppIcon name="external" :size="14" />
          <span>Mở chi tiết</span>
        </BaseButton>
        <div class="nqa-foot-acts">
          <BaseButton variant="secondary" size="sm" @click="onClose">Đóng</BaseButton>
          <BaseButton
            v-for="act in availableActions"
            :key="act.key"
            :variant="act.variant"
            size="sm"
            :disabled="submitting"
            @click="askConfirm(act)"
          >
            {{ act.label }}
          </BaseButton>
        </div>
      </div>
    </template>
  </BaseModal>

  <ConfirmModal
    :open="!!confirmAct && !confirmAct.oneTap"
    :title="confirmAct?.confirmTitle || 'Xác nhận thao tác'"
    :message="confirmMessage"
    :ok-text="confirmAct?.label || 'Xác nhận'"
    :danger="confirmAct?.danger || false"
    :reason-mode="confirmAct?.reasonMode || 'optional'"
    :reason-label="confirmAct?.reasonLabel || 'Ý kiến'"
    :loading="submitting"
    @close="confirmAct = null"
    @confirm="executeAction"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { requestsApi } from '@/api/requests';
import { timeoffApi } from '@/api/timeoff';
import { bookingApi } from '@/api/booking';
import { meetingsApi } from '@/api/meetings';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import { fmtDate, fmtDateTime, PART_LABELS } from '@/utils/format';
import { REQUEST_STATUS, TIMEOFF_STATUS, statusMeta } from '@/utils/status';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  target: { type: Object, default: null } // { kind, id, link, notifId }
});
const emit = defineEmits(['close', 'done']);

const router = useRouter();
const toast = useToastStore();

const loading = ref(false);
const submitting = ref(false);
const errorMsg = ref('');
const detail = ref(null);
const confirmAct = ref(null);

const KIND_LABELS = {
  requests: 'Đề xuất phê duyệt',
  timeoff: 'Đơn nghỉ / công tác',
  booking: 'Đăng ký tài nguyên',
  meetings: 'Xác nhận tham dự cuộc họp',
  workflow: 'Phiếu quy trình'
};

const modalTitle = computed(() => KIND_LABELS[props.target?.kind] || 'Xử lý nhanh');
const openLink = computed(() => {
  const l = String(props.target?.link || '').replace(/^#/, '');
  if (!l) return '';
  return l.startsWith('/') ? l : `/${l}`;
});

const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errorMsg.value) return 'error';
  if (!detail.value) return 'empty';
  return 'ready';
});

const onBehalfName = computed(() => detail.value?.perm?.on_behalf_name || '');
const codeLabel = computed(() => detail.value?.counter_label || detail.value?.code || '');

const titleText = computed(() => {
  const d = detail.value;
  if (!d) return '';
  if (props.target?.kind === 'timeoff') return `${d.type_name || 'Đơn nghỉ'} — ${d.user_name || ''}`;
  return d.title || modalTitle.value;
});

const statusInfo = computed(() => {
  const d = detail.value;
  const k = props.target?.kind;
  if (!d) return { label: '—', tone: 'todo' };
  if (k === 'requests') return statusMeta(REQUEST_STATUS, d.status);
  if (k === 'timeoff') return statusMeta(TIMEOFF_STATUS, d.status);
  if (k === 'booking') {
    const map = {
      pending: { label: 'Chờ duyệt', tone: 'review' },
      approved: { label: 'Đã duyệt', tone: 'done' },
      rejected: { label: 'Từ chối', tone: 'danger' },
      cancelled: { label: 'Đã hủy', tone: 'cancelled' },
      completed: { label: 'Hoàn thành', tone: 'done' }
    };
    return map[d.status] || { label: d.status || '—', tone: 'todo' };
  }
  if (k === 'meetings') {
    if (d.status === 'cancelled') return { label: 'Đã hủy', tone: 'cancelled' };
    return { label: d.status === 'scheduled' ? 'Đã lên lịch' : (d.status || '—'), tone: 'info' };
  }
  if (k === 'workflow') {
    const map = {
      open: { label: 'Đang xử lý', tone: 'doing' },
      done: { label: 'Hoàn thành', tone: 'done' },
      failed: { label: 'Thất bại', tone: 'danger' },
      cancelled: { label: 'Đã hủy', tone: 'cancelled' }
    };
    return map[d.status] || { label: d.status || '—', tone: 'todo' };
  }
  return { label: d.status || '—', tone: 'todo' };
});

const summaryRows = computed(() => {
  const d = detail.value;
  const k = props.target?.kind;
  if (!d) return [];
  const rows = [];
  if (k === 'requests') {
    if (d.type_name) rows.push({ label: 'Loại đề xuất', value: d.type_name });
    if (d.requester_name) rows.push({ label: 'Người lập', value: d.requester_name + (d.department_name ? ` · ${d.department_name}` : '') });
    const step = (d.steps || []).find((s) => s.status === 'pending');
    if (step?.name) rows.push({ label: 'Bước hiện tại', value: step.name });
    if (d.created_at) rows.push({ label: 'Ngày gửi', value: fmtDateTime(d.created_at) });
  } else if (k === 'timeoff') {
    if (d.user_name) rows.push({ label: 'Người đăng ký', value: d.user_name + (d.department_name ? ` · ${d.department_name}` : '') });
    const timeRange = d.unit === 'hour'
      ? `${fmtDate(d.from_date)} (${d.from_time} – ${d.to_time})`
      : `${fmtDate(d.from_date)} (${PART_LABELS[d.from_part] || d.from_part}) → ${fmtDate(d.to_date)} (${PART_LABELS[d.to_part] || d.to_part})`;
    rows.push({ label: 'Thời gian', value: timeRange });
    rows.push({ label: 'Thời lượng', value: d.unit === 'hour' ? `${d.hours} giờ` : `${d.days} ngày làm việc` });
    if (d.reason) rows.push({ label: 'Lý do', value: d.reason });
  } else if (k === 'booking') {
    const res = d.resource || {};
    if (res.label) rows.push({ label: 'Tài nguyên', value: res.label });
    if (d.start_at) rows.push({ label: 'Thời gian', value: `${fmtDateTime(d.start_at)} – ${fmtDateTime(d.end_at)}` });
    if (d.requester_name) rows.push({ label: 'Người sử dụng', value: d.requester_name + (d.department_name ? ` · ${d.department_name}` : '') });
    if (d.destination) rows.push({ label: 'Điểm đến', value: d.destination });
  } else if (k === 'meetings') {
    if (d.start_at) rows.push({ label: 'Thời gian', value: `${fmtDateTime(d.start_at)} – ${fmtDateTime(d.end_at)}` });
    const place = d.room_name || d.location;
    if (place) rows.push({ label: 'Địa điểm', value: place });
    if (d.chair_name) rows.push({ label: 'Chủ trì', value: d.chair_name });
    if (d.participants_label) rows.push({ label: 'Thành phần', value: d.participants_label });
    if (d.my_response) {
      const rMap = { pending: 'Chưa phản hồi', accept: 'Đã xác nhận tham dự', decline: 'Đã báo không tham dự', tentative: 'Có thể tham dự' };
      rows.push({ label: 'Phản hồi của bạn', value: rMap[d.my_response] || d.my_response });
    }
  } else if (k === 'workflow') {
    if (d.template?.name) rows.push({ label: 'Quy trình', value: d.template.name });
    if (d.current_step) rows.push({ label: 'Bước hiện tại', value: `${d.current_step.step_no}. ${d.current_step.name}` });
    if (d.assignee_name) rows.push({ label: 'Người xử lý', value: d.assignee_name });
    if (d.step_due_at) rows.push({ label: 'Hạn bước', value: fmtDateTime(d.step_due_at) });
  }
  return rows.slice(0, 6);
});

const availableActions = computed(() => {
  const d = detail.value;
  const k = props.target?.kind;
  if (!d) return [];
  if (k === 'requests' && d.perm?.approve) {
    return [
      { key: 'reject', label: 'Từ chối', variant: 'danger', danger: true, reasonMode: 'required', reasonLabel: 'Lý do từ chối', confirmTitle: 'Xác nhận từ chối đề xuất' },
      { key: 'approve', label: 'Duyệt', variant: 'primary', danger: false, reasonMode: 'optional', reasonLabel: 'Ý kiến phê duyệt', confirmTitle: 'Xác nhận phê duyệt đề xuất' }
    ];
  }
  if (k === 'timeoff' && d.perm?.decide) {
    return [
      { key: 'reject', label: 'Không duyệt', variant: 'danger', danger: true, reasonMode: 'required', reasonLabel: 'Lý do không duyệt', confirmTitle: 'Xác nhận không duyệt đơn' },
      { key: 'approve', label: 'Duyệt', variant: 'primary', danger: false, reasonMode: 'optional', reasonLabel: 'Ý kiến duyệt', confirmTitle: 'Xác nhận duyệt đơn nghỉ / công tác' }
    ];
  }
  if (k === 'booking' && d.can?.approve) {
    return [
      { key: 'reject', label: 'Từ chối', variant: 'danger', danger: true, reasonMode: 'required', reasonLabel: 'Lý do từ chối', confirmTitle: 'Xác nhận từ chối lượt đặt' },
      { key: 'approve', label: 'Duyệt', variant: 'primary', danger: false, reasonMode: 'optional', reasonLabel: 'Ý kiến duyệt', confirmTitle: 'Xác nhận duyệt lượt đặt' }
    ];
  }
  if (k === 'meetings' && d.perm?.respond) {
    return [
      { key: 'decline', label: 'Không dự', variant: 'danger', danger: true, reasonMode: 'required', reasonLabel: 'Lý do không tham dự', confirmTitle: 'Xác nhận báo không tham dự' },
      { key: 'tentative', label: 'Có thể dự', variant: 'secondary', oneTap: true },
      { key: 'accept', label: 'Tham dự', variant: 'primary', oneTap: true }
    ];
  }
  if (k === 'workflow' && d.perm?.handle) {
    return [
      { key: 'back', label: 'Trả về', variant: 'secondary', danger: false, reasonMode: 'required', reasonLabel: 'Lý do trả về', confirmTitle: 'Xác nhận trả về bước trước' },
      { key: 'forward', label: 'Chuyển bước', variant: 'primary', danger: false, reasonMode: 'optional', reasonLabel: 'Ghi chú xử lý', confirmTitle: 'Xác nhận chuyển bước' }
    ];
  }
  return [];
});

const confirmMessage = computed(() => {
  if (!confirmAct.value) return '';
  return `Bạn đang thực hiện “${confirmAct.value.label}” đối với: “${titleText.value}”. Thao tác sẽ được ghi nhận lên hệ thống.`;
});

let seq = 0;
async function load() {
  const t = props.target;
  if (!t?.kind || !t?.id) return;
  const my = ++seq;
  loading.value = true;
  errorMsg.value = '';
  detail.value = null;
  try {
    let data = null;
    if (t.kind === 'requests') data = await requestsApi.detail(t.id);
    else if (t.kind === 'timeoff') data = await timeoffApi.detail(t.id);
    else if (t.kind === 'booking') data = await bookingApi.detail(t.id);
    else if (t.kind === 'meetings') data = await meetingsApi.detail(t.id);
    else if (t.kind === 'workflow') data = await workflowApi.job(t.id);
    if (my === seq) detail.value = data;
  } catch (e) {
    if (my === seq) errorMsg.value = e.message || 'Không tải được dữ liệu từ máy chủ.';
  } finally {
    if (my === seq) loading.value = false;
  }
}

watch(() => [props.open, props.target?.kind, props.target?.id], ([isOpen]) => {
  confirmAct.value = null;
  if (isOpen) load();
});

function askConfirm(act) {
  confirmAct.value = act;
  // Phản hồi tham dự làm ngay một chạm, đổi lại được bất cứ lúc nào trước khi họp.
  if (act.oneTap) { executeAction(''); return; }
}

async function executeAction(noteText) {
  const t = props.target;
  const act = confirmAct.value;
  if (!t || !act) return;
  submitting.value = true;
  try {
    let msg = 'Đã thực hiện thao tác.';
    if (t.kind === 'requests') {
      if (act.key === 'approve') {
        const r = await requestsApi.approve(t.id, { note: noteText });
        msg = r?.final ? 'Đã phê duyệt hoàn tất đề xuất.' : r?.stepDone ? 'Đã duyệt xong bước, chuyển bước tiếp.' : 'Đã ghi nhận đồng ý.';
      } else {
        await requestsApi.reject(t.id, { note: noteText });
        msg = 'Đã từ chối đề xuất.';
      }
    } else if (t.kind === 'timeoff') {
      if (act.key === 'approve') {
        const r = await timeoffApi.approve(t.id, noteText);
        msg = r?.warning || 'Đã duyệt đơn.';
      } else {
        await timeoffApi.reject(t.id, noteText);
        msg = 'Đã không duyệt đơn.';
      }
    } else if (t.kind === 'booking') {
      if (act.key === 'approve') {
        await bookingApi.approve(t.id, noteText);
        msg = 'Đã duyệt lượt đặt.';
      } else {
        await bookingApi.reject(t.id, noteText);
        msg = 'Đã từ chối lượt đặt.';
      }
    } else if (t.kind === 'meetings') {
      if (act.key === 'accept') {
        await meetingsApi.respond(t.id, { response: 'accept' });
        msg = 'Đã xác nhận tham dự cuộc họp.';
      } else if (act.key === 'tentative') {
        await meetingsApi.respond(t.id, { response: 'tentative' });
        msg = 'Đã ghi nhận có thể tham dự.';
      } else {
        await meetingsApi.respond(t.id, { response: 'decline', note: noteText });
        msg = 'Đã ghi nhận không tham dự.';
      }
    } else if (t.kind === 'workflow') {
      if (act.key === 'forward') {
        await workflowApi.act(t.id, 'forward', { note: noteText });
        msg = 'Đã chuyển bước phiếu quy trình.';
      } else {
        await workflowApi.act(t.id, 'back', { note: noteText });
        msg = 'Đã trả về bước trước.';
      }
    }
    toast.push(msg, 'success');
    confirmAct.value = null;
    emit('done', { notifId: t.notifId });
    emit('close');
  } catch (e) {
    toast.push(e.message || 'Thao tác không thành công.', 'error');
  } finally {
    submitting.value = false;
  }
}

function goDetail() {
  const path = openLink.value;
  emit('close');
  if (path) router.push(path);
}

function onClose() {
  if (submitting.value) return;
  confirmAct.value = null;
  emit('close');
}
</script>

<style scoped>
.nqa-banner {
  margin-bottom: 12px;
}
.nqa-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.nqa-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
  margin: 0 0 12px;
}
.nqa-kv {
  display: grid;
  grid-template-columns: 130px minmax(0, 1fr);
  gap: 8px 12px;
  margin: 0;
  font-size: 13.5px;
}
.nqa-kv dt {
  color: var(--ink-faint);
  font-weight: 600;
}
.nqa-kv dd {
  margin: 0;
  color: var(--ink);
  word-break: break-word;
}
.nqa-readonly {
  margin-top: 14px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  color: var(--ink-soft);
  font-size: 13px;
}
.nqa-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  width: 100%;
}
.nqa-foot-acts {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
@media (max-width: 540px) {
  .nqa-kv {
    grid-template-columns: 1fr;
    gap: 2px;
  }
  .nqa-kv dt {
    margin-top: 6px;
  }
}
</style>
