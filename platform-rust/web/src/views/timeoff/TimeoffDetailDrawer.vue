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
          Loại nghỉ này yêu cầu giấy tờ đính kèm mà chưa có tệp{{ item.urgent_deadline ? ` — bổ sung trước ngày ${fmtDate(item.urgent_deadline)}` : '' }}.
        </div>

        <dl class="tod-kv">
          <dt>Người đăng ký</dt><dd><b>{{ item.user_name }}</b> · {{ item.department_name || '—' }}</dd>
          <dt>Loại</dt>
          <dd>{{ item.type_name }}
            <div class="tod-badges">
              <StatusChip :tone="(item.paid ?? item.type?.paid) ? 'done' : 'todo'">{{ (item.paid ?? item.type?.paid) ? 'Hưởng lương' : 'Không hưởng lương' }}</StatusChip>
              <StatusChip v-if="item.counts_as_working ?? item.type?.counts_as_working" tone="info">Tính ngày làm việc</StatusChip>
              <StatusChip tone="todo">{{ FUND_TEXT[item.fund_mode] || 'Không trừ quỹ' }}</StatusChip>
            </div>
          </dd>
          <dt>Thời gian</dt>
          <dd>
            <template v-if="item.unit === 'hour'">{{ fmtDate(item.from_date) }} ({{ item.from_time }} – {{ item.to_time }})</template>
            <template v-else>{{ fmtDate(item.from_date) }} ({{ PART_LABELS[item.from_part] || item.from_part }}) → {{ fmtDate(item.to_date) }} ({{ PART_LABELS[item.to_part] || item.to_part }})</template>
          </dd>
          <dt>Thời lượng</dt><dd><b>{{ item.unit === 'hour' ? `${item.hours} giờ` : `${item.days} ngày làm việc` }}</b><span v-if="item.unit !== 'hour'" class="faint"> (đã trừ T7, CN, ngày lễ)</span></dd>
          <template v-if="item.return_date"><dt>Ngày trở lại</dt><dd>{{ fmtDate(item.return_date) }}</dd></template>
          <template v-if="item.allocation_text">
            <dt>Trừ quỹ</dt>
            <dd>{{ item.allocation_text }}<span v-if="item.status === 'pending'" class="faint"> (giữ chỗ)</span><span v-else-if="item.status !== 'approved'" class="faint"> (đã hoàn)</span></dd>
          </template>
          <template v-if="item.is_urgent && item.urgent_deadline"><dt>Hạn đơn đột xuất</dt><dd>Hoàn thiện trước {{ fmtDate(item.urgent_deadline) }}</dd></template>
          <template v-if="item.is_late"><dt>Nộp muộn</dt><dd>Nộp sau thời hạn quy định</dd></template>
          <template v-if="item.location"><dt>Địa điểm</dt><dd>{{ item.location }}</dd></template>
          <dt>Lý do</dt><dd>{{ item.reason }}</dd>
          <template v-if="item.handover_name"><dt>Bàn giao</dt><dd>{{ item.handover_name }} {{ item.handover_note ? `— ${item.handover_note}` : '' }}</dd></template>
          <dt>Người duyệt</dt>
          <dd>{{ item.approver_name || '—' }}<span v-if="LEVEL[item.approver_level]" class="faint"> · {{ LEVEL[item.approver_level] }}</span><div v-if="item.approver_basis" class="faint">{{ item.approver_basis }}</div></dd>
          <template v-if="item.decided_at"><dt>Người quyết định</dt><dd>{{ item.decided_by_name || '—' }} · {{ fmtDateTime(item.decided_at) }}</dd></template>
          <template v-if="item.decision_note"><dt>Ý kiến duyệt</dt><dd>{{ item.decision_note }}</dd></template>
          <template v-if="item.cancelled_at"><dt>Thời điểm hủy</dt><dd>{{ fmtDateTime(item.cancelled_at) }}</dd></template>
          <template v-if="item.cancel_reason"><dt>Lý do hủy</dt><dd>{{ item.cancel_reason }}</dd></template>
        </dl>

        <section v-if="item.balance" class="tod-card">
          <h4>Quỹ phép năm {{ item.balance.year }}</h4>
          <div class="tod-bal-grid tabular">
            <div>Tổng: <b>{{ item.balance.total }}</b></div>
            <div>Đã nghỉ: <b>{{ item.balance.used }}</b></div>
            <div>Chờ duyệt: <b>{{ item.balance.pending }}</b></div>
            <div>Còn lại: <b>{{ item.balance.remaining }}</b></div>
            <div>Đơn này trừ: <b>{{ item.allocation_text || '—' }}</b></div>
            <div v-if="item.balance.carry_expiry">Hạn phép tồn: <b>{{ fmtDate(item.balance.carry_expiry) }}</b>{{ item.balance.carry_expired ? ' (đã hết)' : '' }}</div>
          </div>
        </section>

        <TimeoffCompCard v-if="item.comp" :comp="item.comp" :user-id="Number(item.user_id)" />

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
      <NSelect v-if="templates.length > 1" v-model:value="templateId" :options="templates.map((t) => ({ value: t.id, label: t.name }))" clearable placeholder="Mẫu Word mặc định" aria-label="Chọn mẫu Word" style="width: 190px" />
      <BaseButton variant="ghost" @click="downloadDocx"><AppIcon name="fileDown" :size="14" /><span>Word</span></BaseButton>
    </template>

    <ConfirmModal :open="approveOpen" title="Duyệt đơn nghỉ / công tác" reason-mode="optional" reason-label="Ý kiến duyệt" ok-text="Phê duyệt" :message="summary" @close="approveOpen = false" @confirm="doApprove" />
    <ConfirmModal :open="rejectOpen" title="Không duyệt đơn" reason-mode="required" reason-label="Lý do không duyệt" ok-text="Không duyệt" danger @close="rejectOpen = false" @confirm="doReject" />
    <ConfirmModal :open="cancelOpen" title="Hủy đơn nghỉ / công tác" :message="refundNote" :reason-mode="isOwner ? 'optional' : 'required'" reason-label="Lý do hủy" ok-text="Hủy đơn" danger @close="cancelOpen = false" @confirm="doCancel" />
    <TimeoffPrintPreview :open="printOpen" :item="item" @close="printOpen = false" />
  </DetailDrawer>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { timeoffApi } from '@/api/timeoff';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtDate, fmtDateTime, PART_LABELS } from '@/utils/format';
