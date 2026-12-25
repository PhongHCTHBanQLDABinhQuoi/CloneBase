<template>
  <DetailDrawer :open="open" :title="item ? `${item.type_name} — ${item.user_name}` : 'Chi tiết đơn'" width="640" @close="$emit('close')">
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div v-if="item" class="tod-stack">
        <div class="tod-badges">
          <StatusChip :tone="statusMeta(TIMEOFF_STATUS, item.status).tone">{{ statusMeta(TIMEOFF_STATUS, item.status).label }}</StatusChip>
          <StatusChip v-if="item.is_urgent" tone="danger">Đột xuất</StatusChip>
          <StatusChip v-if="item.is_late" tone="review">Nộp muộn</StatusChip>
          <StatusChip v-if="item.self_registered" tone="info">Tự đăng ký</StatusChip>
        </div>

        <StepBar :steps="steps" />

        <div v-if="item.perm?.decide_mode === 'delegate'" class="info-banner" style="margin-bottom: 0">
          Bạn đang duyệt thay cho <b>{{ item.perm.on_behalf_name }}</b> theo ủy quyền.
        </div>
        <div v-if="item.period?.months?.length && !item.period?.override" class="tod-warn">
          Đơn thuộc tháng đã chốt bảng công ({{ item.period.months.join(', ') }}).
        </div>
        <div v-if="item.created_on_behalf" class="tod-info">Đơn do <b>{{ item.created_by_name }}</b> tạo hộ.</div>
        <div v-if="item.type?.require_attachment && !item.file_count" class="tod-warn">
          Loại nghỉ này yêu cầu giấy tờ đính kèm mà chưa có tệp.
        </div>

        <dl class="tod-kv">
          <dt>Người đăng ký</dt><dd><b>{{ item.user_name }}</b> · {{ item.department_name || '—' }}</dd>
          <dt>Loại</dt><dd>{{ item.type_name }}</dd>
          <dt>Thời gian</dt>
          <dd>
            <template v-if="item.unit === 'hour'">{{ fmtDate(item.from_date) }} ({{ item.from_time }} – {{ item.to_time }})</template>
            <template v-else>{{ fmtDate(item.from_date) }} ({{ PART_LABELS[item.from_part] || item.from_part }}) → {{ fmtDate(item.to_date) }} ({{ PART_LABELS[item.to_part] || item.to_part }})</template>
          </dd>
          <dt>Thời lượng</dt><dd><b>{{ item.unit === 'hour' ? `${item.hours} giờ` : `${item.days} ngày làm việc` }}</b></dd>
          <template v-if="item.return_date"><dt>Ngày trở lại</dt><dd>{{ fmtDate(item.return_date) }}</dd></template>
          <template v-if="item.allocation_text"><dt>Trừ quỹ</dt><dd>{{ item.allocation_text }}</dd></template>
          <template v-if="item.location"><dt>Địa điểm</dt><dd>{{ item.location }}</dd></template>
          <dt>Lý do</dt><dd>{{ item.reason }}</dd>
          <template v-if="item.handover_user_name"><dt>Bàn giao</dt><dd>{{ item.handover_user_name }} {{ item.handover_note ? `— ${item.handover_note}` : '' }}</dd></template>
          <dt>Người duyệt</dt><dd>{{ item.approver_name || '—' }}</dd>
          <template v-if="item.decision_note"><dt>Ý kiến duyệt</dt><dd>{{ item.decision_note }}</dd></template>
          <template v-if="item.cancel_reason"><dt>Lý do hủy</dt><dd>{{ item.cancel_reason }}</dd></template>
        </dl>

        <section v-if="item.balance" class="tod-card">
          <h4>Quỹ phép năm {{ item.balance.year }}</h4>
          <div class="tod-bal-grid tabular">
            <div>Tổng: <b>{{ item.balance.total }}</b></div>
            <div>Đã nghỉ: <b>{{ item.balance.used }}</b></div>
            <div>Chờ duyệt: <b>{{ item.balance.pending }}</b></div>
            <div>Còn lại: <b>{{ item.balance.remaining }}</b></div>
          </div>
        </section>

        <section v-if="(item.day_list || []).length" class="tod-card">
          <h4>Chi tiết từng ngày ({{ item.day_list.length }})</h4>
          <div class="tod-days">
            <span v-for="(d, i) in item.day_list" :key="i" class="tod-day-chip">
              {{ fmtDate(d.date) }} ({{ d.from_time ? `${d.from_time}-${d.to_time}` : PART_LABELS[d.part] || d.part }})
            </span>
          </div>
        </section>

        <AttachmentsPanel entity="timeoff_request" :entity-id="item.id" :can-upload="Boolean(item.perm?.attach)" />
        <CommentsPanel entity="timeoff_request" :entity-id="item.id" />
        <section class="tod-card"><h4>Lịch sử xử lý</h4><ApprovalTimeline :items="item.history || []" /></section>
      </div>
    </StateView>

    <template #footer v-if="item">
      <BaseButton v-if="item.perm?.decide" variant="primary" @click="approveOpen = true">Duyệt</BaseButton>
      <BaseButton v-if="item.perm?.decide" variant="danger" @click="rejectOpen = true">Không duyệt</BaseButton>
      <BaseButton v-if="item.perm?.edit" variant="secondary" @click="$emit('edit', item)">Sửa đơn</BaseButton>
      <BaseButton v-if="item.perm?.cancel" variant="ghost" @click="cancelOpen = true">Hủy đơn</BaseButton>
      <BaseButton variant="secondary" @click="printOpen = true"><AppIcon name="printer" :size="14" /><span>In đơn</span></BaseButton>
      <BaseButton variant="ghost" @click="downloadDocx"><AppIcon name="fileDown" :size="14" /><span>Word</span></BaseButton>
    </template>

    <ConfirmModal :open="approveOpen" title="Duyệt đơn nghỉ / công tác" reason-mode="optional" reason-label="Ý kiến duyệt" ok-text="Phê duyệt" @close="approveOpen = false" @confirm="doApprove" />
    <ConfirmModal :open="rejectOpen" title="Không duyệt đơn" reason-mode="required" reason-label="Lý do không duyệt" ok-text="Không duyệt" danger @close="rejectOpen = false" @confirm="doReject" />
    <ConfirmModal :open="cancelOpen" title="Hủy đơn nghỉ / công tác" :reason-mode="isOwner ? 'optional' : 'required'" reason-label="Lý do hủy" ok-text="Hủy đơn" danger @close="cancelOpen = false" @confirm="doCancel" />
    <TimeoffPrintPreview :open="printOpen" :item="item" @close="printOpen = false" />
  </DetailDrawer>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { timeoffApi } from '@/api/timeoff';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtDate, PART_LABELS } from '@/utils/format';
