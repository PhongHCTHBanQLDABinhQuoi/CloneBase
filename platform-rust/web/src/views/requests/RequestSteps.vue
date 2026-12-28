<template>
  <div class="rs">
    <div v-for="s in steps" :key="s.id || s.step_no" class="rs-step">
      <div class="rs-head">
        <div class="rs-title">
          <span class="rs-no">{{ s.step_no }}</span>
          <b>{{ s.name }}</b>
          <StatusChip :tone="statusMeta(STEP_STATUS_MAP, s.status).tone">{{ statusMeta(STEP_STATUS_MAP, s.status).label }}</StatusChip>
          <StatusChip v-if="s.require_sign" tone="accent">Yêu cầu ký</StatusChip>
          <StatusChip v-if="s.overdue && s.status === 'pending'" tone="danger">Quá hạn</StatusChip>
          <StatusChip v-else-if="isLate(s)" tone="review">Duyệt trễ hạn</StatusChip>
        </div>
        <span class="faint">{{ MODE_LABELS[s.mode] || s.mode }}<template v-if="s.sla_hours"> · SLA {{ fmtHours(s.sla_hours) }}</template></span>
      </div>
      <div v-if="s.condition_text" class="faint">Điều kiện: {{ s.condition_text }}</div>
      <div v-if="s.skip_reason" class="faint">Bỏ qua: {{ s.skip_reason }}</div>
      <div v-if="s.activated_at && s.status === 'pending'" class="faint">Chờ từ {{ fmtDateTime(s.activated_at) }} ({{ relTime(s.activated_at) }})</div>
      <div v-if="s.due_at && s.status === 'pending'" class="faint">Hạn xử lý: {{ fmtDateTime(s.due_at) }}</div>
      <ul v-if="(s.approvers || []).length" class="rs-list">
        <li v-for="ap in s.approvers" :key="ap.id" class="rs-ap">
          <div class="rs-ap-top">
            <b><UserChip :user-id="ap.user_id" :fallback="ap.user_name" :size="24" /></b>
            <StatusChip :tone="statusMeta(APPROVER_STATUS, ap.status).tone">{{ statusMeta(APPROVER_STATUS, ap.status).label }}</StatusChip>
            <span v-if="ap.acted_at" class="faint">{{ fmtDateTime(ap.acted_at) }}</span>
          </div>
          <div v-if="ap.acted_by_name && ap.acted_by !== ap.user_id" class="faint">{{ ap.acted_by_name }} xử lý thay (ủy quyền)</div>
          <div v-if="ap.added_by_name" class="faint">
            Được {{ ap.added_by_name }} {{ ap.kind === 'forwarded' ? 'chuyển tiếp' : 'bổ sung' }}<template v-if="ap.replaced_from_name"> (thay {{ ap.replaced_from_name }})</template>
          </div>
          <div v-if="ap.note" class="rs-note">{{ ap.note }}</div>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup>
import { fmtDateTime, relTime } from '@/utils/format';
import { statusMeta } from '@/utils/status';
import { APPROVER_STATUS, fmtHours, MODE_LABELS, STEP_STATUS_MAP } from './requestsShared';
import StatusChip from '@/components/ui/StatusChip.vue';
import UserChip from './UserChip.vue';

defineProps({ steps: { type: Array, default: () => [] } });

// Bước đã có kết quả sau hạn xử lý.
const isLate = (s) => Boolean(s.due_at && s.decided_at && s.decided_at > s.due_at);
</script>

<style scoped>
.rs { display: flex; flex-direction: column; gap: 12px; }
.rs-step { padding: 12px 14px; border-radius: var(--r); border: 1px solid var(--border); background: var(--surface-2); }
.rs-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
.rs-title { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.rs-no { width: 20px; height: 20px; border-radius: 50%; background: var(--accent); color: #fff; font-size: 11px; font-weight: 700; display: grid; place-items: center; }
.rs-list { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.rs-ap { padding: 7px 10px; border-radius: var(--r-sm); background: var(--surface); border: 1px solid var(--border); font-size: 13px; }
.rs-ap-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rs-note { margin-top: 4px; font-size: 12.5px; color: var(--ink-soft); font-style: italic; }
</style>