import { NSelect } from 'naive-ui';
import TimeoffCompCard from './TimeoffCompCard.vue';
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
const templates = ref([]);
const templateId = ref(null);
const LEVEL = { head: 'Phụ trách phòng', leader: 'Lãnh đạo Ban', director: 'Giám đốc', user: 'Người chỉ định', self: 'Tự đăng ký' };
const FUND_TEXT = { pool: 'Trừ phép năm', comp: 'Trừ nghỉ bù', none: 'Không trừ quỹ' };
const summary = computed(() => {
  const x = item.value;
  if (!x) return '';
  const span = x.unit === 'hour' ? `${fmtDate(x.from_date)} ${x.from_time}–${x.to_time}` : `${fmtDate(x.from_date)} → ${fmtDate(x.to_date)}`;
  return `${x.user_name} · ${x.type_name} · ${span} · ${x.unit === 'hour' ? `${x.hours} giờ` : `${x.days} ngày`}${x.allocation_text ? ` · trừ quỹ: ${x.allocation_text}` : ''}`;
});
const refundNote = computed(() => (item.value?.allocation_text ? `Số sẽ được hoàn lại quỹ: ${item.value.allocation_text}` : 'Đơn này không trừ quỹ nên không có số hoàn.'));

const isOwner = computed(() => Number(item.value?.user_id) === Number(auth.user?.id) || Number(item.value?.created_by) === Number(auth.user?.id));
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));
const at = (k) => (item.value?.[k] ? ` · ${fmtDateTime(item.value[k])}` : '');
const steps = computed(() => {
  const s = item.value?.status;
  return [
    { key: 'submit', label: `Nộp đơn · ${fmtDateTime(item.value?.created_at)}`, state: 'done' },
    { key: 'decide', label: s === 'approved' ? (item.value.self_registered ? 'Tự đăng ký' : `Đã duyệt${at('decided_at')}`) : s === 'rejected' ? `Không duyệt${at('decided_at')}` : s === 'cancelled' ? `Đã hủy${at('cancelled_at')}` : `Chờ ${item.value?.approver_name || 'duyệt'}`, state: s === 'approved' ? 'done' : s === 'rejected' || s === 'cancelled' ? 'danger' : 'active' }
  ];
});

async function load() {
  if (!props.requestId) return;
  loading.value = true; errorMsg.value = '';
  try {
    item.value = await timeoffApi.detail(props.requestId);
    templateId.value = null;
    templates.value = await timeoffApi.templates(0).then((r) => (r || []).filter((t) => !t.type_codes?.length || t.type_codes.includes(item.value.type_code))).catch(() => []);
  }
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
async function downloadDocx() { try { await timeoffApi.docx(item.value.id, templateId.value || undefined); } catch (e) { toast.push(e.message, 'error'); } }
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