import { statusMeta, TIMEOFF_STATUS } from '@/utils/status';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import StepBar from '@/components/shared/StepBar.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline.vue';
import TimeoffPrintPreview from './TimeoffPrintPreview.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  requestId: { type: [Number, String], default: null }
});
const emit = defineEmits(['close', 'changed', 'edit']);
const auth = useAuthStore();
const toast = useToastStore();

const item = ref(null);
const loading = ref(false);
const errorMsg = ref('');
const approveOpen = ref(false);
const rejectOpen = ref(false);
const cancelOpen = ref(false);
const printOpen = ref(false);

const isOwner = computed(() => Number(item.value?.user_id) === Number(auth.user?.id) || Number(item.value?.created_by) === Number(auth.user?.id));
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));
const steps = computed(() => {
  const s = item.value?.status;
  return [
    { key: 'submit', label: 'Nộp đơn', state: 'done' },
    { key: 'decide', label: s === 'approved' ? 'Đã duyệt' : s === 'rejected' ? 'Không duyệt' : s === 'cancelled' ? 'Đã hủy' : `Chờ ${item.value?.approver_name || 'duyệt'}`, state: s === 'approved' ? 'done' : s === 'rejected' || s === 'cancelled' ? 'danger' : 'active' }
  ];
});

async function load() {
  if (!props.requestId) return;
  loading.value = true; errorMsg.value = '';
  try { item.value = await timeoffApi.detail(props.requestId); }
  catch (e) { errorMsg.value = e.message || 'Không tải được chi tiết đơn.'; }
  finally { loading.value = false; }
}
async function doApprove(note) {
  try { const r = await timeoffApi.approve(item.value.id, note); approveOpen.value = false; toast.push(r?.warning || 'Đã duyệt đơn.', r?.warning ? 'warning' : 'success'); load(); emit('changed'); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function doReject(reason) {
  try { await timeoffApi.reject(item.value.id, reason); rejectOpen.value = false; toast.push('Đã không duyệt đơn.', 'success'); load(); emit('changed'); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function doCancel(reason) {
  try { const r = await timeoffApi.cancel(item.value.id, reason); cancelOpen.value = false; toast.push(r?.refund_text ? `Đã hủy. ${r.refund_text}` : 'Đã hủy đơn.', 'success'); load(); emit('changed'); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function downloadDocx() { try { await timeoffApi.docx(item.value.id); } catch (e) { toast.push(e.message, 'error'); } }
watch(() => [props.open, props.requestId], ([o]) => { if (o) load(); });
</script>

<style scoped>
.tod-stack { display: flex; flex-direction: column; gap: 12px; }
.tod-badges { display: flex; gap: 6px; flex-wrap: wrap; }
.tod-warn { padding: 9px 12px; border-radius: var(--r-sm); background: var(--warn-soft); border: 1px solid var(--warn-border); color: var(--warn); font-size: 13px; }
.tod-info { padding: 8px 12px; border-radius: var(--r-sm); background: var(--info-soft); color: var(--info); font-size: 12.5px; }
.tod-kv { display: grid; grid-template-columns: 125px 1fr; gap: 6px 10px; font-size: 13px; margin: 0; }
.tod-kv dt { color: var(--ink-faint); }
.tod-kv dd { margin: 0; }
.tod-card { background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--r); padding: 12px 14px; }
.tod-card h4 { margin: 0 0 8px; font-size: 13px; }
.tod-bal-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; font-size: 12.5px; }
.tod-days { display: flex; flex-wrap: wrap; gap: 5px; }
.tod-day-chip { padding: 2px 7px; border-radius: var(--r-xs); background: var(--surface); border: 1px solid var(--border); font-size: 11.5px; }
@media (max-width: 560px) { .tod-bal-grid { grid-template-columns: repeat(2, 1fr); } }
</style>
