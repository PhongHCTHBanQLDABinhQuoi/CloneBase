<template>
  <PrintSheet
    :open="open"
    title="In phiếu đề xuất"
    :file-title="`phieu-de-xuat-${req.code || req.id}`"
    :doc-no="req.counter_label || req.code || ''"
    :doc-title="'PHIẾU ĐỀ XUẤT'"
    :doc-subtitle="req.title"
    :date-text="fmtLongDate(req.submitted_at || req.created_at)"
    @close="$emit('close')"
  >
    <table class="rp-meta">
      <tbody>
        <tr><th>Mã đề xuất</th><td>{{ req.code || '—' }}</td><th>Loại</th><td>{{ req.type_name }}</td></tr>
        <tr><th>Người đề xuất</th><td>{{ requester }}</td><th>Phòng</th><td>{{ req.department_name || '—' }}</td></tr>
        <tr><th>Ngày gửi</th><td>{{ fmtDateTime(req.submitted_at) }}</td><th>Trạng thái</th><td>{{ statusMeta(REQUEST_STATUS, req.status).label }}</td></tr>
      </tbody>
    </table>

    <h4 class="rp-h">Nội dung đề xuất</h4>
    <DynamicFieldDisplay :fields="req.fields || []" :data="req.data || {}" :files-meta="req.files_meta || {}" />

    <h4 class="rp-h">Ý kiến phê duyệt</h4>
    <table class="rp-tbl">
      <thead><tr><th>Bước</th><th>Người duyệt</th><th>Kết quả</th><th>Ý kiến</th><th>Thời gian</th></tr></thead>
      <tbody>
        <tr v-for="(r, i) in rows" :key="i">
          <td>{{ r.step }}</td><td>{{ r.who }}</td><td>{{ r.result }}</td><td>{{ r.note }}</td><td>{{ r.at }}</td>
        </tr>
        <tr v-if="!rows.length"><td colspan="5">Không có bước duyệt.</td></tr>
      </tbody>
    </table>

    <template #footer>
      <PrintSignatures :columns="signatures" />
    </template>
  </PrintSheet>
</template>

<script setup>
import { computed } from 'vue';
import { fmtDateTime } from '@/utils/format';
import { statusMeta } from '@/utils/status';
import { PrintSheet, PrintSignatures, fmtLongDate } from '@/components/print';
import { APPROVER_STATUS, REQUEST_STATUS } from './requestsShared';
import DynamicFieldDisplay from './DynamicFieldDisplay.vue';

// Bản in hành chính của phiếu: quốc hiệu, nội dung, bảng ý kiến phê duyệt, chỗ ký.
const props = defineProps({
  open: { type: Boolean, default: false },
  req: { type: Object, required: true }
});
defineEmits(['close']);

const requester = computed(() => props.req.requester_name || '—');
const current = computed(() => (props.req.steps || []).filter((s) => (s.round ?? 1) === (props.req.round ?? 1) && s.status !== 'skipped'));
const signerName = (a) => (a.acted_by_name && a.acted_by !== a.user_id ? `${a.acted_by_name} (thay mặt ${a.user_name})` : a.user_name);
const rows = computed(() => current.value.flatMap((s) => (s.approvers || [])
  .filter((a) => a.status !== 'skipped')
  .map((a) => ({
    step: `${s.step_no}. ${s.name}`,
    who: signerName(a),
    result: statusMeta(APPROVER_STATUS, a.status).label,
    note: a.note || '',
    at: a.acted_at ? fmtDateTime(a.acted_at) : ''
  }))));
const signatures = computed(() => {
  const approved = current.value.flatMap((s) => s.approvers || []).filter((a) => a.status === 'approved');
  const last = approved[approved.length - 1];
  return [
    { title: 'NGƯỜI ĐỀ XUẤT', note: '(Ký, ghi rõ họ tên)', name: requester.value },
    { title: 'LÃNH ĐẠO PHÊ DUYỆT', note: '(Ký, ghi rõ họ tên)', name: last ? signerName(last) : '' }
  ];
});
</script>

<style scoped>
.rp-meta, .rp-tbl { width: 100%; border-collapse: collapse; font-size: 11.5pt; margin-top: 8px; }
.rp-meta th, .rp-meta td, .rp-tbl th, .rp-tbl td { border: 1px solid #333; padding: 4px 7px; text-align: left; vertical-align: top; }
.rp-h { margin: 14px 0 6px; font-size: 13pt; }
</style>
